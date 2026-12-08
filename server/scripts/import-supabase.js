import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { pool, migrateDatabase } from '../db.js';
import { TABLES, quoteIdentifier } from '../tables.js';

const ORDER = [
  'business_categories', 'platform_modules', 'subscription_plans', 'profiles',
  'tenants', 'roles', 'tenant_modules', 'tenant_users',
  'branches', 'product_categories', 'products', 'suppliers', 'customers',
  'orders', 'order_items', 'invoices', 'payments', 'expenses', 'services',
  'appointments', 'courses', 'students', 'teachers', 'exams', 'exam_questions',
  'attendance', 'notifications', 'audit_logs', 'announcements',
];
const WIPE_ORDER = [
  'tenant_users', 'tenant_modules', 'order_items', 'payments', 'exam_questions',
  'appointments', 'attendance', 'invoices', 'orders', 'expenses', 'products',
  'suppliers', 'customers', 'product_categories', 'branches', 'services', 'courses',
  'students', 'teachers', 'exams', 'notifications', 'audit_logs', 'roles', 'tenants',
  'announcements', 'profiles', 'auth_users', 'business_categories', 'platform_modules',
  'subscription_plans',
];

if (!process.argv.includes('--wipe-target')) {
  console.error('Refus par défaut : cet import efface les données Omnibiz/MySQL avant migration.');
  console.error('Relancez uniquement sur une base MySQL de destination vérifiée avec --wipe-target.');
  process.exit(2);
}

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) {
  throw new Error('Définissez SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env (ne jamais les exposer au navigateur).');
}

const source = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function loadTable(table) {
  const result = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await source.from(table).select('*').range(from, from + 999);
    if (error) throw new Error(`Export Supabase ${table}: ${error.message}`);
    result.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return result;
}

function mysqlValue(table, column, value) {
  if (value === undefined) return undefined;
  if (TABLES[table].json.has(column) && value !== null && typeof value !== 'string') return JSON.stringify(value);
  return value;
}

async function insertRows(connection, table, rows) {
  if (!rows.length) return;
  const meta = TABLES[table];
  for (let offset = 0; offset < rows.length; offset += 100) {
    const chunk = rows.slice(offset, offset + 100).map((sourceRow) => {
      const row = { ...sourceRow };
      if (!row.id) row.id = randomUUID();
      const columns = Object.keys(row).filter((column) => meta.columns.has(column) && row[column] !== undefined);
      const values = columns.map((column) => mysqlValue(table, column, row[column]));
      return { columns, values };
    });
    for (const row of chunk) {
      if (!row.columns.length) continue;
      const columnsSql = row.columns.map(quoteIdentifier).join(',');
      const placeholders = row.columns.map(() => '?').join(',');
      await connection.execute(
        `INSERT INTO ${quoteIdentifier(table)} (${columnsSql}) VALUES (${placeholders})`,
        row.values,
      );
    }
  }
}

const TENANT_REFERENCES = {
  orders: [['customer_id', 'customers']],
  order_items: [['order_id', 'orders'], ['product_id', 'products']],
  invoices: [['customer_id', 'customers']],
  payments: [['invoice_id', 'invoices']],
  appointments: [['customer_id', 'customers'], ['service_id', 'services']],
  exam_questions: [['exam_id', 'exams']],
};

function validateSnapshot(exported) {
  const rowsFor = (table) => exported.get(table) ?? [];
  const tenantIds = new Set(rowsFor('tenants').map((row) => row.id));
  const indexes = new Map(ORDER.map((table) => [
    table,
    new Map(rowsFor(table).map((row) => [row.id, row])),
  ]));

  for (const table of ORDER) {
    for (const row of rowsFor(table)) {
      if (TABLES[table].scope === 'tenant' && !tenantIds.has(row.tenant_id)) {
        throw new Error(`Tenant absent de l’export pour ${table}/${row.id}.`);
      }
      if (['tenant_users', 'tenant_modules'].includes(TABLES[table].scope) && !tenantIds.has(row.tenant_id)) {
        throw new Error(`Tenant absent de l’export pour ${table}/${row.id}.`);
      }
      if (table === 'roles' && row.tenant_id && !tenantIds.has(row.tenant_id)) {
        throw new Error(`Tenant absent de l’export pour roles/${row.id}.`);
      }
      for (const [column, targetTable] of TENANT_REFERENCES[table] ?? []) {
        if (row[column] == null) continue;
        const related = indexes.get(targetTable).get(row[column]);
        if (!related) throw new Error(`Référence ${table}.${column} introuvable pour ${row.id}.`);
        if (related.tenant_id !== row.tenant_id) {
          throw new Error(`Référence inter-tenant détectée dans ${table}/${row.id}; aucun effacement n’a été effectué.`);
        }
      }
    }
  }

  const profiles = new Map(rowsFor('profiles').map((row) => [row.id, row]));
  const roles = indexes.get('roles');
  for (const tenant of rowsFor('tenants')) {
    if (tenant.owner_id && !profiles.has(tenant.owner_id)) throw new Error(`Propriétaire manquant pour tenant/${tenant.id}.`);
    if (tenant.category_id && !indexes.get('business_categories').has(tenant.category_id)) throw new Error(`Catégorie manquante pour tenant/${tenant.id}.`);
    if (tenant.plan_id && !indexes.get('subscription_plans').has(tenant.plan_id)) throw new Error(`Plan manquant pour tenant/${tenant.id}.`);
  }
  for (const membership of rowsFor('tenant_users')) {
    if (!profiles.has(membership.user_id)) throw new Error(`Profil manquant pour tenant_users/${membership.id}.`);
    if (membership.role_id) {
      const role = roles.get(membership.role_id);
      if (!role || (role.tenant_id && role.tenant_id !== membership.tenant_id)) {
        throw new Error(`Rôle invalide ou inter-tenant pour tenant_users/${membership.id}.`);
      }
    }
  }
  const moduleKeys = new Set(rowsFor('platform_modules').map((row) => row.key));
  for (const membership of rowsFor('tenant_modules')) {
    if (!moduleKeys.has(membership.module_key)) throw new Error(`Module inconnu pour tenant_modules/${membership.id}.`);
  }

  const uniqueKeys = [
    ['business_categories', ['key']], ['platform_modules', ['key']],
    ['subscription_plans', ['name']], ['tenants', ['slug']],
    ['tenant_users', ['tenant_id', 'user_id']], ['tenant_modules', ['tenant_id', 'module_key']],
  ];
  for (const [table, columns] of uniqueKeys) {
    const seen = new Set();
    for (const row of rowsFor(table)) {
      const key = columns.map((column) => String(row[column] ?? '').trim().toLowerCase()).join('\u0000');
      if (seen.has(key)) throw new Error(`Valeur unique dupliquée dans ${table} (${columns.join(', ')}).`);
      seen.add(key);
    }
  }

  const emails = new Set();
  for (const profile of rowsFor('profiles')) {
    const email = String(profile.email ?? '').trim().toLowerCase() || `${profile.id}@legacy.invalid`;
    if (emails.has(email)) throw new Error(`Adresse e-mail dupliquée pour auth_users : ${email}`);
    emails.add(email);
  }
}

try {
  await migrateDatabase();
  const exported = new Map();
  for (const table of ORDER) {
    const rows = await loadTable(table);
    exported.set(table, rows);
    console.info(`[source] ${table}: ${rows.length} lignes`);
  }

  validateSnapshot(exported);
  const profiles = exported.get('profiles') ?? [];

  const placeholderHash = await bcrypt.hash(randomBytes(48).toString('base64url'), 12);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    try {
      for (const table of WIPE_ORDER) await connection.query(`DELETE FROM ${quoteIdentifier(table)}`);

      const authUsers = profiles.map((profile) => ({
        id: profile.id,
        email: String(profile.email ?? '').trim().toLowerCase() || `${profile.id}@legacy.invalid`,
        password_hash: placeholderHash,
      }));
      for (const account of authUsers) {
        await connection.execute(
          'INSERT INTO auth_users (id,email,password_hash) VALUES (?,?,?)',
          [account.id, account.email, account.password_hash],
        );
      }

      for (const table of ORDER) {
        const rows = exported.get(table) ?? [];
        if (table === 'profiles') {
          for (const profile of rows) {
            if (profile.is_super_admin) profile.is_super_admin = true;
          }
        }
        await insertRows(connection, table, rows);
        console.info(`[target] ${table}: ${rows.length} lignes importées`);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    connection.release();
  }

  const admins = profiles.filter((profile) => Boolean(profile.is_super_admin)).map((profile) => profile.email).filter(Boolean);
  console.info('Import terminé. Les mots de passe Supabase n’étant pas exportables, les comptes importés sont verrouillés par un hash aléatoire.');
  console.info('Définissez un nouveau mot de passe pour chaque compte à réactiver. Administrateurs source :', admins.join(', ') || '(aucun)');
  console.info('Utilisez: npm run admin:set-password -- adresse@example.com');
} catch (error) {
  console.error('Import Supabase échoué :', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
