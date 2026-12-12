import { useMemo, useState } from 'react';
import { Loader2, Printer, RotateCcw, Save } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { Button, Card, Field, PageHeader, inputClass } from '@/components/ui';
import {
  DEFAULT_RECEIPT, SAMPLE_TICKET, buildReceiptHtml, normalizeReceipt, printHtml, type ReceiptConfig,
} from '@/lib/receipt';

type Settings = Record<string, unknown>;
const CURRENCIES = ['EUR', 'USD', 'GBP', 'MAD', 'TND', 'DZD', 'XOF', 'XAF', 'TZS', 'KES', 'CAD', 'CHF'];

const TOGGLES: { key: keyof ReceiptConfig; label: string }[] = [
  { key: 'showReceiptNo', label: 'Numéro du ticket' },
  { key: 'showDate', label: 'Date et heure' },
  { key: 'showCashier', label: 'Nom du caissier' },
  { key: 'showCustomer', label: 'Client / payeur' },
  { key: 'showPayment', label: 'Mode de paiement' },
  { key: 'showChange', label: 'Monnaie rendue' },
];

/** Éditeur du ticket de caisse, réservé au propriétaire de l'espace. */
export default function ReceiptSettings({
  tenantId, tenantName, settings, onSaved,
}: {
  tenantId: string;
  tenantName: string;
  settings: Settings;
  onSaved: (settings: Settings) => void;
}) {
  const [cfg, setCfg] = useState<ReceiptConfig>(() => normalizeReceipt(settings.receipt));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const set = <K extends keyof ReceiptConfig>(key: K, value: ReceiptConfig[K]) => {
    setCfg((current) => ({ ...current, [key]: value }));
    setMessage(null);
  };

  const preview = useMemo(
    () => buildReceiptHtml({ shop: tenantName, title: 'Ticket de caisse', ticket: SAMPLE_TICKET, config: normalizeReceipt(cfg) }),
    [cfg, tenantName],
  );

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const next: Settings = { ...settings, receipt: normalizeReceipt(cfg) };
    const { error } = await apiClient.from('tenants').update({ settings: next }).eq('id', tenantId);
    if (error) { setBusy(false); setMessage({ ok: false, text: error.message }); return; }
    // Relit la valeur enregistrée : le serveur revalide la configuration.
    const { data } = await apiClient.from('tenants').select('settings').eq('id', tenantId).maybeSingle();
    const saved = ((data as { settings?: Settings } | null)?.settings ?? next);
    setCfg(normalizeReceipt(saved.receipt));
    onSaved(saved);
    setBusy(false);
    setMessage({ ok: true, text: 'Ticket enregistré. Il s’applique aux nouvelles impressions et aux réimpressions.' });
  };

  return (
    <>
      <PageHeader
        title="Ticket de caisse"
        subtitle="Personnalisez l’en-tête, le pied de page, la devise, la TVA et la mise en page."
        actions={(
          <>
            <Button variant="secondary" onClick={() => { setCfg(DEFAULT_RECEIPT); setMessage(null); }}><RotateCcw className="h-4 w-4" /> Par défaut</Button>
            <Button variant="secondary" onClick={() => printHtml(preview)}><Printer className="h-4 w-4" /> Ticket test</Button>
            <Button onClick={save} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Enregistrer</Button>
          </>
        )}
      />
      {message && (
        <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'}`}>{message.text}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="space-y-4 p-5 lg:col-span-3">
          <Field label="Titre du ticket (vide = titre du domaine)">
            <input className={inputClass} maxLength={60} value={cfg.title} onChange={(e) => set('title', e.target.value)} placeholder="Ticket de caisse" />
          </Field>
          <Field label="En-tête : adresse, téléphone, n° fiscal (5 lignes max)">
            <textarea className={inputClass} rows={3} maxLength={300} value={cfg.header} onChange={(e) => set('header', e.target.value)} />
          </Field>
          <Field label="Pied de page">
            <textarea className={inputClass} rows={2} maxLength={300} value={cfg.footer} onChange={(e) => set('footer', e.target.value)} />
          </Field>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Papier">
              <select className={inputClass} value={cfg.paper} onChange={(e) => set('paper', e.target.value === '58' ? '58' : '80')}>
                <option value="80">80 mm</option><option value="58">58 mm</option>
              </select>
            </Field>
            <Field label="Police">
              <select className={inputClass} value={cfg.font} onChange={(e) => set('font', e.target.value === 'mono' ? 'mono' : 'sans')}>
                <option value="sans">Standard</option><option value="mono">Machine</option>
              </select>
            </Field>
            <Field label="Taille (px)">
              <input className={inputClass} type="number" min={9} max={16} value={cfg.fontSize} onChange={(e) => set('fontSize', Number(e.target.value))} />
            </Field>
            <Field label="Décimales">
              <input className={inputClass} type="number" min={0} max={3} value={cfg.decimals} onChange={(e) => set('decimals', Number(e.target.value))} />
            </Field>
            <Field label="Devise">
              <input className={inputClass} list="receipt-currencies" maxLength={3} value={cfg.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
              <datalist id="receipt-currencies">{CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="TVA incluse (%)">
              <input className={inputClass} type="number" min={0} max={100} step="0.01" value={cfg.taxRate} onChange={(e) => set('taxRate', Number(e.target.value))} />
            </Field>
            <Field label="Libellé de taxe">
              <input className={inputClass} maxLength={20} value={cfg.taxLabel} onChange={(e) => set('taxLabel', e.target.value)} />
            </Field>
          </div>
          <p className="text-xs text-slate-500">Les prix sont considérés TTC : la taxe est extraite du total, elle ne s’y ajoute pas.</p>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">Informations affichées</legend>
            <div className="grid grid-cols-2 gap-2">
              {TOGGLES.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={Boolean(cfg[key])} onChange={(e) => set(key, e.target.checked as never)} /> {label}
                </label>
              ))}
            </div>
          </fieldset>
        </Card>

        <Card className="p-4 lg:col-span-2">
          <p className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Aperçu</p>
          <iframe title="Aperçu du ticket" srcDoc={preview} sandbox="" className="h-[28rem] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700" />
        </Card>
      </div>
    </>
  );
}
