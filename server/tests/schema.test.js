import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TABLES, RELATIONS } from '../tables.js';
import { projection } from '../data-api.js';

const schema = [
  await readFile(new URL('../migrations/001_schema.sql', import.meta.url), 'utf8'),
  await readFile(new URL('../migrations/003_pos.sql', import.meta.url), 'utf8'),
].join('\n');
const dataApi = await readFile(new URL('../data-api.js', import.meta.url), 'utf8');
const importer = await readFile(new URL('../scripts/import-supabase.js', import.meta.url), 'utf8');
const dbConfig = await readFile(new URL('../db.js', import.meta.url), 'utf8');

function tableDdl(table) {
  const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${escaped} \\(([\\s\\S]*?)\\n\\) ENGINE=InnoDB`, 'i'));
  assert.ok(match, `table SQL absente: ${table}`);
  return match[1];
}

test('chaque table exposée par l’API existe dans la migration MySQL', () => {
  for (const table of Object.keys(TABLES)) tableDdl(table);
});

test('chaque colonne exposée par l’API existe dans sa table SQL', () => {
  for (const [table, meta] of Object.entries(TABLES)) {
    const ddl = tableDdl(table);
    for (const column of meta.columns) {
      const identifier = column === 'key' ? '`key`' : column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      assert.match(ddl, new RegExp(`^\\s*${identifier}\\s`, 'm'), `${table}.${column} absente du SQL`);
    }
  }
});

test('les relations imbriquées ne ciblent que des tables et colonnes existantes', () => {
  for (const [table, relations] of Object.entries(RELATIONS)) {
    assert.ok(TABLES[table], `table source inconnue: ${table}`);
    for (const [name, relation] of Object.entries(relations)) {
      assert.ok(TABLES[relation.table], `${table}.${name}: table cible inconnue`);
      assert.ok(TABLES[table].columns.has(relation.local), `${table}.${name}: colonne locale absente`);
      assert.ok(TABLES[relation.table].columns.has(relation.foreign), `${table}.${name}: colonne distante absente`);
    }
  }
});

test('la projection normalise les lignes SELECT selon le nom de table', () => {
  const row = projection({ id: 'profile-1', is_super_admin: 1, email: 'admin@example.invalid' }, ['id', 'is_super_admin'], 'profiles');
  assert.deepEqual(row, { id: 'profile-1', is_super_admin: true });
});

test('les fichiers de migration SQL sont exclusivement MySQL et idempotents côté DDL', () => {
  assert.match(schema, /CREATE TABLE IF NOT EXISTS auth_users/i);
  assert.doesNotMatch(schema, /\b(uuid|timestamptz|jsonb|gen_random_uuid|REFERENCES auth\.users)\b/i);
  assert.doesNotMatch(schema, /^\s*USE\s+/im);
});

test('les relations métier imposent le même tenant dans les clés étrangères SQL', () => {
  const relations = [
    ['orders', 'fk_orders_customer_tenant', 'customers(tenant_id, id)'],
    ['order_items', 'fk_order_items_order_tenant', 'orders(tenant_id, id)'],
    ['order_items', 'fk_order_items_product_tenant', 'products(tenant_id, id)'],
    ['invoices', 'fk_invoices_customer_tenant', 'customers(tenant_id, id)'],
    ['payments', 'fk_payments_invoice_tenant', 'invoices(tenant_id, id)'],
    ['appointments', 'fk_appointments_customer_tenant', 'customers(tenant_id, id)'],
    ['appointments', 'fk_appointments_service_tenant', 'services(tenant_id, id)'],
    ['exam_questions', 'fk_exam_questions_exam_tenant', 'exams(tenant_id, id)'],
  ];
  for (const [table, constraint, target] of relations) {
    assert.match(tableDdl(table), new RegExp(`CONSTRAINT ${constraint} FOREIGN KEY \\(tenant_id,`));
    assert.ok(tableDdl(table).includes(`REFERENCES ${target}`), `${table}.${constraint} ne vise pas ${target}`);
  }
});

test('update/delete verrouillent les lignes autorisées et mutent par ID plutôt que par filtre client', () => {
  assert.ok(dataApi.includes('LIMIT 501 FOR UPDATE'));
  assert.match(dataApi, /UPDATE \$\{quoteIdentifier\(table\)\} SET \$\{assignments\} WHERE id IN/);
  assert.match(dataApi, /DELETE FROM \$\{quoteIdentifier\(table\)\} WHERE id IN/);
  assert.ok(dataApi.includes('Le déplacement d’une ligne vers un autre espace est interdit.'));
  assert.ok(dataApi.includes('L’upsert générique est limité aux profils de la session.'));
});

test('l’import valide le snapshot avant un remplacement MySQL transactionnel', () => {
  assert.ok(importer.includes('validateSnapshot(exported);'));
  assert.ok(importer.includes('await connection.beginTransaction();'));
  assert.ok(importer.includes('await connection.rollback();'));
  assert.doesNotMatch(importer, /FOREIGN_KEY_CHECKS\s*=\s*0/i);
});

test('la configuration réseau MySQL garde la validation TLS et la récupération de clé désactivée par défaut', () => {
  assert.ok(dbConfig.includes('rejectUnauthorized: true'));
  assert.ok(dbConfig.includes("process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'"));
});
