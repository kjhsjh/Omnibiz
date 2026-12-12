// Test de bout en bout : démarre le vrai serveur sur MySQL. Activé avec TEST_MYSQL=1.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';

const enabled = process.env.TEST_MYSQL === '1';
const SECRET = 'integration-test-secret-with-more-than-32-characters';
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}/api`;
let db; let server;
const ids = {};

const token = (userId) => jwt.sign({ sub: userId }, SECRET, { expiresIn: '1h', issuer: 'omnibiz-api', audience: 'omnibiz-web' });
async function api(path, { as, method = 'GET', body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `Bearer ${token(as)}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
const query = (as, payload) => api('/query', { as, method: 'POST', body: payload });
const checkout = (as, body) => api('/pos/checkout', { as, method: 'POST', body });
const one = async (sql, params = []) => (await db.execute(sql, params))[0];

async function makeUser(name) {
  const id = randomUUID();
  const email = `${name}-${id.slice(0, 6)}@example.test`;
  await db.execute('INSERT INTO auth_users (id,email,password_hash) VALUES (?,?,?)', [id, email, 'x']);
  await db.execute('INSERT INTO profiles (id,full_name,email,locale) VALUES (?,?,?,?)', [id, name, email, 'fr']);
  return id;
}
async function makeTenant(categoryKey, ownerId) {
  const [cat] = await one('SELECT id FROM business_categories WHERE `key`=?', [categoryKey]);
  const id = randomUUID();
  await db.execute(
    'INSERT INTO tenants (id,name,slug,category_id,owner_id,owner_email) VALUES (?,?,?,?,?,?)',
    [id, `Test ${categoryKey}`, `t-${id}`, cat.id, ownerId, 'o@example.test'],
  );
  return id;
}
async function addMember(tenantId, userId, roleKey) {
  const [role] = await one('SELECT id FROM roles WHERE tenant_id IS NULL AND `key`=?', [roleKey]);
  await db.execute('INSERT INTO tenant_users (id,tenant_id,user_id,role_id,status) VALUES (?,?,?,?,?)', [randomUUID(), tenantId, userId, role.id, 'active']);
}
async function product(tenantId, name, price, stock) {
  const id = randomUUID();
  await db.execute('INSERT INTO products (id,tenant_id,name,price,stock) VALUES (?,?,?,?,?)', [id, tenantId, name, price, stock]);
  return id;
}

before(async () => {
  if (!enabled) return;
  const env = {
    ...process.env, PORT: String(PORT), JWT_SECRET: SECRET, NODE_ENV: 'development', AUTO_MIGRATE: 'true',
  };
  server = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (chunk) => process.stderr.write(chunk));
  for (let i = 0; i < 60; i += 1) {
    const ok = await fetch(`${BASE}/health`).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  db = await mysql.createConnection({
    host: process.env.MYSQL_HOST || '127.0.0.1', port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'omnibiz', password: process.env.MYSQL_PASSWORD || 'omnibiz_dev_password',
    database: process.env.MYSQL_DATABASE || 'omnibiz', decimalNumbers: true,
    allowPublicKeyRetrieval: process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
  });
  ids.owner = await makeUser('Owner');
  ids.cashier = await makeUser('Cashier');
  ids.outsider = await makeUser('Outsider');
  ids.retail = await makeTenant('retail', ids.owner);
  await addMember(ids.retail, ids.cashier, 'employee');
  ids.other = await makeTenant('retail', await makeUser('Other'));
  ids.pA = await product(ids.retail, 'Cahier', 10, 5);
  ids.pB = await product(ids.retail, 'Stylo', 2.5, 100);
  ids.foreign = await product(ids.other, 'Autre espace', 1, 9);
});

after(async () => {
  server?.kill();
  await db?.end();
});

const skip = enabled ? false : 'TEST_MYSQL=1 requis (MySQL nécessaire)';

test('tous les domaines reçoivent le module caisse', { skip }, async () => {
  const rows = await one('SELECT `key`, JSON_CONTAINS(JSON_EXTRACT(config, \'$.modules\'), JSON_QUOTE(\'pos\')) AS has_pos FROM business_categories');
  assert.ok(rows.length >= 7);
  for (const row of rows) assert.equal(Number(row.has_pos), 1, `pos absent du domaine ${row.key}`);
});

test('commerce : vente atomique, prix et stock côté serveur', { skip }, async () => {
  const cat = await api(`/pos/catalog?tenant_id=${ids.retail}`, { as: ids.owner });
  assert.equal(cat.status, 200);
  assert.equal(cat.body.data.profile.catalog, 'products');
  assert.equal(cat.body.data.profile.trackStock, true);
  assert.equal(cat.body.data.items.length, 2);

  // Le prix envoyé par le client (0.01) est ignoré : seul le prix en base compte.
  const sale = await checkout(ids.owner, {
    tenant_id: ids.retail, payment_method: 'cash', amount_tendered: 30,
    items: [{ id: ids.pA, qty: 2, unit_price: 0.01 }],
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  assert.equal(sale.body.data.total, 20);
  assert.equal(sale.body.data.change_due, 10);
  assert.equal(sale.body.data.receipt_no, '000001');
  const [stock] = await one('SELECT stock FROM products WHERE id=?', [ids.pA]);
  assert.equal(stock.stock, 3);
  const [invoice] = await one("SELECT amount,status,number FROM invoices WHERE tenant_id=? AND number='POS-000001'", [ids.retail]);
  assert.deepEqual({ ...invoice }, { amount: 20, status: 'paid', number: 'POS-000001' });
  assert.equal((await one('SELECT COUNT(*) n FROM payments WHERE tenant_id=?', [ids.retail]))[0].n, 1);
  assert.equal((await one('SELECT COUNT(*) n FROM order_items WHERE tenant_id=?', [ids.retail]))[0].n, 1);

  const second = await checkout(ids.owner, { tenant_id: ids.retail, payment_method: 'card', items: [{ id: ids.pB, qty: 1 }] });
  assert.equal(second.body.data.receipt_no, '000002');
});

test('stock insuffisant : refus complet, rien n’est écrit', { skip }, async () => {
  const before = (await one('SELECT COUNT(*) n FROM pos_sales WHERE tenant_id=?', [ids.retail]))[0].n;
  const res = await checkout(ids.owner, { tenant_id: ids.retail, payment_method: 'cash', items: [{ id: ids.pB, qty: 1 }, { id: ids.pA, qty: 99 }] });
  assert.equal(res.status, 409);
  assert.equal((await one('SELECT COUNT(*) n FROM pos_sales WHERE tenant_id=?', [ids.retail]))[0].n, before);
  assert.equal((await one('SELECT stock FROM products WHERE id=?', [ids.pB]))[0].stock, 99);
});

test('idempotence : le même client_ref ne crée qu’une vente', { skip }, async () => {
  const body = { tenant_id: ids.retail, payment_method: 'card', client_ref: randomUUID(), items: [{ id: ids.pB, qty: 1 }] };
  const a = await checkout(ids.owner, body);
  const b = await checkout(ids.owner, body);
  assert.equal(a.body.data.id, b.body.data.id);
  assert.equal((await one('SELECT COUNT(*) n FROM pos_sales WHERE client_ref=?', [body.client_ref]))[0].n, 1);
});

test('isolation et droits', { skip }, async () => {
  const foreignItem = await checkout(ids.owner, { tenant_id: ids.retail, payment_method: 'card', items: [{ id: ids.foreign, qty: 1 }] });
  assert.equal(foreignItem.status, 400);
  const cashier = await checkout(ids.cashier, { tenant_id: ids.retail, payment_method: 'card', items: [{ id: ids.pB, qty: 1 }] });
  assert.equal(cashier.status, 201);
  assert.equal((await checkout(ids.outsider, { tenant_id: ids.retail, payment_method: 'card', items: [{ id: ids.pB, qty: 1 }] })).status, 403);
  assert.equal((await api(`/pos/catalog?tenant_id=${ids.retail}`, { as: ids.outsider })).status, 403);
  assert.equal((await checkout(undefined, { tenant_id: ids.retail })).status, 401);
  assert.equal((await checkout(ids.owner, { tenant_id: ids.retail, payment_method: 'bitcoin', items: [{ id: ids.pB, qty: 1 }] })).status, 400);
  assert.equal((await checkout(ids.owner, { tenant_id: ids.retail, payment_method: 'cash', amount_tendered: 1, items: [{ id: ids.pB, qty: 1 }] })).status, 400);
});

test('domaines sans catalogue : lignes libres (éducation) et sans facturation (préparation examens)', { skip }, async () => {
  const school = await makeTenant('education', ids.owner);
  const bad = await checkout(ids.owner, { tenant_id: school, payment_method: 'cash', items: [{ qty: 1, unit_price: 50 }] });
  assert.equal(bad.status, 400);
  const ok = await checkout(ids.owner, { tenant_id: school, payment_method: 'cash', payer_name: 'Parent X', items: [{ label: 'Frais de scolarité', qty: 1, unit_price: 120.5 }] });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.data.total, 120.5);
  assert.equal(ok.body.data.customer_name, 'Parent X');
  assert.equal((await one('SELECT COUNT(*) n FROM invoices WHERE tenant_id=? AND status=\'paid\'', [school]))[0].n, 1);

  const prep = await makeTenant('exam_prep', ids.owner);
  const sale = await checkout(ids.owner, { tenant_id: prep, payment_method: 'transfer', items: [{ label: 'Inscription', qty: 1, unit_price: 80 }] });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  const [payment] = await one('SELECT invoice_id, amount FROM payments WHERE tenant_id=?', [prep]);
  assert.equal(payment.invoice_id, null);
  assert.equal(payment.amount, 80);
});

test('domaine prestations : le catalogue est celui des services', { skip }, async () => {
  const salon = await makeTenant('beauty_fitness', ids.owner);
  const serviceId = randomUUID();
  await db.execute('INSERT INTO services (id,tenant_id,name,price,description) VALUES (?,?,?,?,?)', [serviceId, salon, 'Coupe', 25, '']);
  const cat = await api(`/pos/catalog?tenant_id=${salon}`, { as: ids.owner });
  assert.equal(cat.body.data.profile.catalog, 'services');
  assert.equal(cat.body.data.items[0].name, 'Coupe');
  const sale = await checkout(ids.owner, { tenant_id: salon, payment_method: 'card', items: [{ id: serviceId, qty: 2 }] });
  assert.equal(sale.body.data.total, 50);
});

test('TVA incluse : calculée avec la configuration du propriétaire', { skip }, async () => {
  const shop = await makeTenant('retail', ids.owner);
  const p = await product(shop, 'Article TTC', 12, 10);
  const save = await query(ids.owner, { table: 'tenants', operation: 'update', filters: [{ column: 'id', operator: 'eq', value: shop }], payload: { settings: { receipt: { taxRate: 20, currency: 'tzs' } } } });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  const sale = await checkout(ids.owner, { tenant_id: shop, payment_method: 'card', items: [{ id: p, qty: 1 }] });
  assert.equal(sale.body.data.total, 12);
  assert.equal(sale.body.data.tax_amount, 2);
  assert.equal(sale.body.data.tax_rate, 20);
});

test('API générique : ticket validé, champs sensibles protégés, ventes en lecture seule', { skip }, async () => {
  const where = [{ column: 'id', operator: 'eq', value: ids.retail }];
  const save = await query(ids.owner, { table: 'tenants', operation: 'update', filters: where, payload: { settings: { receipt: { currency: 'zz9', fontSize: 99, paper: 'x', title: 'Ma boutique' } } }, returning: true, columns: '*' });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  const [row] = await one('SELECT settings FROM tenants WHERE id=?', [ids.retail]);
  const receipt = (typeof row.settings === 'string' ? JSON.parse(row.settings) : row.settings).receipt;
  assert.equal(receipt.currency, 'EUR');
  assert.equal(receipt.fontSize, 16);
  assert.equal(receipt.paper, '80');
  assert.equal(receipt.title, 'Ma boutique');

  for (const payload of [{ owner_id: ids.outsider }, { status: 'suspended' }, { category_id: null }, { name: 'ok', plan_id: null }]) {
    const res = await query(ids.owner, { table: 'tenants', operation: 'update', filters: where, payload });
    assert.equal(res.status, 403, `mise à jour interdite attendue pour ${JSON.stringify(payload)}`);
  }
  assert.equal((await query(ids.owner, { table: 'tenants', operation: 'update', filters: where, payload: { name: 'Renommé' } })).status, 200);

  assert.equal((await query(ids.owner, { table: 'profiles', operation: 'update', filters: [{ column: 'id', operator: 'eq', value: ids.owner }], payload: { email: 'pirate@example.test' } })).status, 400);

  const forged = await query(ids.owner, { table: 'pos_sales', operation: 'insert', payload: { tenant_id: ids.retail, seq: 999, receipt_no: 'X', line_items: [] } });
  assert.equal(forged.status, 403);
  assert.equal((await query(ids.owner, { table: 'pos_sales', operation: 'delete', filters: [{ column: 'tenant_id', operator: 'eq', value: ids.retail }] })).status, 403);

  const own = await query(ids.cashier, { table: 'pos_sales', operation: 'select', columns: '*', filters: [{ column: 'tenant_id', operator: 'eq', value: ids.retail }] });
  assert.ok(own.body.data.length >= 1);
  const foreignRead = await query(ids.cashier, { table: 'pos_sales', operation: 'select', columns: '*', filters: [{ column: 'tenant_id', operator: 'eq', value: ids.other }] });
  assert.equal(foreignRead.body.data.length, 0);
});

test('suppression d’une facture liée à une vente de caisse', { skip }, async () => {
  const [sale] = await one("SELECT invoice_id FROM pos_sales WHERE tenant_id=? AND invoice_id IS NOT NULL LIMIT 1", [ids.retail]);
  const res = await query(ids.owner, { table: 'invoices', operation: 'delete', filters: [{ column: 'id', operator: 'eq', value: sale.invoice_id }] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [after] = await one('SELECT COUNT(*) n FROM pos_sales WHERE invoice_id=?', [sale.invoice_id]);
  assert.equal(after.n, 0);
});
