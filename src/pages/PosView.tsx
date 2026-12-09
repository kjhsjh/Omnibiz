import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button, Card, Modal, Field, inputClass } from '@/components/ui';
import { Loader2, Minus, Plus, Printer, Settings, ShoppingCart, Trash2, Check } from 'lucide-react';

type Row = Record<string, unknown>;

interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}

interface CartLine {
  product: Product;
  quantity: number;
}

interface ReceiptSettings {
  shop_name: string;
  address: string;
  phone: string;
  footer_message: string;
  thank_you: string;
  logo_url: string;
  currency: string;
  font_size: number;
  paper_width: number;
  show_logo: boolean;
  show_date: boolean;
  show_footer: boolean;
  show_thank_you: boolean;
}

const DEFAULT_SETTINGS: ReceiptSettings = {
  shop_name: '',
  address: '',
  phone: '',
  footer_message: '',
  thank_you: 'Merci de votre visite !',
  logo_url: '',
  currency: '€',
  font_size: 13,
  paper_width: 80,
  show_logo: true,
  show_date: true,
  show_footer: true,
  show_thank_you: true,
};

function normSettings(value: unknown): ReceiptSettings {
  const raw = (value ?? {}) as Partial<ReceiptSettings>;
  return {
    shop_name: String(raw.shop_name ?? ''),
    address: String(raw.address ?? ''),
    phone: String(raw.phone ?? ''),
    footer_message: String(raw.footer_message ?? ''),
    thank_you: String(raw.thank_you ?? DEFAULT_SETTINGS.thank_you),
    logo_url: String(raw.logo_url ?? ''),
    currency: String(raw.currency ?? '€'),
    font_size: Number(raw.font_size ?? 13),
    paper_width: Number(raw.paper_width ?? 80),
    show_logo: raw.show_logo ?? true,
    show_date: raw.show_date ?? true,
    show_footer: raw.show_footer ?? true,
    show_thank_you: raw.show_thank_you ?? true,
  };
}

export default function PosView({ tenantId, isOwner }: { tenantId: string; isOwner: boolean }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<ReceiptSettings>(DEFAULT_SETTINGS);
  const [settingsModal, setSettingsModal] = useState(false);
  const [lastSale, setLastSale] = useState<{ reference: string; lines: CartLine[]; total: number; date: string } | null>(null);

  const total = useMemo(() => cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0), [cart]);

  const load = useCallback(async () => {
    setLoading(true);
    const [prodRes, tnRes] = await Promise.all([
      supabase.from('products').select('id, name, price, stock').eq('tenant_id', tenantId).order('name').limit(500),
      supabase.from('tenants').select('settings').eq('id', tenantId).maybeSingle(),
    ]);
    if (prodRes.error) setError(prodRes.error.message);
    setProducts((prodRes.data as Product[]) ?? []);
    if (tnRes.data) {
      const raw = tnRes.data as { settings: { receipt?: unknown } | string | null };
      const parsed = typeof raw.settings === 'string' ? JSON.parse(raw.settings || '{}') : raw.settings ?? {};
      setSettings(normSettings((parsed as { receipt?: unknown }).receipt));
    }
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const addToCart = (product: Product) => {
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) {
        return current.map((line) =>
          line.product.id === product.id ? { ...line, quantity: Math.min(line.quantity + 1, product.stock || 999) } : line,
        );
      }
      return [...current, { product, quantity: 1 }];
    });
  };

  const changeQty = (productId: string, delta: number) => {
    setCart((current) =>
      current
        .map((line) => (line.product.id === productId ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    );
  };

  const finalize = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const reference = `T-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert({ tenant_id: tenantId, reference, status: 'delivered', total })
      .select('id')
      .single();
    if (orderErr || !order) {
      setError(orderErr?.message ?? 'Vente impossible.');
      setSaving(false);
      return;
    }

    const { error: itemsErr } = await supabase.from('order_items').insert(
      cart.map((line) => ({
        tenant_id: tenantId,
        order_id: (order as Row).id as string,
        product_id: line.product.id,
        quantity: line.quantity,
        unit_price: line.product.price,
      })),
    );
    if (itemsErr) {
      setError('Vente enregistrée mais lignes non enregistrées.');
      setSaving(false);
      return;
    }

    setLastSale({ reference, lines: cart, total, date: new Date().toLocaleString('fr-FR') });
    setCart([]);
    setCheckout(false);
    setSaving(false);
  };

  const saveSettings = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const next: ReceiptSettings = {
      shop_name: String(fd.get('shop_name') ?? ''),
      address: String(fd.get('address') ?? ''),
      phone: String(fd.get('phone') ?? ''),
      footer_message: String(fd.get('footer_message') ?? ''),
      thank_you: String(fd.get('thank_you') ?? ''),
      logo_url: String(fd.get('logo_url') ?? ''),
      currency: String(fd.get('currency') ?? '€'),
      font_size: Number(fd.get('font_size') ?? 13),
      paper_width: Number(fd.get('paper_width') ?? 80),
      show_logo: fd.get('show_logo') === 'on',
      show_date: fd.get('show_date') === 'on',
      show_footer: fd.get('show_footer') === 'on',
      show_thank_you: fd.get('show_thank_you') === 'on',
    };
    const { data: current } = await supabase.from('tenants').select('settings').eq('id', tenantId).maybeSingle();
    const raw = current ? (current as { settings: Record<string, unknown> | string | null }).settings ?? {} : {};
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    const merged = { ...parsed, receipt: next };
    const { error: err } = await supabase.from('tenants').update({ settings: merged }).eq('id', tenantId);
    if (err) setError(err.message);
    else setSettings(next);
    setSaving(false);
    setSettingsModal(false);
  };

  const ReceiptPreview = ({ sale }: { sale?: { reference: string; lines: CartLine[]; total: number; date: string } }) => {
    const lines = sale?.lines ?? cart;
    const saleTotal = sale?.total ?? total;
    return (
      <div
        id="printable-receipt"
        className="mx-auto bg-white p-4 text-slate-900 shadow"
        style={{
          width: `${settings.paper_width}mm`,
          maxWidth: '100%',
          fontFamily: '"Courier New", monospace',
          fontSize: `${settings.font_size}pt`,
        }}
      >
        {settings.show_logo && settings.logo_url && (
          <img src={settings.logo_url} alt="Logo" className="mx-auto mb-2 h-14 object-contain" />
        )}
        <div className="text-center">
          {settings.shop_name && <p className="font-bold uppercase">{settings.shop_name}</p>}
          {settings.address && <p>{settings.address}</p>}
          {settings.phone && <p>{settings.phone}</p>}
        </div>
        <div className="my-2 border-t border-dashed border-slate-400" />
        {settings.show_date && <p className="text-center text-xs">{sale ? sale.date : new Date().toLocaleString('fr-FR')}</p>}
        <div className="my-2 border-t border-dashed border-slate-400" />
        {lines.length === 0 && <p className="py-4 text-center text-xs text-slate-400">Aperçu du ticket</p>}
        {lines.map((line, i) => (
          <div key={`${line.product.id}-${i}`} className="flex justify-between text-xs">
            <span className="truncate pr-2">{line.quantity} × {line.product.name}</span>
            <span className="tabular-nums">{(line.product.price * line.quantity).toFixed(2)} {settings.currency}</span>
          </div>
        ))}
        {lines.length > 0 && (
          <>
            <div className="my-2 border-t border-dashed border-slate-400" />
            <div className="flex justify-between font-bold">
              <span>TOTAL</span>
              <span className="tabular-nums">{saleTotal.toFixed(2)} {settings.currency}</span>
            </div>
            <p className="mt-1 text-center text-xs">{sale?.reference}</p>
          </>
        )}
        {settings.show_footer && settings.footer_message && (
          <p className="mt-3 text-center text-xs">{settings.footer_message}</p>
        )}
        {settings.show_thank_you && settings.thank_you && (
          <p className="mt-2 text-center text-xs">{settings.thank_you}</p>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">Caisse</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Encaissement rapide et ticket de caisse</p>
        </div>
        {isOwner && (
          <Button variant="secondary" onClick={() => setSettingsModal(true)}>
            <Settings className="h-4 w-4" /> Paramétrer le ticket
          </Button>
        )}
      </div>

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="p-4">
          {products.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              Aucun produit. Ajoutez-en dans l'onglet Produits.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {products.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addToCart(p)}
                  className="rounded-lg border border-slate-200 p-3 text-left transition hover:border-blue-400 hover:bg-blue-50 dark:border-slate-700 dark:hover:border-blue-500 dark:hover:bg-blue-950"
                >
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{p.name}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {p.price.toFixed(2)} {settings.currency} · stock {p.stock}
                  </p>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="flex h-fit flex-col p-4">
          <div className="mb-3 flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-blue-600" />
            <h3 className="font-semibold text-slate-900 dark:text-white">Panier</h3>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {cart.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Panier vide</p>}
            {cart.map((line) => (
              <div key={line.product.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{line.product.name}</p>
                  <p className="text-xs text-slate-500">{line.quantity} × {line.product.price.toFixed(2)} {settings.currency}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => changeQty(line.product.id, -1)} className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-sm tabular-nums text-slate-900 dark:text-white">{line.quantity}</span>
                  <button onClick={() => changeQty(line.product.id, 1)} className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"><Plus className="h-4 w-4" /></button>
                  <button onClick={() => changeQty(line.product.id, -line.quantity)} className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-700">
            <span className="font-semibold text-slate-900 dark:text-white">Total</span>
            <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">{total.toFixed(2)} {settings.currency}</span>
          </div>
          <Button className="mt-3" disabled={cart.length === 0} onClick={() => setCheckout(true)}>
            <ShoppingCart className="h-4 w-4" /> Encaisser
          </Button>
        </Card>
      </div>

      <Modal open={checkout} onClose={() => setCheckout(false)} title="Encaissement">
        <form onSubmit={finalize}>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <ReceiptPreview />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCheckout(false)}>Annuler</Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Valider
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={settingsModal} onClose={() => setSettingsModal(false)} title="Design du ticket de caisse" wide>
        <form onSubmit={saveSettings} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <Field label="Nom de la boutique"><input name="shop_name" defaultValue={settings.shop_name} className={inputClass} /></Field>
            <Field label="Adresse"><input name="address" defaultValue={settings.address} className={inputClass} /></Field>
            <Field label="Téléphone"><input name="phone" defaultValue={settings.phone} className={inputClass} /></Field>
            <Field label="Logo (URL d'image)"><input name="logo_url" defaultValue={settings.logo_url} className={inputClass} dir="ltr" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Devise"><input name="currency" defaultValue={settings.currency} className={inputClass} /></Field>
              <Field label="Taille police (pt)"><input name="font_size" type="number" min={8} max={20} defaultValue={settings.font_size} className={inputClass} /></Field>
            </div>
            <Field label="Largeur papier (mm)"><input name="paper_width" type="number" min={58} max={210} defaultValue={settings.paper_width} className={inputClass} /></Field>
            <Field label="Message pied de page"><textarea name="footer_message" rows={2} defaultValue={settings.footer_message} className={inputClass} /></Field>
            <Field label="Message de remerciement"><textarea name="thank_you" rows={2} defaultValue={settings.thank_you} className={inputClass} /></Field>
            <div className="space-y-2">
              {([
                ['show_logo', 'Afficher le logo'],
                ['show_date', 'Afficher la date et l\'heure'],
                ['show_footer', 'Afficher le pied de page'],
                ['show_thank_you', 'Afficher le remerciement'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" name={key} defaultChecked={settings[key]} className="h-4 w-4" />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">Aperçu</p>
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <ReceiptPreview />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <Button variant="secondary" onClick={() => setSettingsModal(false)}>Annuler</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!lastSale} onClose={() => setLastSale(null)} title="Vente enregistrée">
        {lastSale && (
          <>
            <ReceiptPreview sale={lastSale} />
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLastSale(null)}>Fermer</Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Imprimer le ticket
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
