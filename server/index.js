import 'dotenv/config';
import express from 'express';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT ?? 4000);
const sessionDays = 14;
const pool = mysql.createPool({
  host: process.env.MYSQL_HOST ?? '127.0.0.1',
  port: Number(process.env.MYSQL_PORT ?? 3306),
  database: process.env.MYSQL_DATABASE ?? 'omnibiz',
  user: process.env.MYSQL_USER ?? 'omnibiz',
  password: process.env.MYSQL_PASSWORD ?? '',
  waitForConnections: true,
  connectionLimit: 10,
  multipleStatements: true,
  dateStrings: true,
});

const tableMap = {
  profiles: 'users',
  business_categories: 'business_categories',
  platform_modules: 'platform_modules',
  subscription_plans: 'subscription_plans',
  tenants: 'tenants',
  tenant_modules: 'tenant_modules',
  roles: 'roles',
  tenant_users: 'tenant_users',
  branches: 'branches',
  product_categories: 'product_categories',
  products: 'products',
  suppliers: 'suppliers',
  customers: 'customers',
  orders: 'orders',
  order_items: 'order_items',
  invoices: 'invoices',
  payments: 'payments',
  expenses: 'expenses',
  services: 'services',
  appointments: 'appointments',
  courses: 'courses',
  students: 'students',
  teachers: 'teachers',
  exams: 'exams',
  exam_questions: 'exam_questions',
  attendance: 'attendance',
  notifications: 'notifications',
  audit_logs: 'audit_logs',
  announcements: 'announcements',
};

const columns = {
  profiles: ['id', 'full_name', 'email', 'locale', 'is_super_admin', 'created_at'],
  business_categories: ['id', 'key', 'name', 'description', 'icon', 'config', 'created_at'],
  platform_modules: ['id', 'key', 'name', 'description', 'icon', 'is_core'],
  subscription_plans: ['id', 'name', 'description', 'monthly_price', 'annual_price', 'max_employees', 'max_branches', 'is_active', 'sort_order'],
  tenants: ['id', 'name', 'slug', 'category_id', 'plan_id', 'owner_id', 'owner_email', 'status', 'branding', 'settings', 'created_at'],
  tenant_modules: ['id', 'tenant_id', 'module_key', 'enabled'],
  roles: ['id', 'tenant_id', 'key', 'name', 'permissions', 'is_system', 'created_at'],
  tenant_users: ['id', 'tenant_id', 'user_id', 'role_id', 'status', 'created_at'],
  branches: ['id', 'tenant_id', 'name', 'address', 'city', 'phone', 'created_at'],
  product_categories: ['id', 'tenant_id', 'name'],
  products: ['id', 'tenant_id', 'name', 'sku', 'category', 'price', 'cost', 'stock', 'low_stock_threshold', 'unit', 'created_at'],
  suppliers: ['id', 'tenant_id', 'name', 'phone', 'email', 'address'],
  customers: ['id', 'tenant_id', 'name', 'email', 'phone', 'loyalty_points', 'created_at'],
  orders: ['id', 'tenant_id', 'customer_id', 'reference', 'status', 'total', 'created_at'],
  order_items: ['id', 'tenant_id', 'order_id', 'product_id', 'quantity', 'unit_price'],
  invoices: ['id', 'tenant_id', 'customer_id', 'number', 'amount', 'status', 'due_date', 'created_at'],
  payments: ['id', 'tenant_id', 'invoice_id', 'amount', 'method', 'created_at'],
  expenses: ['id', 'tenant_id', 'label', 'category', 'amount', 'spent_at', 'created_at'],
  services: ['id', 'tenant_id', 'name', 'price', 'duration_min', 'description'],
  appointments: ['id', 'tenant_id', 'customer_id', 'service_id', 'staff_name', 'scheduled_at', 'status'],
  courses: ['id', 'tenant_id', 'title', 'subject', 'teacher_name', 'description', 'created_at'],
  students: ['id', 'tenant_id', 'full_name', 'email', 'class_name', 'parent_name', 'parent_phone', 'medical_notes', 'status', 'created_at'],
  teachers: ['id', 'tenant_id', 'full_name', 'email', 'subject', 'phone'],
  exams: ['id', 'tenant_id', 'title', 'subject', 'duration_min', 'status', 'created_at'],
  exam_questions: ['id', 'tenant_id', 'exam_id', 'question_text', 'options', 'correct_index', 'explanation'],
  attendance: ['id', 'tenant_id', 'person_name', 'person_type', 'att_date', 'status'],
  notifications: ['id', 'tenant_id', 'title', 'message', 'level', 'read_at', 'created_at'],
  audit_logs: ['id', 'tenant_id', 'user_id', 'action', 'entity', 'details', 'created_at'],
  announcements: ['id', 'title', 'body', 'level', 'created_at'],
};

const tenantTables = new Set([
  'branches', 'product_categories', 'products', 'suppliers', 'customers', 'orders', 'order_items',
  'invoices', 'payments', 'expenses', 'services', 'appointments', 'courses', 'students', 'teachers',
  'exams', 'exam_questions', 'attendance', 'tenant_modules', 'notifications', 'audit_logs',
]);
const jsonColumns = new Set(['config', 'branding', 'settings', 'permissions', 'options', 'details']);
const publicReadTables = new Set(['business_categories', 'platform_modules', 'subscription_plans', 'announcements']);
const platformWriteTables = new Set(['business_categories', 'platform_modules', 'subscription_plans', 'announcements']);

app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOW_ORIGIN ?? '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function id() {
  return crypto.randomUUID();
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function email(value) {
  return String(value ?? '').trim().toLowerCase();
}

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    locale: row.locale,
    is_super_admin: Boolean(row.is_super_admin),
  };
}

function errorMessage(res, status, message) {
  return res.status(status).json({ error: message });
}

function safeJson(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function normalizeRows(rows) {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, jsonColumns.has(key) ? safeJson(value) : value])));
}

async function userFromToken(req) {
  const header = req.get('authorization') ?? '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  const [rows] = await pool.query(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > NOW() LIMIT 1`,
    [tokenHash(token)],
  );
  return rows[0] ?? null;
}

async function requireUser(req, res, next) {
  try {
    const user = await userFromToken(req);
    if (!user) return errorMessage(res, 401, 'Session invalide.');
    req.user = user;
    next();
  } catch (cause) {
    console.error('authentication failed', cause);
    errorMessage(res, 500, 'Service indisponible.');
  }
}

async function createSession(user) {
  const accessToken = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + sessionDays * 86400000);
  await pool.query(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    [tokenHash(accessToken), user.id, expiresAt],
  );
  return { access_token: accessToken, expires_at: expiresAt.toISOString(), user: publicUser(user) };
}

function splitSelection(selection) {
  const parts = [];
  let current = '';
  let depth = 0;
  for (const character of selection) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function tableSql(table) {
  const mapped = tableMap[table];
  if (!mapped) throw new Error('unknown table');
  return `\`${mapped}\``;
}

function selectedColumns(table, selection) {
  const allowed = columns[table];
  const parts = splitSelection(selection || '*');
  const requested = parts.filter((part) => !part.includes('(')).map((part) => part.trim());
  const list = requested.length === 0 || requested.includes('*') ? allowed : requested;
  if (list.some((field) => !allowed.includes(field))) throw new Error('invalid column');
  return list;
}

function nestedSelections(selection) {
  return splitSelection(selection || '*').filter((part) => part.includes('('));
}

async function accessSql(table, user) {
  if (user.is_super_admin) return { sql: '', params: [] };
  if (publicReadTables.has(table)) return { sql: '', params: [] };
  if (table === 'profiles') {
    return {
      sql: `(u.id = ? OR EXISTS (SELECT 1 FROM tenant_users tu JOIN tenants t ON t.id = tu.tenant_id WHERE tu.user_id = u.id AND t.owner_id = ?))`,
      params: [user.id, user.id],
    };
  }
  if (table === 'tenants') {
    return {
      sql: `(t.owner_id = ? OR EXISTS (SELECT 1 FROM tenant_users tu WHERE tu.tenant_id = t.id AND tu.user_id = ? AND tu.status = 'active'))`,
      params: [user.id, user.id],
    };
  }
  if (table === 'tenant_users') {
    return {
      sql: `(tu.user_id = ? OR EXISTS (SELECT 1 FROM tenants t WHERE t.id = tu.tenant_id AND (t.owner_id = ? OR EXISTS (SELECT 1 FROM tenant_users own WHERE own.tenant_id = t.id AND own.user_id = ? AND own.status = 'active'))))`,
      params: [user.id, user.id, user.id],
    };
  }
  if (table === 'roles') {
    return {
      sql: `(r.tenant_id IS NULL OR EXISTS (SELECT 1 FROM tenant_users tu WHERE tu.tenant_id = r.tenant_id AND tu.user_id = ? AND tu.status = 'active'))`,
      params: [user.id],
    };
  }
  if (tenantTables.has(table)) {
    return {
      sql: `(tenant_id IS NULL OR tenant_id IN (SELECT tu.tenant_id FROM tenant_users tu WHERE tu.user_id = ? AND tu.status = 'active') OR tenant_id IN (SELECT t.id FROM tenants t WHERE t.owner_id = ?))`,
      params: [user.id, user.id],
    };
  }
  return { sql: '1 = 0', params: [] };
}

function filtersFromQuery(raw) {
  try {
    const filters = JSON.parse(raw || '[]');
    if (!Array.isArray(filters)) throw new Error('invalid filters');
    return filters;
  } catch {
    throw new Error('invalid filters');
  }
}

function addFilters(table, filters, sqlParts, params) {
  const allowed = columns[table];
  for (const filter of filters) {
    if (!filter || !allowed.includes(filter.field)) throw new Error('invalid filter');
    sqlParts.push(`\`${filter.field}\` = ?`);
    params.push(filter.value);
  }
}

async function relationRows(table, rows, selection) {
  const nested = nestedSelections(selection);
  if (!nested.length || !rows.length) return rows;
  const result = rows.map((row) => ({ ...row }));

  if (table === 'tenants' && nested.some((x) => x.startsWith('business_categories('))) {
    const ids = [...new Set(rows.map((row) => row.category_id).filter(Boolean))];
    const [categoryRows] = ids.length
      ? await pool.query('SELECT id, name, `key`, description, icon, config FROM business_categories WHERE id IN (?)', [ids])
      : [[]];
    const byId = new Map(normalizeRows(categoryRows).map((row) => [row.id, row]));
    result.forEach((row) => { row.business_categories = byId.get(row.category_id) ?? null; });
  }

  if (table === 'tenant_users') {
    if (nested.some((x) => x.startsWith('profiles('))) {
      const ids = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
      const [profileRows] = ids.length
        ? await pool.query('SELECT id, full_name, email FROM users WHERE id IN (?)', [ids])
        : [[]];
      const byId = new Map(profileRows.map((row) => [row.id, row]));
      result.forEach((row) => { row.profiles = byId.get(row.user_id) ?? null; });
    }
    if (nested.some((x) => x.startsWith('roles('))) {
      const ids = [...new Set(rows.map((row) => row.role_id).filter(Boolean))];
      const [roleRows] = ids.length
        ? await pool.query('SELECT id, name, `key` FROM roles WHERE id IN (?)', [ids])
        : [[]];
      const byId = new Map(roleRows.map((row) => [row.id, row]));
      result.forEach((row) => { row.roles = byId.get(row.role_id) ?? null; });
    }
  }
  return result;
}

async function queryRows(table, user, query) {
  const selected = selectedColumns(table, query.select);
  const sqlTable = tableSql(table);
  const alias = table === 'profiles' ? 'u' : table === 'tenants' ? 't' : table === 'tenant_users' ? 'tu' : table === 'roles' ? 'r' : 'x';
  const source = `${sqlTable} ${alias}`;
  const fieldSql = selected.map((field) => `${alias}.\`${field}\``).join(', ');
  const access = await accessSql(table, user);
  const sqlParts = ['1 = 1'];
  const params = [];
  if (access.sql) {
    sqlParts.push(access.sql.replaceAll('tenant_id', `${alias}.tenant_id`).replaceAll('u.', table === 'profiles' ? 'u.' : 'u.'));
    params.push(...access.params);
  }
  addFilters(table, filtersFromQuery(query.filters), sqlParts, params);
  const where = sqlParts.join(' AND ');
  const [countRows] = await pool.query(`SELECT COUNT(*) AS count FROM ${source} WHERE ${where}`, params);
  const count = Number(countRows[0]?.count ?? 0);
  if (query.head === 'true') return { data: null, count };
  let sql = `SELECT ${fieldSql} FROM ${source} WHERE ${where}`;
  if (query.order) {
    const [field, direction] = String(query.order).split('.');
    if (!columns[table].includes(field)) throw new Error('invalid order');
    sql += ` ORDER BY ${alias}.\`${field}\` ${direction === 'asc' ? 'ASC' : 'DESC'}`;
  }
  const limit = Math.min(Math.max(Number(query.limit ?? 1000), 1), 1000);
  const offset = Math.max(Number(query.offset ?? 0), 0);
  sql += ' LIMIT ? OFFSET ?';
  params.push(limit, offset);
  const [rows] = await pool.query(sql, params);
  return { data: normalizeRows(await relationRows(table, rows, query.select)), count };
}

function payloadFor(table, values, user) {
  const allowed = new Set(columns[table]);
  const payload = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (allowed.has(key) && key !== 'created_at') payload[key] = value;
  }
  if (!payload.id) payload.id = id();
  if (tenantTables.has(table) && !payload.tenant_id) throw new Error('tenant_id requis');
  if (table === 'tenants' && !user.is_super_admin) payload.owner_id = user.id;
  if (table === 'profiles') {
    delete payload.is_super_admin;
  }
  return payload;
}

async function canWrite(table, user, payload, action) {
  if (user.is_super_admin) return true;
  if (platformWriteTables.has(table)) return false;
  if (table === 'profiles') return payload.id === user.id;
  if (table === 'tenants') return action === 'insert' || payload.owner_id === user.id;
  if (table === 'tenant_users') {
    if (action === 'insert') {
      const [rows] = await pool.query('SELECT owner_id FROM tenants WHERE id = ?', [payload.tenant_id]);
      return rows[0]?.owner_id === user.id && payload.user_id === user.id;
    }
    return false;
  }
  if (table === 'roles') {
    if (!payload.tenant_id) return false;
    return hasTenantAccess(user, payload.tenant_id, true);
  }
  if (tenantTables.has(table)) return hasTenantAccess(user, payload.tenant_id, true);
  return false;
}

async function hasTenantAccess(user, tenantId, ownerOnly = false) {
  if (user.is_super_admin) return true;
  const [rows] = await pool.query(
    ownerOnly
      ? 'SELECT id FROM tenants WHERE id = ? AND owner_id = ? LIMIT 1'
      : `SELECT t.id FROM tenants t LEFT JOIN tenant_users tu ON tu.tenant_id = t.id AND tu.user_id = ? AND tu.status = 'active' WHERE t.id = ? AND (t.owner_id = ? OR tu.user_id IS NOT NULL) LIMIT 1`,
    ownerOnly ? [tenantId, user.id] : [user.id, tenantId, user.id],
  );
  return Boolean(rows[0]);
}

async function writeRows(req, res) {
  const table = req.params.table;
  if (!tableMap[table]) return errorMessage(res, 404, 'Ressource introuvable.');
  try {
    const user = req.user;
    const values = Array.isArray(req.body.values) ? req.body.values : [req.body.values];
    const payloads = values.map((value) => payloadFor(table, value, user));
    for (const payload of payloads) {
      if (!(await canWrite(table, user, payload, req.method === 'POST' ? 'insert' : 'update'))) {
        return errorMessage(res, 403, 'Action non autorisée.');
      }
    }

    const sqlTable = tableSql(table);
    if (table === 'profiles') {
      const payload = payloads[0];
      const assignments = Object.keys(payload).filter((key) => key !== 'id');
      if (!assignments.length) return res.json({ data: null, error: null });
      const sql = `INSERT INTO users (id, ${assignments.map((key) => `\`${key}\``).join(', ')}) VALUES (?, ${assignments.map(() => '?').join(', ')}) ON DUPLICATE KEY UPDATE ${assignments.map((key) => `\`${key}\` = VALUES(\`${key}\`)`).join(', ')}`;
      await pool.query(sql, [payload.id, ...assignments.map((key) => payload[key])]);
      return res.json({ data: null, error: null });
    }

    for (const payload of payloads) {
      const keys = Object.keys(payload);
      const placeholders = keys.map(() => '?').join(', ');
      const valuesList = keys.map((key) => payload[key]);
      if (req.method === 'POST' && req.body.upsert) {
        const updates = keys.filter((key) => key !== 'id').map((key) => `\`${key}\` = VALUES(\`${key}\`)`);
        await pool.query(`INSERT INTO ${sqlTable} (${keys.map((key) => `\`${key}\``).join(', ')}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates.join(', ')}`, valuesList);
      } else if (req.method === 'POST') {
        await pool.query(`INSERT INTO ${sqlTable} (${keys.map((key) => `\`${key}\``).join(', ')}) VALUES (${placeholders})`, valuesList);
      } else {
        const filters = Object.entries(req.body.filters ?? {});
        if (!filters.length) return errorMessage(res, 400, 'Filtre requis.');
        const where = filters.map(([key]) => `\`${key}\` = ?`).join(' AND ');
        await pool.query(`UPDATE ${sqlTable} SET ${keys.filter((key) => key !== 'id').map((key) => `\`${key}\` = ?`).join(', ')} WHERE ${where}`, [...keys.filter((key) => key !== 'id').map((key) => payload[key]), ...filters.map(([, value]) => value)]);
      }
    }
    res.json({ data: null, error: null });
  } catch (cause) {
    console.error('write failed', cause);
    errorMessage(res, 400, 'Enregistrement impossible.');
  }
}

async function deleteRows(req, res) {
  const table = req.params.table;
  if (!tableMap[table]) return errorMessage(res, 404, 'Ressource introuvable.');
  try {
    const filters = Object.entries(req.body.filters ?? {});
    if (!filters.length) return errorMessage(res, 400, 'Filtre requis.');
    const access = await accessSql(table, req.user);
    const sqlParts = [filters.map(([key]) => {
      if (!columns[table].includes(key)) throw new Error('invalid filter');
      return `\`${key}\` = ?`;
    }).join(' AND ')];
    const params = filters.map(([, value]) => value);
    if (access.sql) {
      sqlParts.push(access.sql.replaceAll('tenant_id', table === 'tenants' ? 't.id' : table === 'tenant_users' ? 'tu.tenant_id' : 'x.tenant_id'));
      params.push(...access.params);
    }
    const alias = table === 'tenants' ? 't' : table === 'tenant_users' ? 'tu' : 'x';
    await pool.query(`DELETE FROM ${tableSql(table)} ${alias} WHERE ${sqlParts.join(' AND ')}`, params);
    res.json({ data: null, error: null });
  } catch (cause) {
    console.error('delete failed', cause);
    errorMessage(res, 400, 'Suppression impossible.');
  }
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const userEmail = email(req.body.email);
    const password = String(req.body.password ?? '');
    const fullName = String(req.body.full_name ?? '').trim();
    if (!userEmail || password.length < 6) return errorMessage(res, 400, 'E-mail ou mot de passe invalide.');
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [countRows] = await connection.query('SELECT COUNT(*) AS count FROM users FOR UPDATE');
      const [existing] = await connection.query('SELECT id FROM users WHERE email = ? LIMIT 1', [userEmail]);
      if (existing.length) {
        await connection.rollback();
        return errorMessage(res, 409, 'Ce compte existe déjà.');
      }
      const user = {
        id: id(), email: userEmail, full_name: fullName, locale: 'fr', is_super_admin: Number(countRows[0].count) === 0,
        password_hash: await bcrypt.hash(password, 12),
      };
      await connection.query('INSERT INTO users (id, email, full_name, locale, is_super_admin, password_hash) VALUES (?, ?, ?, ?, ?, ?)', [user.id, user.email, user.full_name, user.locale, user.is_super_admin, user.password_hash]);
      await connection.commit();
      const session = await createSession(user);
      res.status(201).json({ data: { user: publicUser(user), session } });
    } catch (cause) {
      await connection.rollback();
      throw cause;
    } finally {
      connection.release();
    }
  } catch (cause) {
    console.error('signup failed', cause);
    errorMessage(res, 400, 'Création du compte impossible.');
  }
});

app.post('/api/auth/signin', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [email(req.body.email)]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(String(req.body.password ?? ''), user.password_hash))) return errorMessage(res, 401, 'E-mail ou mot de passe incorrect.');
    const session = await createSession(user);
    res.json({ data: { user: publicUser(user), session } });
  } catch (cause) {
    console.error('signin failed', cause);
    errorMessage(res, 500, 'Connexion impossible.');
  }
});

app.get('/api/auth/session', async (req, res) => {
  try {
    const user = await userFromToken(req);
    if (!user) return res.json({ data: { session: null } });
    res.json({ data: { session: { access_token: req.get('authorization').slice(7), user: publicUser(user) } } });
  } catch (cause) {
    console.error('session lookup failed', cause);
    res.json({ data: { session: null } });
  }
});

app.post('/api/auth/signout', requireUser, async (req, res) => {
  const token = req.get('authorization').slice(7).trim();
  await pool.query('DELETE FROM sessions WHERE token_hash = ?', [tokenHash(token)]);
  res.json({ data: null });
});

app.patch('/api/auth/password', requireUser, async (req, res) => {
  const password = String(req.body.password ?? '');
  if (password.length < 6) return errorMessage(res, 400, 'Le mot de passe doit contenir au moins 6 caractères.');
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 12), req.user.id]);
  res.json({ data: { user: publicUser(req.user) } });
});

app.post('/api/auth/bootstrap', requireUser, async (req, res) => {
  const [rows] = await pool.query('SELECT id FROM users WHERE is_super_admin = TRUE LIMIT 1');
  if (!rows.length) await pool.query('UPDATE users SET is_super_admin = TRUE WHERE id = ?', [req.user.id]);
  res.json({ data: null });
});

app.post('/api/tenant-users', requireUser, async (req, res) => {
  try {
    const { action = 'add', tenant_id: tenantId } = req.body;
    if (!tenantId) return errorMessage(res, 400, 'Entreprise requise.');
    const [tenantRows] = await pool.query('SELECT * FROM tenants WHERE id = ? LIMIT 1', [tenantId]);
    const tenant = tenantRows[0];
    if (!tenant) return errorMessage(res, 404, 'Entreprise introuvable.');
    const isOwner = tenant.owner_id === req.user.id;
    if (!req.user.is_super_admin && !isOwner) return errorMessage(res, 403, 'Action non autorisée.');

    if (action === 'reset_password') {
      if (!req.user.is_super_admin) return errorMessage(res, 403, 'Action non autorisée.');
      const password = String(req.body.password ?? '');
      if (!req.body.user_id || password.length < 6) return errorMessage(res, 400, 'Données invalides.');
      await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 12), req.body.user_id]);
      return res.json({ ok: true });
    }

    if (action === 'remove') {
      if (!req.body.user_id || req.body.user_id === tenant.owner_id || req.body.user_id === req.user.id) return errorMessage(res, 400, 'Ce membre ne peut pas être retiré.');
      await pool.query('DELETE FROM tenant_users WHERE tenant_id = ? AND user_id = ?', [tenantId, req.body.user_id]);
      return res.json({ ok: true });
    }

    const userEmail = email(req.body.email);
    const password = String(req.body.password ?? '');
    const roleKey = String(req.body.role ?? 'employee');
    if (!userEmail) return errorMessage(res, 400, 'E-mail requis.');
    const [existingRows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [userEmail]);
    let member = existingRows[0];
    if (!member) {
      if (password.length < 6) return errorMessage(res, 400, 'Un mot de passe de 6 caractères minimum est requis.');
      member = { id: id(), email: userEmail, full_name: String(req.body.full_name ?? '').trim(), locale: 'fr', is_super_admin: false, password_hash: await bcrypt.hash(password, 12) };
      await pool.query('INSERT INTO users (id, email, full_name, locale, is_super_admin, password_hash) VALUES (?, ?, ?, ?, FALSE, ?)', [member.id, member.email, member.full_name, member.locale, member.password_hash]);
    }
    const [roleRows] = await pool.query('SELECT id FROM roles WHERE `key` = ? AND tenant_id IS NULL LIMIT 1', [roleKey]);
    const role = roleRows[0];
    if (!role) return errorMessage(res, 400, 'Rôle invalide.');
    await pool.query('INSERT INTO tenant_users (id, tenant_id, user_id, role_id, status) VALUES (?, ?, ?, ?, \'active\') ON DUPLICATE KEY UPDATE role_id = VALUES(role_id), status = \'active\'', [id(), tenantId, member.id, role.id]);
    if (roleKey === 'owner') await pool.query('UPDATE tenants SET owner_id = ?, owner_email = ? WHERE id = ?', [member.id, member.email, tenantId]);
    res.json({ ok: true, user_id: member.id });
  } catch (cause) {
    console.error('tenant user operation failed', cause);
    errorMessage(res, 400, 'Opération sur le compte impossible.');
  }
});

app.get('/api/data/:table', requireUser, async (req, res) => {
  const table = req.params.table;
  if (!tableMap[table]) return errorMessage(res, 404, 'Ressource introuvable.');
  try {
    const result = await queryRows(table, req.user, req.query);
    res.json(result);
  } catch (cause) {
    console.error('read failed', cause);
    errorMessage(res, 400, 'Lecture impossible.');
  }
});

app.post('/api/data/:table', requireUser, writeRows);
app.patch('/api/data/:table', requireUser, writeRows);
app.delete('/api/data/:table', requireUser, deleteRows);

const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distPath, 'index.html'));
});

async function start() {
  const schema = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  app.listen(port, '0.0.0.0', () => {
    console.log(`OmniBiz intranet server listening on port ${port}`);
  });
}

start().catch((cause) => {
  console.error('Unable to start OmniBiz server', cause);
  process.exitCode = 1;
});
