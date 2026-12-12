import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Minus, Plus, Printer, Trash2, CheckCircle2 } from 'lucide-react';
import { apiClient, apiRequest } from '@/lib/api-client';
import { Badge, Button, Card, Field, PageHeader, SearchInput, inputClass } from '@/components/ui';
import {
  PAYMENT_LABELS, buildReceiptHtml, formatAmount, normalizeReceipt, printHtml, type Ticket,
} from '@/lib/receipt';

interface Profile {
  catalog: 'products' | 'services' | 'custom';
  trackStock: boolean;
  customers: boolean;
  labels: { title: string; item: string; menu: string };
}
interface Item { id: string; name: string; price: number; stock?: number; sku?: string; category?: string }
interface Catalog {
  tenant: { id: string; name: string };
  profile: Profile;
  receipt: unknown;
  customers: { id: string; name: string }[];
  payment_methods: string[];
  items: Item[];
}
interface CartLine { key: string; id?: string; label: string; price: number; qty: number; max?: number }
type SaleRow = Ticket & { id: string };

const cents = (n: number) => Math.round(n * 100);

export default function PosView({ tenantId }: { tenantId: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [recent, setRecent] = useState<SaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [payer, setPayer] = useState('');
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Ticket | null>(null);
  const [autoPrint, setAutoPrint] = useState(() => localStorage.getItem('pos.autoprint') !== 'off');
  const [free, setFree] = useState({ label: '', price: '', qty: '1' });
  const clientRef = useRef(crypto.randomUUID());

  const load = useCallback(async () => {
    const [cat, sales] = await Promise.all([
      apiRequest(`/pos/catalog?tenant_id=${encodeURIComponent(tenantId)}`),
      apiClient.from('pos_sales').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(15),
    ]);
    if (cat.error) setError(cat.error.message);
    else setCatalog(cat.body.data as Catalog);
    setRecent(((sales.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => ({
      ...(row as unknown as SaleRow),
      lines: (row.line_items as SaleRow['lines']) ?? [],
      total: Number(row.total), tax_amount: Number(row.tax_amount), tax_rate: Number(row.tax_rate),
      amount_tendered: Number(row.amount_tendered), change_due: Number(row.change_due),
    })));
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { setLoading(true); setCart([]); load(); }, [load]);

  const config = useMemo(() => normalizeReceipt(catalog?.receipt), [catalog]);
  const money = (n: number) => formatAmount(n, config);
  const totalCents = cart.reduce((sum, line) => sum + cents(line.price) * line.qty, 0);
  const total = totalCents / 100;
  const tenderedNumber = tendered === '' ? total : Number(tendered);
  const change = method === 'cash' ? Math.max(0, tenderedNumber - total) : 0;
  const cashShort = method === 'cash' && (!Number.isFinite(tenderedNumber) || cents(tenderedNumber) < totalCents);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.items ?? []).filter((i) => !q || `${i.name} ${i.sku ?? ''} ${i.category ?? ''}`.toLowerCase().includes(q));
  }, [catalog, search]);

  const add = (item: Item) => setCart((lines) => {
    const max = catalog?.profile.trackStock ? item.stock : undefined;
    const existing = lines.find((l) => l.id === item.id);
    if (existing) {
      return lines.map((l) => (l.id === item.id ? { ...l, qty: Math.min(l.qty + 1, max ?? 999) } : l));
    }
    if (max !== undefined && max < 1) return lines;
    return [...lines, { key: item.id, id: item.id, label: item.name, price: item.price, qty: 1, max }];
  });
  const setQty = (key: string, qty: number) => setCart((lines) => lines
    .map((l) => (l.key === key ? { ...l, qty: Math.min(Math.max(qty, 0), l.max ?? 999) } : l))
    .filter((l) => l.qty > 0));

  const addFree = () => {
    const price = Number(free.price);
    const qty = Math.floor(Number(free.qty));
    if (!free.label.trim() || !(price > 0) || !(qty >= 1)) { setError('Désignation, montant et quantité valides requis.'); return; }
    setError('');
    setCart((lines) => [...lines, { key: crypto.randomUUID(), label: free.label.trim(), price, qty }]);
    setFree({ label: '', price: '', qty: '1' });
  };

  const printTicket = (ticket: Ticket) => {
    if (!catalog) return;
    printHtml(buildReceiptHtml({ shop: catalog.tenant.name, title: catalog.profile.labels.title, itemLabel: catalog.profile.labels.item, ticket, config }));
  };

  const pay = async () => {
    if (!catalog || busy || cart.length === 0 || cashShort) return;
    setBusy(true);
    setError('');
    const { body, error: err } = await apiRequest('/pos/checkout', {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        client_ref: clientRef.current,
        payment_method: method,
        amount_tendered: method === 'cash' && tendered !== '' ? Number(tendered) : undefined,
        customer_id: customerId || undefined,
        payer_name: !customerId && payer.trim() ? payer.trim() : undefined,
        items: cart.map((l) => (l.id ? { id: l.id, qty: l.qty } : { label: l.label, unit_price: l.price, qty: l.qty })),
      }),
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    const sale = body.data as Ticket;
    clientRef.current = crypto.randomUUID();
    setLast(sale);
    setCart([]); setTendered(''); setCustomerId(''); setPayer('');
    if (autoPrint) printTicket(sale);
    load();
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-blue-600" /></div>;
  if (!catalog) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error || 'Caisse indisponible.'}</p>;

  const { profile } = catalog;
  return (
    <>
      <PageHeader title={profile.labels.title === 'Addition' ? 'Caisse restaurant' : 'Caisse'} subtitle={catalog.tenant.name} />
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {last && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
            <p className="text-sm font-medium">
              Vente n° {last.receipt_no} encaissée : {money(last.total)}
              {last.change_due ? ` · à rendre ${money(last.change_due)}` : ''}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => printTicket(last)}><Printer className="h-4 w-4" /> Réimprimer</Button>
            <Button variant="ghost" size="sm" onClick={() => setLast(null)}>Fermer</Button>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {profile.catalog === 'custom' ? (
            <Card className="space-y-3 p-4">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Nouvel encaissement</p>
              <Field label="Désignation"><input className={inputClass} value={free.label} maxLength={120} onChange={(e) => setFree({ ...free, label: e.target.value })} placeholder="Ex. Frais de scolarité, inscription…" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Montant"><input className={inputClass} type="number" min="0" step="0.01" inputMode="decimal" value={free.price} onChange={(e) => setFree({ ...free, price: e.target.value })} /></Field>
                <Field label="Quantité"><input className={inputClass} type="number" min="1" max="999" value={free.qty} onChange={(e) => setFree({ ...free, qty: e.target.value })} /></Field>
              </div>
              <Button onClick={addFree}><Plus className="h-4 w-4" /> Ajouter au ticket</Button>
            </Card>
          ) : (
            <>
              <div className="max-w-sm"><SearchInput value={search} onChange={setSearch} placeholder={`Rechercher (${profile.labels.menu.toLowerCase()})…`} /></div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {items.map((item) => {
                  const out = profile.trackStock && (item.stock ?? 0) < 1;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={out}
                      onClick={() => add(item)}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-blue-400 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <p className="line-clamp-2 text-sm font-medium text-slate-900 dark:text-white">{item.name}</p>
                      <p className="mt-1 text-sm font-semibold tabular-nums text-blue-600 dark:text-blue-400">{money(item.price)}</p>
                      {profile.trackStock && <p className={`mt-1 text-xs ${out ? 'text-red-600' : 'text-slate-400'}`}>{out ? 'Rupture' : `Stock : ${item.stock}`}</p>}
                    </button>
                  );
                })}
                {items.length === 0 && (
                  <p className="col-span-full py-10 text-center text-sm text-slate-400">
                    {catalog.items.length === 0 ? `Aucun élément au catalogue : ajoutez-en dans « ${profile.catalog === 'services' ? 'Services' : 'Produits'} ».` : 'Aucun résultat.'}
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <Card className="h-fit space-y-4 p-4">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Ticket en cours</p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {cart.map((line) => (
              <div key={line.key} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-900 dark:text-white">{line.label}</p>
                  <p className="text-xs text-slate-400">{money(line.price)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="Moins" onClick={() => setQty(line.key, line.qty - 1)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-sm tabular-nums">{line.qty}</span>
                  <button type="button" aria-label="Plus" onClick={() => setQty(line.key, line.qty + 1)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><Plus className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Retirer" onClick={() => setQty(line.key, 0)} className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
            {cart.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Ticket vide</p>}
          </div>

          <p className="flex items-baseline justify-between text-lg font-bold text-slate-900 dark:text-white">
            <span>Total</span><span className="tabular-nums">{money(total)}</span>
          </p>

          {profile.customers ? (
            <Field label="Client (facultatif)">
              <select className={inputClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">— Passage —</option>
                {catalog.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Nom du payeur (facultatif)">
              <input className={inputClass} value={payer} maxLength={120} onChange={(e) => setPayer(e.target.value)} />
            </Field>
          )}

          <Field label="Paiement">
            <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
              {catalog.payment_methods.map((m) => <option key={m} value={m}>{PAYMENT_LABELS[m] ?? m}</option>)}
            </select>
          </Field>
          {method === 'cash' && (
            <Field label="Montant remis">
              <input className={inputClass} type="number" min="0" step="0.01" inputMode="decimal" value={tendered} placeholder={total ? total.toFixed(2) : ''} onChange={(e) => setTendered(e.target.value)} />
              {cart.length > 0 && (cashShort
                ? <span className="mt-1 block text-xs text-red-600">Montant insuffisant</span>
                : <span className="mt-1 block text-xs text-slate-500">À rendre : {money(change)}</span>)}
            </Field>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-500">
            <input type="checkbox" checked={autoPrint} onChange={(e) => { setAutoPrint(e.target.checked); localStorage.setItem('pos.autoprint', e.target.checked ? 'on' : 'off'); }} />
            Imprimer le ticket après l’encaissement
          </label>
          <Button onClick={pay} disabled={busy || cart.length === 0 || cashShort} className="w-full justify-center">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Encaisser {cart.length > 0 && money(total)}
          </Button>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Dernières ventes</h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {recent.map((sale) => (
            <div key={sale.id} className="flex items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">N° {sale.receipt_no}</p>
                <p className="text-xs text-slate-400">{sale.created_at ? new Date(sale.created_at).toLocaleString('fr-FR') : ''}{sale.cashier_name ? ` · ${sale.cashier_name}` : ''}</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge>{PAYMENT_LABELS[sale.payment_method ?? ''] ?? sale.payment_method}</Badge>
                <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{money(sale.total)}</span>
                <button type="button" aria-label={`Réimprimer le ticket ${sale.receipt_no}`} title="Réimprimer" onClick={() => printTicket(sale)} className="rounded p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950"><Printer className="h-4 w-4" /></button>
              </div>
            </div>
          ))}
          {recent.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-400">Aucune vente pour l’instant.</p>}
        </div>
      </Card>
    </>
  );
}
