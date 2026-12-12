import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildLines, computeTotals, enabledModules, quantitiesByRef, resolveProfile, settlePayment, toCents,
} from '../pos-logic.js';
import { RECEIPT_DEFAULTS, RECEIPT_KEYS, sanitizeReceiptConfig, sanitizeTenantSettings } from '../receipt-config.js';

const seed = await readFile(new URL('../migrations/002_seed_catalog.sql', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/003_pos.sql', import.meta.url), 'utf8');

// Modules de chaque domaine, lus dans la migration de seed (+ pos ajouté par la migration 003).
function categoryModules() {
  const result = {};
  for (const match of seed.matchAll(/\(UUID\(\),'(\w+)','[^']*','[^']*','\w+',JSON_OBJECT\('modules',JSON_ARRAY\(([^)]*)\)\)\)/g)) {
    result[match[1]] = new Set([...match[2].matchAll(/'(\w+)'/g)].map((m) => m[1]));
  }
  return result;
}

test('la migration 003 ajoute pos à chaque domaine, de façon idempotente', () => {
  assert.match(migration, /JSON_ARRAY_INSERT\(config, '\$\.modules\[1\]', 'pos'\)/);
  assert.match(migration, /JSON_CONTAINS\(JSON_EXTRACT\(config, '\$\.modules'\), JSON_QUOTE\('pos'\)\) = 0/);
  assert.ok(Object.keys(categoryModules()).length >= 7);
});

test('la caisse s’adapte à chaque domaine selon ses modules', () => {
  const expected = {
    retail: { catalog: 'products', trackStock: true, orders: true },
    restaurant: { catalog: 'products', trackStock: false, orders: true },
    education: { catalog: 'custom', trackStock: false, orders: false },
    exam_prep: { catalog: 'custom', invoices: false, payments: true },
    beauty_fitness: { catalog: 'services', customers: true },
    nursery: { catalog: 'custom', customers: false },
    services: { catalog: 'services', invoices: true },
  };
  const categories = categoryModules();
  for (const [key, want] of Object.entries(expected)) {
    const profile = resolveProfile(new Set([...categories[key], 'pos']));
    for (const [field, value] of Object.entries(want)) assert.equal(profile[field], value, `${key}.${field}`);
  }
  assert.equal(resolveProfile(new Set([...categories.restaurant, 'pos'])).labels.title, 'Addition');
});

test('un module désactivé par le propriétaire disparaît du profil', () => {
  const modules = enabledModules({ modules: ['pos', 'products', 'inventory'] }, [{ module_key: 'inventory', enabled: false }]);
  assert.equal(modules.has('inventory'), false);
  assert.equal(resolveProfile(modules).trackStock, false);
});

test('les montants sont calculés en centimes, TVA incluse extraite du total', () => {
  assert.equal(toCents(0.1 + 0.2), 30);
  const profile = resolveProfile(new Set(['products']));
  const rows = new Map([['a', { id: 'a', name: 'A', price: 0.1 }], ['b', { id: 'b', name: 'B', price: 19.99 }]]);
  const lines = buildLines([{ id: 'a', qty: 3 }, { id: 'b', qty: 1 }], profile, rows);
  const { total, tax } = computeTotals(lines, 20);
  assert.equal(total, 2029);
  assert.equal(tax, 338);
  assert.equal(computeTotals(lines, 0).tax, 0);
  assert.deepEqual([...quantitiesByRef(lines)], [['a', 3], ['b', 1]]);
});

test('le panier est validé : pas de prix client, quantités et lignes libres contrôlées', () => {
  const products = resolveProfile(new Set(['products']));
  const rows = new Map([['a', { id: 'a', name: 'A', price: 5 }]]);
  assert.equal(buildLines([{ id: 'a', qty: 1, unit_price: 0.01 }], products, rows)[0].unit, 500);
  for (const qty of [0, -1, 1.5, 1000, 'x']) assert.throws(() => buildLines([{ id: 'a', qty }], products, rows), /quantité/);
  assert.throws(() => buildLines([{ id: 'zzz', qty: 1 }], products, rows), /introuvable/);
  assert.throws(() => buildLines([], products, rows), /vide/);
  const custom = resolveProfile(new Set(['invoices']));
  assert.equal(buildLines([{ label: '  Frais  ', qty: 2, unit_price: 10 }], custom, new Map())[0].total, 2000);
  assert.throws(() => buildLines([{ label: '', qty: 1, unit_price: 10 }], custom, new Map()), /désignation/);
  assert.throws(() => buildLines([{ label: 'x', qty: 1, unit_price: -5 }], custom, new Map()), /montant/);
  assert.throws(() => buildLines([{ label: 'x', qty: 1, unit_price: 0 }], custom, new Map()), /montant/);
});

test('le règlement gère espèces, rendu de monnaie et autres modes', () => {
  assert.deepEqual(settlePayment('cash', 2000, 50), { tendered: 5000, change: 3000 });
  assert.deepEqual(settlePayment('cash', 2000, undefined), { tendered: 2000, change: 0 });
  assert.deepEqual(settlePayment('card', 2000, 1), { tendered: 2000, change: 0 });
  assert.throws(() => settlePayment('cash', 2000, 10), /inférieur/);
  assert.throws(() => settlePayment('crypto', 2000), /invalide/);
});

test('la configuration du ticket est bornée et normalisée', () => {
  assert.deepEqual(sanitizeReceiptConfig(undefined), RECEIPT_DEFAULTS);
  const cfg = sanitizeReceiptConfig({
    paper: '99', font: 'comic', fontSize: 500, currency: 'tzs', decimals: 9, taxRate: -4, title: 'x'.repeat(500),
    header: Array.from({ length: 12 }, (_, i) => `ligne ${i}`).join('\n'), showCashier: 'oui', hack: '<script>',
  });
  assert.equal(cfg.paper, '80'); assert.equal(cfg.font, 'sans'); assert.equal(cfg.fontSize, 16);
  assert.equal(cfg.currency, 'TZS'); assert.equal(cfg.decimals, 3); assert.equal(cfg.taxRate, 0);
  assert.equal(cfg.title.length, 60); assert.equal(cfg.header.split('\n').length, 5);
  assert.equal(cfg.showCashier, true);
  assert.equal('hack' in cfg, false);
  assert.deepEqual(Object.keys(cfg).sort(), [...RECEIPT_KEYS].sort());
});

test('tenants.settings conserve les autres clés et refuse les formes invalides', () => {
  const out = sanitizeTenantSettings({ theme: 'x', receipt: { currency: 'usd' } });
  assert.equal(out.theme, 'x');
  assert.equal(out.receipt.currency, 'USD');
  assert.throws(() => sanitizeTenantSettings([1, 2]), /objet/);
  assert.throws(() => sanitizeTenantSettings('pas du json'), /objet/);
  assert.throws(() => sanitizeTenantSettings({ blob: 'x'.repeat(30_000) }), /volumineux/);
});

test('les valeurs par défaut du ticket restent synchronisées entre serveur et interface', async () => {
  const client = await readFile(new URL('../../src/lib/receipt.ts', import.meta.url), 'utf8');
  for (const key of RECEIPT_KEYS) assert.match(client, new RegExp(`\\b${key}\\b`), `clé ${key} absente de src/lib/receipt.ts`);
});
