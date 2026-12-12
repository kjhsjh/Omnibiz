/** Ticket de caisse : configuration (modifiable par le propriétaire), rendu HTML et impression. */

export interface ReceiptConfig {
  paper: '58' | '80';
  font: 'sans' | 'mono';
  fontSize: number;
  title: string;
  header: string;
  footer: string;
  currency: string;
  decimals: number;
  taxRate: number;
  taxLabel: string;
  showDate: boolean;
  showReceiptNo: boolean;
  showCashier: boolean;
  showCustomer: boolean;
  showPayment: boolean;
  showChange: boolean;
}

// Doit rester aligné sur server/receipt-config.js (vérifié par server/tests/pos.test.js).
export const DEFAULT_RECEIPT: ReceiptConfig = {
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
};

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return value === '' || value === null || typeof value === 'boolean' || !Number.isFinite(n)
    ? fallback : Math.min(max, Math.max(min, n));
};
const str = (value: unknown, max: number, fallback: string) => (typeof value === 'string' ? value.trim().slice(0, max) : fallback);
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

export function normalizeReceipt(raw: unknown): ReceiptConfig {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_RECEIPT;
  const currency = typeof r.currency === 'string' ? r.currency.trim().toUpperCase() : '';
  return {
    paper: r.paper === '58' ? '58' : '80',
    font: r.font === 'mono' ? 'mono' : 'sans',
    fontSize: Math.round(clamp(r.fontSize, 9, 16, d.fontSize)),
    title: str(r.title, 60, d.title),
    header: str(r.header, 300, d.header),
    footer: str(r.footer, 300, d.footer),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : d.currency,
    decimals: Math.round(clamp(r.decimals, 0, 3, d.decimals)),
    taxRate: Math.round(clamp(r.taxRate, 0, 100, d.taxRate) * 100) / 100,
    taxLabel: str(r.taxLabel, 20, d.taxLabel) || d.taxLabel,
    showDate: flag(r.showDate, d.showDate),
    showReceiptNo: flag(r.showReceiptNo, d.showReceiptNo),
    showCashier: flag(r.showCashier, d.showCashier),
    showCustomer: flag(r.showCustomer, d.showCustomer),
    showPayment: flag(r.showPayment, d.showPayment),
    showChange: flag(r.showChange, d.showChange),
  };
}

export interface TicketLine { label: string; qty: number; unit_price: number; total: number }
export interface Ticket {
  receipt_no: string;
  created_at: string | null;
  cashier_name?: string;
  customer_name?: string;
  payment_method?: string;
  total: number;
  tax_rate?: number;
  tax_amount?: number;
  amount_tendered?: number;
  change_due?: number;
  lines: TicketLine[];
  /** Ticket issu d'une facture : statut et règlements. */
  status?: string;
  payments?: { label: string; amount: number }[];
}

export const PAYMENT_LABELS: Record<string, string> = { cash: 'Espèces', card: 'Carte', transfer: 'Virement' };

export const SAMPLE_TICKET: Ticket = {
  receipt_no: '000042',
  created_at: new Date().toISOString(),
  cashier_name: 'Marie',
  customer_name: 'Client exemple',
  payment_method: 'cash',
  total: 24.5,
  tax_rate: 20,
  tax_amount: 4.08,
  amount_tendered: 30,
  change_due: 5.5,
  lines: [
    { label: 'Article exemple', qty: 2, unit_price: 7.25, total: 14.5 },
    { label: 'Autre article', qty: 1, unit_price: 10, total: 10 },
  ],
};

export function formatAmount(value: number, config: Pick<ReceiptConfig, 'currency' | 'decimals'>): string {
  const options = { minimumFractionDigits: config.decimals, maximumFractionDigits: config.decimals };
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: config.currency, ...options }).format(value);
  } catch {
    return `${new Intl.NumberFormat('fr-FR', options).format(value)} ${config.currency}`;
  }
}

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c
));
const multiline = (value: string) => esc(value).replace(/\n/g, '<br>');

export function buildReceiptHtml(opts: {
  shop: string;
  title: string;
  itemLabel?: string;
  ticket: Ticket;
  config: ReceiptConfig;
}): string {
  const { shop, ticket: t, config: c } = opts;
  const money = (n: number) => esc(formatAmount(Number(n) || 0, c));
  const width = c.paper === '58' ? 50 : 72;
  const family = c.font === 'mono' ? '"Courier New",monospace' : 'Arial,Helvetica,sans-serif';
  const row = (left: string, right: string, cls = '') => `<p class="row ${cls}"><span>${left}</span><span>${right}</span></p>`;
  const date = t.created_at ? new Date(t.created_at).toLocaleString('fr-FR') : '';
  const method = t.payment_method ? (PAYMENT_LABELS[t.payment_method] ?? t.payment_method) : '';

  const meta = [
    c.showReceiptNo && t.receipt_no ? row('N°', esc(t.receipt_no)) : '',
    c.showDate && date ? row('Date', esc(date)) : '',
    c.showCashier && t.cashier_name ? row('Caissier', esc(t.cashier_name)) : '',
    c.showCustomer && t.customer_name ? row('Client', esc(t.customer_name)) : '',
    t.status ? row('Statut', esc(t.status)) : '',
  ].join('');

  const lines = t.lines.map((l) => `<div class="item"><p>${esc(l.label)}</p>${
    row(`${esc(l.qty)} × ${money(l.unit_price)}`, money(l.total))}</div>`).join('');

  const payments = (t.payments ?? []).map((p) => row(esc(p.label), money(p.amount))).join('');
  const paid = c.showPayment && method
    ? row('Paiement', esc(method))
      + (t.amount_tendered && t.payment_method === 'cash' ? row('Remis', money(t.amount_tendered)) : '')
      + (c.showChange && t.change_due ? row('Rendu', money(t.change_due)) : '')
    : '';
  const tax = (t.tax_rate ?? 0) > 0
    ? row(`dont ${esc(c.taxLabel)} ${esc(t.tax_rate)} %`, money(t.tax_amount ?? 0), 'small') : '';

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(opts.title)} ${esc(t.receipt_no)}</title><style>
@page{size:${c.paper}mm auto;margin:3mm}*{box-sizing:border-box}
body{width:${width}mm;margin:0 auto;color:#111;font:${c.fontSize}px/1.35 ${family}}
h1{font-size:${c.fontSize + 5}px;margin:0 0 2px;text-align:center}
.center{text-align:center}.muted{color:#444;font-size:${Math.max(9, c.fontSize - 1)}px}
p{margin:2px 0}.row{display:flex;justify-content:space-between;gap:8px}.small{font-size:${Math.max(9, c.fontSize - 2)}px}
.rule{border:0;border-top:1px dashed #555;margin:8px 0}.item p:first-child{font-weight:600}
.total{font-weight:700;font-size:${c.fontSize + 3}px;margin-top:6px}
footer{text-align:center;margin-top:12px;font-size:${Math.max(9, c.fontSize - 1)}px;color:#333}
@media screen{body{padding:10px}}
</style></head><body>
<h1>${esc(shop)}</h1>
${c.header ? `<p class="center muted">${multiline(c.header)}</p>` : ''}
<p class="center"><strong>${esc(c.title || opts.title)}</strong></p>
<hr class="rule">${meta}<hr class="rule">
${lines}<hr class="rule">
${tax}${row('TOTAL', money(t.total), 'total')}
${payments ? `<hr class="rule">${payments}` : ''}${paid ? `<hr class="rule">${paid}` : ''}
${c.footer ? `<footer>${multiline(c.footer)}</footer>` : ''}
</body></html>`;
}

/** Imprime via un iframe masqué : pas de popup, donc pas de blocage après un appel réseau. */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) { frame.remove(); return; }
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => window.setTimeout(() => frame.remove(), 500);
  win.onafterprint = cleanup;
  window.setTimeout(() => { win.focus(); win.print(); window.setTimeout(cleanup, 60_000); }, 250);
}
