// Configuration du ticket de caisse, modifiable par le propriétaire de l'espace.
// Stockée dans tenants.settings.receipt. Toute valeur est validée ici avant écriture
// et avant usage : le propriétaire contrôle ce texte, qui est ensuite imprimé.

export const RECEIPT_DEFAULTS = Object.freeze({
  paper: '80',
  font: 'sans',
  fontSize: 12,
  title: '',
  header: '',
  footer: 'Merci de votre visite',
  currency: 'EUR',
  decimals: 2,
  taxRate: 0,
  taxLabel: 'TVA',
  showDate: true,
  showReceiptNo: true,
  showCashier: true,
  showCustomer: true,
  showPayment: true,
  showChange: true,
});

export const RECEIPT_KEYS = Object.freeze(Object.keys(RECEIPT_DEFAULTS));

const MAX_SETTINGS_BYTES = 20_000;

function text(value, max, fallback) {
  if (typeof value !== 'string') return fallback;
  // Supprime les caractères de contrôle sauf le retour à la ligne.
  return value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
}

function bounded(value, min, max, fallback, integer = false) {
  const number = Number(value);
  if (value === '' || value === null || typeof value === 'boolean' || !Number.isFinite(number)) return fallback;
  const clamped = Math.min(max, Math.max(min, number));
  return integer ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

function flag(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeReceiptConfig(input) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const d = RECEIPT_DEFAULTS;
  const currency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : '';
  const header = text(raw.header, 300, d.header).split('\n').slice(0, 5).map((line) => line.slice(0, 80)).join('\n');
  return {
    paper: raw.paper === '58' ? '58' : '80',
    font: raw.font === 'mono' ? 'mono' : 'sans',
    fontSize: bounded(raw.fontSize, 9, 16, d.fontSize, true),
    title: text(raw.title, 60, d.title).replace(/\n/g, ' '),
    header,
    footer: text(raw.footer, 300, d.footer).split('\n').slice(0, 4).map((line) => line.slice(0, 80)).join('\n'),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : d.currency,
    decimals: bounded(raw.decimals, 0, 3, d.decimals, true),
    taxRate: bounded(raw.taxRate, 0, 100, d.taxRate),
    taxLabel: text(raw.taxLabel, 20, d.taxLabel).replace(/\n/g, ' ') || d.taxLabel,
    showDate: flag(raw.showDate, d.showDate),
    showReceiptNo: flag(raw.showReceiptNo, d.showReceiptNo),
    showCashier: flag(raw.showCashier, d.showCashier),
    showCustomer: flag(raw.showCustomer, d.showCustomer),
    showPayment: flag(raw.showPayment, d.showPayment),
    showChange: flag(raw.showChange, d.showChange),
  };
}

/** Nettoie tenants.settings : normalise `receipt`, conserve le reste, borne la taille. */
export function sanitizeTenantSettings(settings) {
  let value = settings;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('Les paramètres de l’espace doivent être un objet JSON.'), { status: 400 });
  }
  const next = { ...value };
  if (Object.hasOwn(next, 'receipt')) next.receipt = sanitizeReceiptConfig(next.receipt);
  if (Buffer.byteLength(JSON.stringify(next), 'utf8') > MAX_SETTINGS_BYTES) {
    throw Object.assign(new Error('Les paramètres de l’espace sont trop volumineux.'), { status: 400 });
  }
  return next;
}
