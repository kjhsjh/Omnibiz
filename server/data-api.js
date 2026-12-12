import express from 'express';
import { randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { TABLES, RELATIONS, quoteIdentifier } from './tables.js';
import { sanitizeTenantSettings } from './receipt-config.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const parseJson = (value, fallback = value) => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};

function normalizeRow(table, row) {
  const meta = TABLES[table];
  const result = { ...row };
  for (const column of meta.json) result[column] = parseJson(result[column]);
  for (const column of meta.booleans) result[column] = Boolean(result[column]);
  return result;
}

function parseSelection(expression, table) {
  const relations = [];
  const relationPattern = /([a-zA-Z_][\w]*)\(([^()]*)\)/g;
  let match;
  while ((match = relationPattern.exec(expression))) {
    const relation = RELATIONS[table]?.[match[1]];
    if (!relation) throw new HttpError(400, `Relation non autorisée : ${match[1]}`);
    const relatedFields = match[2].split(',').map((field) => field.trim()).filter(Boolean);
    const relatedMeta = TABLES[relation.table];
    for (const field of relatedFields) {
      if (field !== '*' && !relatedMeta.columns.has(field)) throw new HttpError(400, `Champ relationnel non autorisé : ${field}`);
    }
    relations.push({ name: match[1], ...relation, fields: relatedFields });
  }
  const baseExpression = expression.replace(relationPattern, '').replace(/,{2,}/g, ',').replace(/^\s*,|,\s*$/g, '').trim();
  const baseFields = baseExpression ? baseExpression.split(',').map((field) => field.trim()).filter(Boolean) : [];
  const meta = TABLES[table];
  for (const field of baseFields) {
    if (field !== '*' && !meta.columns.has(field)) throw new HttpError(400, `Champ non autorisé : ${field}`);
  }
  return { baseFields, relations };
}

function buildFilters(filters, table) {
  if (!Array.isArray(filters)) throw new HttpError(400, 'Filtres invalides.');
  const clauses = [];
  const values = [];
  for (const filter of filters) {
    const { column, operator = 'eq', value } = filter ?? {};
    if (!TABLES[table].columns.has(column)) throw new HttpError(400, `Filtre non autorisé : ${column}`);
    if (operator === 'eq') {
      if (value === null) clauses.push(`${quoteIdentifier(column)} IS NULL`);
      else { clauses.push(`${quoteIdentifier(column)} = ?`); values.push(value); }
    } else if (operator === 'in' && Array.isArray(value)) {
      if (!value.length) clauses.push('1 = 0');
      else { clauses.push(`${quoteIdentifier(column)} IN (${value.map(() => '?').join(',')})`); values.push(...value); }
    } else {
      throw new HttpError(400, `Opérateur de filtre non autorisé : ${operator}`);
    }
  }
  return { clauses, values };
}

function permissionAllows(permissions, module, action) {
  const list = Array.isArray(permissions) ? permissions : [];
  const candidates = ['*', `${module}.${action}`, `${module}.*`, `*.${action}`];
  return list.some((permission) => candidates.includes(permission));
}

async function loadTenantGrants(connection, user) {
  const [rows] = await connection.execute(
    `SELECT t.id AS tenant_id, t.owner_id, t.status AS tenant_status, tu.status AS member_status, r.permissions
       FROM tenants t
       LEFT JOIN tenant_users tu ON tu.tenant_id = t.id AND tu.user_id = ? AND tu.status = 'active'
       LEFT JOIN roles r ON r.id = tu.role_id
      WHERE t.owner_id = ? OR tu.user_id IS NOT NULL`,
    [user.id, user.id],
  );
  return rows.map((row) => ({ ...row, permissions: parseJson(row.permissions, []) ?? [] }));
}

function hasTenantPermission(grants, user, tenantId, module, action) {
  if (user.is_super_admin) return true;
  const grant = grants.find((item) => item.tenant_id === tenantId);
  if (!grant || grant.tenant_status !== 'active') return false;
  if (grant.owner_id === user.id) return true;
  if (grant.member_status !== 'active') return false;
  return module ? permissionAllows(grant.permissions, module, action) : true;
}

function tenantIds(grants, user, module = null, action = 'view') {
  if (user.is_super_admin) return null;
  return grants
    .filter((grant) => hasTenantPermission(grants, user, grant.tenant_id, module, action))
    .map((grant) => grant.tenant_id);
}

async function addReadScope(connection, table, user, grants, clauses) {
  const meta = TABLES[table];
  if (user.is_super_admin || meta.scope === 'catalog' || meta.scope === 'announcements') return;

  if (meta.scope === 'tenant') {
    const ids = tenantIds(grants, user, meta.module, 'view');
    if (ids === null) return;
    if (!ids.length) { clauses.push({ sql: '1 = 0', values: [] }); return; }
    clauses.push({ sql: `tenant_id IN (${ids.map(() => '?').join(',')})`, values: ids });
    return;
  }
  if (meta.scope === 'tenants') {
    const ids = tenantIds(grants, user);
    if (ids === null) return;
    if (!ids.length) { clauses.push({ sql: '1 = 0', values: [] }); return; }
    clauses.push({ sql: `id IN (${ids.map(() => '?').join(',')})`, values: ids });
    return;
  }
  if (meta.scope === 'profiles') {
    const [owned] = await connection.execute(
      `SELECT DISTINCT tu.user_id AS id FROM tenant_users tu JOIN tenants t ON t.id=tu.tenant_id
        WHERE t.owner_id=? AND t.status='active' AND tu.status='active'`, [user.id],
    );
    const ids = [...new Set([user.id, ...owned.map((row) => row.id)])];
    clauses.push({ sql: `id IN (${ids.map(() => '?').join(',')})`, values: ids });
    return;
  }
  if (meta.scope === 'tenant_users' || meta.scope === 'tenant_modules' || meta.scope === 'roles' || meta.scope === 'notifications' || meta.scope === 'audit_logs') {
    const ids = tenantIds(grants, user);
    if (ids === null) return;
    if (meta.scope === 'roles') {
      const relation = ids.length ? `tenant_id IS NULL OR tenant_id IN (${ids.map(() => '?').join(',')})` : 'tenant_id IS NULL';
      clauses.push({ sql: `(${relation})`, values: ids });
      return;
    }
    if (meta.scope === 'notifications') {
      if (!ids.length) { clauses.push({ sql: 'tenant_id IS NULL', values: [] }); return; }
    }
    if (!ids.length) {
      clauses.push(meta.scope === 'tenant_users' ? { sql: 'user_id = ?', values: [user.id] } : { sql: '1 = 0', values: [] });
      return;
    }
    const tenantClause = `tenant_id IN (${ids.map(() => '?').join(',')})`;
    if (meta.scope === 'tenant_users') clauses.push({ sql: `(user_id = ? OR ${tenantClause})`, values: [user.id, ...ids] });
    else clauses.push({ sql: tenantClause, values: ids });
  }
}

function buildWhere(filterResult, scopeClauses) {
  const clauses = [...filterResult.clauses, ...scopeClauses.map((item) => item.sql)];
  const values = [...filterResult.values, ...scopeClauses.flatMap((item) => item.values)];
  return { sql: clauses.length ? `WHERE ${clauses.map((clause) => `(${clause})`).join(' AND ')}` : '', values };
}

const TENANT_REFERENCES = {
  tenant_users: [{ column: 'role_id', table: 'roles', allowGlobal: true }],
  orders: [{ column: 'customer_id', table: 'customers' }],
  order_items: [{ column: 'order_id', table: 'orders' }, { column: 'product_id', table: 'products' }],
  invoices: [{ column: 'customer_id', table: 'customers' }],
  payments: [{ column: 'invoice_id', table: 'invoices' }],
  appointments: [{ column: 'customer_id', table: 'customers' }, { column: 'service_id', table: 'services' }],
  exam_questions: [{ column: 'exam_id', table: 'exams' }],
};

const DELETE_REFERENCE_CLEANUP = {
  customers: [['orders', 'customer_id'], ['invoices', 'customer_id'], ['appointments', 'customer_id'], ['pos_sales', 'customer_id']],
  products: [['order_items', 'product_id']],
  invoices: [['payments', 'invoice_id'], ['pos_sales', 'invoice_id']],
  orders: [['pos_sales', 'order_id']],
  services: [['appointments', 'service_id']],
};

const TENANT_DELETE_ORDER = [
  'tenant_users', 'tenant_modules', 'pos_sales', 'order_items', 'payments', 'exam_questions',
  'appointments', 'attendance', 'invoices', 'orders', 'expenses', 'products',
  'suppliers', 'customers', 'product_categories', 'branches', 'services', 'courses',
  'students', 'teachers', 'exams', 'notifications', 'audit_logs', 'roles',
];

async function validateTenantReferences(connection, table, row) {
  for (const reference of TENANT_REFERENCES[table] ?? []) {
    const id = row[reference.column];
    if (id == null) continue;
    const [related] = await connection.execute(
      `SELECT tenant_id FROM ${quoteIdentifier(reference.table)} WHERE id=? LIMIT 1`, [id],
    );
    if (!related.length) throw new HttpError(400, `Référence introuvable : ${reference.column}.`);
    const relatedTenant = related[0].tenant_id;
    if (reference.allowGlobal && relatedTenant == null) continue;
    if (relatedTenant !== row.tenant_id) {
      throw new HttpError(400, `La référence ${reference.column} doit appartenir au même espace.`);
    }
  }
}

export function projection(row, fields, table) {
  const normalized = normalizeRow(table, row);
  if (fields.includes('*')) return normalized;
  const result = {};
  for (const field of fields) if (Object.hasOwn(normalized, field)) result[field] = normalized[field];
  return result;
}

async function relationAllowed(connection, relation, parent, user, grants) {
  if (relation.table === 'profiles') {
    if (user.is_super_admin || parent.user_id === user.id) return true;
    const [rows] = await connection.execute(
      `SELECT 1 FROM tenant_users tu JOIN tenants t ON t.id=tu.tenant_id
        WHERE tu.tenant_id=? AND tu.user_id=? AND tu.status='active' AND t.owner_id=? AND t.status='active' LIMIT 1`,
      [parent.tenant_id, parent.user_id, user.id],
    );
    return rows.length > 0;
  }
  if (relation.table === 'roles' && parent.tenant_id) {
    return hasTenantPermission(grants, user, parent.tenant_id, null, 'view');
  }
  return true;
}

async function shapeRows(connection, table, rows, selection, user, grants) {
  const { baseFields, relations } = selection;
  const shaped = [];
  for (const raw of rows) {
    const parent = normalizeRow(table, raw);
    const result = baseFields.length ? projection(parent, baseFields, table) : {};
    for (const relation of relations) {
      const localValue = parent[relation.local];
      if (localValue == null || !(await relationAllowed(connection, relation, parent, user, grants))) {
        result[relation.name] = null;
        continue;
      }
      const [relatedRows] = await connection.execute(
        `SELECT * FROM ${quoteIdentifier(relation.table)} WHERE ${quoteIdentifier(relation.foreign)} = ? LIMIT 1`,
        [localValue],
      );
      if (!relatedRows.length) { result[relation.name] = null; continue; }
      const related = normalizeRow(relation.table, relatedRows[0]);
      result[relation.name] = relation.fields.includes('*')
        ? related
        : projection(related, relation.fields, relation.table);
    }
    shaped.push(result);
  }
  return shaped;
}

async function canWriteScope(connection, table, row, user, grants, action) {
  const scope = TABLES[table].scope;
  if (user.is_super_admin) return true;
  if (scope === 'catalog' || scope === 'announcements') return false;
  if (scope === 'tenant') return Boolean(row.tenant_id) && hasTenantPermission(grants, user, row.tenant_id, TABLES[table].module, action);
  if (scope === 'tenants') {
    if (action === 'create') return row.owner_id === user.id;
    const [rows] = await connection.execute('SELECT owner_id FROM tenants WHERE id=? LIMIT 1', [row.id]);
    return rows.length > 0 && rows[0].owner_id === user.id;
  }
  if (scope === 'profiles') return row.id === user.id;
  if (scope === 'tenant_users') {
    if (action === 'create' && row.user_id === user.id) return hasTenantPermission(grants, user, row.tenant_id, null, 'view');
    const [rows] = await connection.execute('SELECT owner_id FROM tenants WHERE id=? LIMIT 1', [row.tenant_id]);
    return rows.length > 0 && rows[0].owner_id === user.id;
  }
  if (scope === 'tenant_modules' || scope === 'roles') {
    const [rows] = await connection.execute('SELECT owner_id FROM tenants WHERE id=? LIMIT 1', [row.tenant_id]);
    return rows.length > 0 && rows[0].owner_id === user.id;
  }
  if (scope === 'notifications') return Boolean(row.tenant_id) && hasTenantPermission(grants, user, row.tenant_id, null, 'view');
  return false;
}

function prepareValues(table, row) {
  const meta = TABLES[table];
  const result = { ...row };
  for (const key of Object.keys(result)) {
    if (!meta.columns.has(key)) throw new HttpError(400, `Champ non autorisé : ${key}`);
    if (meta.json.has(key) && result[key] !== null && typeof result[key] !== 'string') result[key] = JSON.stringify(result[key]);
  }
  if (table === 'tenants' && Object.hasOwn(result, 'settings')) result.settings = sanitizeTenantSettings(result.settings);
  if (!result.id) result.id = randomUUID();
  if (table === 'profiles' && Object.hasOwn(result, 'is_super_admin')) {
    throw new HttpError(403, 'Le rôle Super Admin ne peut pas être modifié via l’API de données.');
  }
  return result;
}

async function ensureWriteAllowed(connection, table, rows, user, grants, action) {
  if (!rows.length) throw new HttpError(400, 'La requête ne contient aucune ligne.');
  for (const row of rows) {
    if (table === 'tenants' && action === 'create') {
      if (row.owner_id !== user.id && !user.is_super_admin) throw new HttpError(403, 'Vous ne pouvez créer qu’un espace dont vous êtes propriétaire.');
    }
    if (table === 'tenants' && action === 'create' && !user.is_super_admin
      && (row.plan_id != null || (row.status !== undefined && row.status !== 'active'))) {
      throw new HttpError(403, 'Le plan et le statut d’un espace sont réservés au Super Admin.');
    }
    if (table === 'tenants' && action === 'edit' && row.owner_id !== undefined && row.owner_id !== user.id && !user.is_super_admin) {
      throw new HttpError(403, 'Seul un Super Admin peut transférer la propriété d’un espace.');
    }
    if (table === 'profiles' && row.email !== undefined) {
      const [accounts] = await connection.execute('SELECT email FROM auth_users WHERE id=? LIMIT 1', [row.id]);
      if (accounts.length && String(accounts[0].email).toLowerCase() !== String(row.email).trim().toLowerCase()) {
        throw new HttpError(400, 'Le changement d’adresse doit passer par un parcours de vérification dédié.');
      }
    }
    if (table === 'profiles' && row.id !== user.id && !user.is_super_admin) throw new HttpError(403, 'Vous ne pouvez modifier que votre propre profil.');
    if (table === 'tenant_users' && action === 'create' && row.user_id !== user.id && !user.is_super_admin) {
      throw new HttpError(403, 'La gestion des comptes membres passe par la route dédiée.');
    }
    const requiredActions = action === 'upsert' ? ['create', 'edit'] : [action];
    for (const requiredAction of requiredActions) {
      if (!(await canWriteScope(connection, table, row, user, grants, requiredAction))) {
        throw new HttpError(403, 'Accès refusé pour cette opération.');
      }
    }
    await validateTenantReferences(connection, table, row);
  }
}

const OWNER_EDITABLE_TENANT_COLUMNS = new Set(['name', 'branding', 'settings']);

/**
 * Garde-fous des mises à jour. Le chemin `update` n'appelait pas ensureWriteAllowed :
 * un propriétaire pouvait donc changer owner_id, plan_id, status ou category_id de son espace,
 * et un utilisateur l'e-mail de son profil sans vérification.
 */
async function assertUpdateAllowed(connection, table, payload, existing, user) {
  if (table === 'tenants' && !user.is_super_admin) {
    const forbidden = Object.keys(payload).filter((column) => !OWNER_EDITABLE_TENANT_COLUMNS.has(column));
    if (forbidden.length) {
      throw new HttpError(403, `Seul un Super Admin peut modifier : ${forbidden.join(', ')}.`);
    }
  }
  if (table === 'profiles' && payload.email !== undefined) {
    for (const row of existing) {
      const [accounts] = await connection.execute('SELECT email FROM auth_users WHERE id=? LIMIT 1', [row.id]);
      if (accounts.length && String(accounts[0].email).toLowerCase() !== String(payload.email).trim().toLowerCase()) {
        throw new HttpError(400, 'Le changement d’adresse doit passer par un parcours de vérification dédié.');
      }
    }
  }
}

async function selectRows(connection, table, filterResult, user, grants, order, limit, countRequested) {
  const scopeClauses = [];
  await addReadScope(connection, table, user, grants, scopeClauses);
  const where = buildWhere(filterResult, scopeClauses);
  let count = null;
  if (countRequested) {
    const [countRows] = await connection.execute(
      `SELECT COUNT(*) AS total FROM ${quoteIdentifier(table)} ${where.sql}`,
      where.values,
    );
    count = Number(countRows[0].total);
  }
  const orderSql = order
    ? ` ORDER BY ${quoteIdentifier(order.column)} ${order.ascending ? 'ASC' : 'DESC'}`
    : '';
  const safeLimit = Math.min(500, Math.max(0, Number.isInteger(limit) ? limit : 500));
  const [rows] = await connection.execute(
    `SELECT * FROM ${quoteIdentifier(table)} ${where.sql}${orderSql} LIMIT ?`,
    [...where.values, safeLimit],
  );
  return { rows, count };
}

async function validateExistingRows(connection, table, filterResult, user, grants, action) {
  const scopeClauses = [];
  await addReadScope(connection, table, user, grants, scopeClauses);
  const where = buildWhere(filterResult, scopeClauses);
  const [rows] = await connection.execute(
    `SELECT * FROM ${quoteIdentifier(table)} ${where.sql} LIMIT 501 FOR UPDATE`, where.values,
  );
  if (rows.length >= 501) throw new HttpError(400, 'La modification en masse dépasse la limite autorisée.');
  for (const row of rows) {
    const authRow = table === 'tenants' ? row : { ...row, id: row.id };
    if (!(await canWriteScope(connection, table, authRow, user, grants, action))) throw new HttpError(403, 'Accès refusé pour cette opération.');
  }
  return rows;
}

async function executeQuery(body, user) {
  const table = String(body.table ?? '');
  const meta = TABLES[table];
  if (!meta) throw new HttpError(400, `Table inconnue : ${table}`);
  const operation = body.operation ?? 'select';
  if (!['select', 'insert', 'upsert', 'update', 'delete'].includes(operation)) throw new HttpError(400, 'Opération invalide.');
  if (meta.readOnly && operation !== 'select') throw new HttpError(403, 'Cette table est en lecture seule via l’API générique.');
  const connection = await pool.getConnection();
  try {
    const grants = await loadTenantGrants(connection, user);
    const filterResult = buildFilters(body.filters ?? [], table);

    if (operation === 'upsert' && table !== 'profiles') {
      throw new HttpError(400, 'L’upsert générique est limité aux profils de la session.');
    }

    if ((operation === 'update' || operation === 'delete') && filterResult.clauses.length === 0) {
      throw new HttpError(400, 'Un filtre est obligatoire pour modifier ou supprimer des lignes.');
    }

    if (operation === 'select') {
      const columns = typeof body.columns === 'string' ? body.columns : '*';
      const selection = parseSelection(columns, table);
      if (body.order && !meta.columns.has(body.order.column)) throw new HttpError(400, `Tri non autorisé : ${body.order.column}`);
      const { rows, count } = await selectRows(connection, table, filterResult, user, grants, body.order, body.limit, body.count === 'exact');
      const shaped = body.head ? null : await shapeRows(connection, table, rows, selection, user, grants);
      return formatResult(shaped, count, body);
    }

    await connection.beginTransaction();
    let resultData = null;
    if (operation === 'insert' || operation === 'upsert') {
      const rawRows = Array.isArray(body.payload) ? body.payload : [body.payload];
      if (!rawRows.length || rawRows.length > 100 || rawRows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
        throw new HttpError(400, 'Corps de requête invalide (maximum 100 lignes).');
      }
      const prepared = rawRows.map((row) => prepareValues(table, row));
      await ensureWriteAllowed(connection, table, prepared, user, grants, operation === 'insert' ? 'create' : 'upsert');
      const insertedIds = [];
      for (const row of prepared) {
        const columns = Object.keys(row);
        const names = columns.map(quoteIdentifier).join(', ');
        const placeholders = columns.map(() => '?').join(', ');
        const values = columns.map((column) => row[column]);
        const mutable = columns.filter((column) => column !== 'id');
        const conflictSql = operation === 'upsert'
          ? ` ON DUPLICATE KEY UPDATE ${mutable.length ? mutable.map((column) => `${quoteIdentifier(column)}=VALUES(${quoteIdentifier(column)})`).join(', ') : 'id=id'}`
          : '';
        await connection.execute(
          `INSERT INTO ${quoteIdentifier(table)} (${names}) VALUES (${placeholders})${conflictSql}`,
          values,
        );
        insertedIds.push(row.id);
      }
      if (body.returning) {
        const [rows] = await connection.execute(
          `SELECT * FROM ${quoteIdentifier(table)} WHERE id IN (${insertedIds.map(() => '?').join(',')})`, insertedIds,
        );
        resultData = await shapeRows(connection, table, rows, parseSelection(body.columns ?? '*', table), user, grants);
      }
    } else if (operation === 'update') {
      const payload = prepareValues(table, body.payload ?? {});
      delete payload.id;
      if (!Object.keys(payload).length) throw new HttpError(400, 'Aucune colonne à mettre à jour.');
      const existing = await validateExistingRows(connection, table, filterResult, user, grants, 'edit');
      await assertUpdateAllowed(connection, table, payload, existing, user);
      if (existing.length) {
        if (Object.hasOwn(payload, 'tenant_id') && existing.some((row) => row.tenant_id !== payload.tenant_id)) {
          throw new HttpError(400, 'Le déplacement d’une ligne vers un autre espace est interdit.');
        }
        for (const row of existing) await validateTenantReferences(connection, table, { ...row, ...payload });
        const assignments = Object.keys(payload).map((column) => `${quoteIdentifier(column)}=?`).join(', ');
        const updateValues = Object.entries(payload).map(([column, value]) => meta.json.has(column) && value !== null && typeof value !== 'string' ? JSON.stringify(value) : value);
        const ids = existing.map((row) => row.id);
        await connection.execute(
          `UPDATE ${quoteIdentifier(table)} SET ${assignments} WHERE id IN (${ids.map(() => '?').join(',')})`,
          [...updateValues, ...ids],
        );
        if (body.returning) {
          const selection = parseSelection(body.columns ?? '*', table);
          const scopedFilters = buildFilters([{ column: 'id', operator: 'in', value: ids }], table);
          const { rows } = await selectRows(connection, table, scopedFilters, user, grants, null, 500, false);
          resultData = await shapeRows(connection, table, rows, selection, user, grants);
        }
      } else if (body.returning) resultData = [];
    } else if (operation === 'delete') {
      const existing = await validateExistingRows(connection, table, filterResult, user, grants, 'delete');
      const ids = existing.map((row) => row.id);
      for (const row of existing) {
        if (table === 'tenants') {
          for (const childTable of TENANT_DELETE_ORDER) {
            await connection.execute(`DELETE FROM ${quoteIdentifier(childTable)} WHERE tenant_id=?`, [row.id]);
          }
        }
        for (const [childTable, column] of DELETE_REFERENCE_CLEANUP[table] ?? []) {
          await connection.execute(
            `UPDATE ${quoteIdentifier(childTable)} SET ${quoteIdentifier(column)}=NULL WHERE tenant_id=? AND ${quoteIdentifier(column)}=?`,
            [row.tenant_id, row.id],
          );
        }
      }
      if (ids.length) {
        await connection.execute(
          `DELETE FROM ${quoteIdentifier(table)} WHERE id IN (${ids.map(() => '?').join(',')})`, ids,
        );
      }
      resultData = body.returning ? [] : null;
    }
    await connection.commit();
    return formatResult(resultData, null, body);
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

function formatResult(data, count, body) {
  if (body.head) return { data: null, count };
  if (body.single) {
    if (!data || data.length !== 1) throw new HttpError(406, 'La requête devait retourner exactement une ligne.');
    return { data: data[0], count };
  }
  if (body.maybeSingle) {
    if (data && data.length > 1) throw new HttpError(406, 'La requête a retourné plusieurs lignes.');
    return { data: data?.[0] ?? null, count };
  }
  return { data, count };
}

export function createDataRouter(requireAuth) {
  const router = express.Router();
  router.post('/', requireAuth, async (req, res, next) => {
    try {
      const result = await executeQuery(req.body ?? {}, req.user);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  return router;
}

export { HttpError };
