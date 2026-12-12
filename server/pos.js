import express from 'express';
import rateLimit from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { HttpError } from './data-api.js';
import { sanitizeReceiptConfig } from './receipt-config.js';
import {
  buildLines, computeTotals, enabledModules, formatReceiptNo, fromCents, permissionAllows,
  quantitiesByRef, resolveProfile, settlePayment, PAYMENT_METHODS,
} from './pos-logic.js';

const parseJson = (value, fallback) => {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};

/**
 * Charge l'espace, vérifie l'accès de l'utilisateur et le module « pos » du domaine.
 * `lock` verrouille la ligne du tenant : les ventes d'un même espace sont sérialisées
 * (numérotation sans trou, contrôle de stock fiable).
 */
async function loadContext(connection, user, tenantId, action, lock = false) {
  if (typeof tenantId !== 'string' || !tenantId) throw new HttpError(400, 'Espace requis.');
  const [tenants] = await connection.execute(
    `SELECT t.id, t.name, t.owner_id, t.status, t.settings, c.config AS category_config
       FROM tenants t LEFT JOIN business_categories c ON c.id = t.category_id
      WHERE t.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [tenantId],
  );
  if (!tenants.length) throw new HttpError(404, 'Espace introuvable.');
  const tenant = tenants[0];

  let allowed = user.is_super_admin || tenant.owner_id === user.id;
  if (!allowed) {
    const [members] = await connection.execute(
      `SELECT r.permissions FROM tenant_users tu JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = ? AND tu.user_id = ? AND tu.status = 'active' LIMIT 1`,
      [tenantId, user.id],
    );
    const permissions = members.length ? parseJson(members[0].permissions, []) : [];
    // Même mapping que l'interface : le module « pos » est gouverné par les droits « orders ».
    allowed = members.length > 0
      && (permissionAllows(permissions, 'pos', action) || permissionAllows(permissions, 'orders', action));
  }
  if (!allowed) throw new HttpError(403, 'Accès refusé à la caisse.');
  if (tenant.status !== 'active' && !user.is_super_admin) throw new HttpError(403, 'Cet espace n’est pas actif.');

  const [overrides] = await connection.execute(
    'SELECT module_key, enabled FROM tenant_modules WHERE tenant_id = ?', [tenantId],
  );
  const modules = enabledModules(parseJson(tenant.category_config, {}), overrides.map((o) => ({ ...o, enabled: Boolean(o.enabled) })));
  if (!modules.has('pos')) throw new HttpError(403, 'Le module Caisse n’est pas activé pour cet espace.');
  const settings = parseJson(tenant.settings, {}) ?? {};
  return { tenant, profile: resolveProfile(modules), receipt: sanitizeReceiptConfig(settings.receipt) };
}

function shapeSale(row) {
  return {
    id: row.id, receipt_no: row.receipt_no, created_at: row.created_at,
    cashier_name: row.cashier_name, customer_name: row.customer_name, payment_method: row.payment_method,
    tax_rate: Number(row.tax_rate), tax_amount: Number(row.tax_amount), total: Number(row.total),
    amount_tendered: Number(row.amount_tendered), change_due: Number(row.change_due),
    lines: parseJson(row.line_items, []),
  };
}

async function checkout(user, body) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const tenantId = String(body.tenant_id ?? '');
    const { profile, receipt } = await loadContext(connection, user, tenantId, 'create', true);

    const clientRef = typeof body.client_ref === 'string' ? body.client_ref.slice(0, 64) : null;
    if (clientRef) {
      const [existing] = await connection.execute(
        'SELECT * FROM pos_sales WHERE tenant_id = ? AND client_ref = ? LIMIT 1', [tenantId, clientRef],
      );
      if (existing.length) { await connection.commit(); return shapeSale(existing[0]); }
    }

    const items = Array.isArray(body.items) ? body.items : [];
    const ids = [...new Set(items.map((item) => String(item?.id ?? '')).filter(Boolean))].slice(0, 100);
    const catalogRows = new Map();
    if (profile.catalog !== 'custom' && ids.length) {
      const table = profile.catalog === 'products' ? 'products' : 'services';
      const columns = profile.catalog === 'products' ? 'id, name, price, stock' : 'id, name, price';
      const [rows] = await connection.execute(
        `SELECT ${columns} FROM ${table} WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')}) FOR UPDATE`,
        [tenantId, ...ids],
      );
      for (const row of rows) catalogRows.set(row.id, row);
    }

    let lines;
    try { lines = buildLines(items, profile, catalogRows); }
    catch (error) { throw new HttpError(error.status ?? 400, error.message); }

    const wanted = quantitiesByRef(lines);
    if (profile.trackStock) {
      for (const [id, qty] of wanted) {
        const row = catalogRows.get(id);
        if (Number(row.stock) < qty) throw new HttpError(409, `Stock insuffisant pour « ${row.name} » (${row.stock} disponible(s)).`);
      }
    }

    const { total, tax } = computeTotals(lines, receipt.taxRate);
    const method = String(body.payment_method ?? '');
    let payment;
    try { payment = settlePayment(method, total, body.amount_tendered); }
    catch (error) { throw new HttpError(error.status ?? 400, error.message); }

    let customerId = null;
    let customerName = String(body.payer_name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (body.customer_id) {
      if (!profile.customers) throw new HttpError(400, 'Ce domaine n’utilise pas de fichier clients.');
      const [customers] = await connection.execute(
        'SELECT id, name FROM customers WHERE id = ? AND tenant_id = ? LIMIT 1', [String(body.customer_id), tenantId],
      );
      if (!customers.length) throw new HttpError(400, 'Client introuvable dans cet espace.');
      customerId = customers[0].id;
      customerName = customers[0].name;
    }

    const [seqRows] = await connection.execute(
      'SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM pos_sales WHERE tenant_id = ?', [tenantId],
    );
    const seq = Number(seqRows[0].next);
    const receiptNo = formatReceiptNo(seq);
    const totalAmount = fromCents(total);

    let orderId = null;
    if (profile.orders) {
      orderId = randomUUID();
      await connection.execute(
        `INSERT INTO orders (id, tenant_id, customer_id, reference, status, total) VALUES (?,?,?,?, 'delivered', ?)`,
        [orderId, tenantId, customerId, receiptNo, totalAmount],
      );
      for (const line of lines.filter((l) => l.ref_type === 'product')) {
        await connection.execute(
          'INSERT INTO order_items (id, tenant_id, order_id, product_id, quantity, unit_price) VALUES (?,?,?,?,?,?)',
          [randomUUID(), tenantId, orderId, line.ref_id, line.qty, fromCents(line.unit)],
        );
      }
    }

    let invoiceId = null;
    if (profile.invoices) {
      invoiceId = randomUUID();
      await connection.execute(
        `INSERT INTO invoices (id, tenant_id, customer_id, number, amount, status) VALUES (?,?,?,?,?, 'paid')`,
        [invoiceId, tenantId, customerId, `POS-${receiptNo}`, totalAmount],
      );
    }
    if (profile.payments) {
      await connection.execute(
        'INSERT INTO payments (id, tenant_id, invoice_id, amount, method) VALUES (?,?,?,?,?)',
        [randomUUID(), tenantId, invoiceId, totalAmount, method],
      );
    }

    if (profile.trackStock) {
      for (const [id, qty] of wanted) {
        await connection.execute('UPDATE products SET stock = stock - ? WHERE id = ? AND tenant_id = ?', [qty, id, tenantId]);
      }
    }

    const saleId = randomUUID();
    const snapshot = lines.map((l) => ({ label: l.label, qty: l.qty, unit_price: fromCents(l.unit), total: fromCents(l.total), ref_type: l.ref_type }));
    await connection.execute(
      `INSERT INTO pos_sales (id, tenant_id, seq, receipt_no, client_ref, invoice_id, order_id, customer_id, customer_name,
         cashier_id, cashier_name, payment_method, tax_rate, tax_amount, total, amount_tendered, change_due, line_items)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [saleId, tenantId, seq, receiptNo, clientRef, invoiceId, orderId, customerId, customerName,
        user.id, String(user.full_name ?? '').slice(0, 180), method, receipt.taxRate, fromCents(tax),
        totalAmount, fromCents(payment.tendered), fromCents(payment.change), JSON.stringify(snapshot)],
    );
    const [saved] = await connection.execute('SELECT * FROM pos_sales WHERE id = ?', [saleId]);
    await connection.commit();
    return shapeSale(saved[0]);
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export function createPosRouter(requireAuth) {
  const router = express.Router();
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false });

  router.get('/catalog', limiter, requireAuth, async (req, res, next) => {
    const connection = await pool.getConnection().catch(next);
    if (!connection) return;
    try {
      const tenantId = String(req.query.tenant_id ?? '');
      const { tenant, profile, receipt } = await loadContext(connection, req.user, tenantId, 'view');
      let items = [];
      if (profile.catalog === 'products') {
        [items] = await connection.execute(
          'SELECT id, name, sku, category, price, stock FROM products WHERE tenant_id = ? ORDER BY name LIMIT 500', [tenantId],
        );
      } else if (profile.catalog === 'services') {
        [items] = await connection.execute(
          'SELECT id, name, price FROM services WHERE tenant_id = ? ORDER BY name LIMIT 500', [tenantId],
        );
      }
      let customers = [];
      if (profile.customers) {
        [customers] = await connection.execute(
          'SELECT id, name FROM customers WHERE tenant_id = ? ORDER BY name LIMIT 300', [tenantId],
        );
      }
      res.json({
        data: {
          tenant: { id: tenant.id, name: tenant.name }, profile, receipt, customers,
          payment_methods: PAYMENT_METHODS,
          items: items.map((row) => ({ ...row, price: Number(row.price), ...(row.stock === undefined ? {} : { stock: Number(row.stock) }) })),
        },
      });
    } catch (error) { next(error); } finally { connection.release(); }
  });

  router.post('/checkout', limiter, requireAuth, async (req, res, next) => {
    try { res.status(201).json({ data: await checkout(req.user, req.body ?? {}) }); }
    catch (error) { next(error); }
  });

  return router;
}
