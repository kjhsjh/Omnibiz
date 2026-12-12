// Logique pure de la caisse (aucun accès base de données) : testable isolément.

export const PAYMENT_METHODS = Object.freeze(['cash', 'card', 'transfer']);
export const MAX_LINES = 100;
export const MAX_QTY = 999;
const MAX_CENTS = 999_999_999; // 9 999 999,99

export function permissionAllows(permissions, module, action) {
  const list = Array.isArray(permissions) ? permissions : [];
  return list.some((p) => ['*', `${module}.${action}`, `${module}.*`, `*.${action}`].includes(p));
}

/** Modules actifs d'un espace : modules du secteur, moins ceux désactivés explicitement. */
export function enabledModules(categoryConfig, overrides) {
  const modules = Array.isArray(categoryConfig?.modules) ? categoryConfig.modules : [];
  const disabled = new Set((overrides ?? []).filter((o) => !o.enabled).map((o) => o.module_key));
  return new Set(modules.filter((key) => !disabled.has(key)));
}

/** Adapte la caisse au domaine selon les modules actifs (pas de liste de secteurs codée en dur). */
export function resolveProfile(modules) {
  const has = (key) => modules.has(key);
  const catalog = has('products') ? 'products' : has('services') ? 'services' : 'custom';
  const restaurant = catalog === 'products' && (has('kitchen') || has('tables'));
  return {
    catalog,
    trackStock: catalog === 'products' && has('inventory'),
    customers: has('customers'),
    invoices: has('invoices'),
    payments: has('payments'),
    orders: catalog === 'products' && has('orders'),
    labels: {
      title: restaurant ? 'Addition' : catalog === 'custom' ? 'Reçu de paiement' : catalog === 'services' ? 'Reçu' : 'Ticket de caisse',
      item: catalog === 'services' ? 'Prestation' : catalog === 'custom' ? 'Désignation' : 'Article',
      menu: restaurant ? 'Carte' : catalog === 'services' ? 'Prestations' : 'Articles',
    },
  };
}

export function toCents(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) : NaN;
}
export const fromCents = (cents) => Math.round(cents) / 100;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

/**
 * Valide le panier. Les prix des produits/services viennent TOUJOURS de la base
 * (`catalogRows`), jamais du client. Seules les lignes libres (domaines sans catalogue)
 * acceptent un prix saisi.
 */
export function buildLines(rawItems, profile, catalogRows) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw fail('Le panier est vide.');
  if (rawItems.length > MAX_LINES) throw fail(`Maximum ${MAX_LINES} lignes par vente.`);
  const lines = rawItems.map((item, index) => {
    const n = index + 1;
    const qty = Number(item?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw fail(`Ligne ${n} : quantité invalide (1 à ${MAX_QTY}).`);
    if (profile.catalog === 'custom') {
      const label = String(item?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
      const unit = toCents(item?.unit_price);
      if (!label) throw fail(`Ligne ${n} : désignation requise.`);
      if (!Number.isFinite(unit) || unit < 1 || unit > MAX_CENTS) throw fail(`Ligne ${n} : montant invalide.`);
      return { ref_type: 'custom', ref_id: null, label, qty, unit, total: unit * qty };
    }
    const row = catalogRows.get(String(item?.id ?? ''));
    if (!row) throw fail(`Ligne ${n} : article introuvable.`);
    const unit = toCents(row.price);
    return {
      ref_type: profile.catalog === 'products' ? 'product' : 'service',
      ref_id: row.id, label: String(row.name).slice(0, 120), qty, unit, total: unit * qty,
    };
  });
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  if (total <= 0) throw fail('Le total de la vente doit être positif.');
  if (total > MAX_CENTS) throw fail('Total de vente trop élevé.');
  return lines;
}

/** Quantités demandées par produit (pour contrôler et décrémenter le stock). */
export function quantitiesByRef(lines) {
  const map = new Map();
  for (const line of lines) if (line.ref_id) map.set(line.ref_id, (map.get(line.ref_id) ?? 0) + line.qty);
  return map;
}

/** Prix TTC : la TVA est extraite du total, elle ne s'ajoute pas. */
export function computeTotals(lines, taxRate) {
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const rate = Number(taxRate) || 0;
  const tax = rate > 0 ? Math.round(total - total / (1 + rate / 100)) : 0;
  return { total, tax };
}

export function settlePayment(method, totalCents, tenderedRaw) {
  if (!PAYMENT_METHODS.includes(method)) throw fail('Mode de paiement invalide.');
  if (method !== 'cash') return { tendered: totalCents, change: 0 };
  const tendered = tenderedRaw === undefined || tenderedRaw === null || tenderedRaw === '' ? totalCents : toCents(tenderedRaw);
  if (!Number.isFinite(tendered) || tendered < totalCents) throw fail('Le montant remis est inférieur au total.');
  if (tendered > MAX_CENTS) throw fail('Montant remis invalide.');
  return { tendered, change: tendered - totalCents };
}

export const formatReceiptNo = (seq) => String(seq).padStart(6, '0');
