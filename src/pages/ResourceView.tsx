import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { Pencil, Trash2, Plus, Loader2, Printer } from 'lucide-react';
import {
  Card, Button, Modal, Field, inputClass, DataTable, PageHeader, SearchInput, Badge, statusTone,
} from '@/components/ui';
import type { ResourceDef, FieldDef } from '@/lib/resources';

type Row = Record<string, unknown>;

/** Loads ref options (id + label) for `type: 'ref'` fields. */
function useRefOptions(res: ResourceDef, reloadToken: number, tenantId: string) {
  const [options, setOptions] = useState<Record<string, { value: string; label: string }[]>>({});
  const refFields = res.fields.filter((f) => f.type === 'ref' && f.refTable);

  const load = useCallback(async () => {
    const next: Record<string, { value: string; label: string }[]> = {};
    for (const f of refFields) {
      const { data } = await apiClient
        .from(f.refTable!)
        .select(`id, ${f.refLabel}`)
        .eq('tenant_id', tenantId)
        .limit(200);
      next[f.name] = ((data ?? []) as unknown as Row[]).map((d) => ({
        value: String(d.id),
        label: String(d[f.refLabel!] ?? d.id),
      }));
    }
    setOptions(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res.key, reloadToken, tenantId]);

  useEffect(() => { load(); }, [load]);
  return options;
}

export default function ResourceView({
  tenantId,
  resource,
  reloadToken,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}: {
  tenantId: string;
  resource: ResourceDef;
  reloadToken: number;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<null | Row>(null);
  const [saving, setSaving] = useState(false);

  const gridFields = resource.fields.filter((f) => f.inGrid);
  const formFields = resource.fields.filter((f) => f.inForm !== false);
  const refOptions = useRefOptions(resource, reloadToken, tenantId);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: err } = await apiClient
      .from(resource.table)
      .select('*')
      .eq('tenant_id', tenantId)
      .order(resource.order ?? 'created_at', { ascending: false })
      .limit(300);
    if (err) setError(err.message);
    setRows(data ?? []);
    setLoading(false);
  }, [resource.table, resource.order, tenantId]);

  useEffect(() => { load(); }, [load, reloadToken]);

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const payload: Row = { tenant_id: tenantId };
    for (const f of formFields) {
      const raw = fd.get(f.name);
      if (f.type === 'ref') payload[f.name] = raw && raw !== '' ? raw : null;
      else if (f.type === 'number') payload[f.name] = raw === null || raw === '' ? 0 : Number(raw);
      else payload[f.name] = String(raw ?? '');
    }
    const { error: err } = editing?.id
      ? await apiClient.from(resource.table).update(payload).eq('id', editing.id as string)
      : await apiClient.from(resource.table).insert(payload);
    setSaving(false);
    if (err) setError(err.message);
    setEditing(null);
    load();
  };

  const remove = async (id: string) => {
    const { error: err } = await apiClient.from(resource.table).delete().eq('id', id);
    if (err) setError(err.message);
    load();
  };

  const printReceipt = async (row: Row) => {
    const printWindow = window.open('', '_blank', 'width=420,height=760');
    if (!printWindow) {
      setError('Autorisez les fenêtres contextuelles pour imprimer le ticket.');
      return;
    }

    const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char] ?? char);
    const customerId = String(row.customer_id ?? '');
    const [tenantRes, customerRes, paymentsRes] = await Promise.all([
      apiClient.from('tenants').select('name, owner_email').eq('id', tenantId).maybeSingle(),
      customerId
        ? apiClient.from('customers').select('name, email, phone').eq('tenant_id', tenantId).eq('id', customerId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      apiClient.from('payments').select('amount, method, created_at').eq('tenant_id', tenantId).eq('invoice_id', String(row.id)).order('created_at'),
    ]);
    const formatAmount = (value: unknown) => new Intl.NumberFormat('fr-FR', {
      style: 'currency', currency: 'EUR', minimumFractionDigits: 2,
    }).format(Number(value ?? 0));
    const issuedAt = row.created_at ? new Date(String(row.created_at)).toLocaleString('fr-FR') : '—';
    const paymentRows = ((paymentsRes.data ?? []) as Array<{ method?: string; created_at?: string; amount?: number | string }>).map((payment) =>
      `<p class="line"><span>${esc(payment.method)}${payment.created_at ? ` · ${esc(new Date(payment.created_at).toLocaleDateString('fr-FR'))}` : ''}</span><span>${formatAmount(payment.amount)}</span></p>`
    ).join('');
    const customer = customerRes.data;
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket ${esc(row.number)}</title><style>
      @page{size:80mm auto;margin:4mm}*{box-sizing:border-box}body{width:72mm;margin:0 auto;color:#111;font:12px/1.4 Arial,sans-serif}
      h1{font-size:18px;margin:0 0 4px;text-align:center}h2{font-size:14px;margin:12px 0 6px;text-align:center}
      p{margin:3px 0}.muted{text-align:center;color:#555}.rule{border:0;border-top:1px dashed #555;margin:10px 0}
      .line{display:flex;justify-content:space-between;gap:8px}.total{font-weight:bold;font-size:15px;margin-top:8px}
      footer{text-align:center;margin-top:16px;font-size:11px;color:#555}@media screen{body{padding:12px}}
    </style></head><body>
      <h1>${esc(tenantRes.data?.name ?? 'Facture')}</h1>
      <p class="muted">Ticket de caisse</p>
      <hr class="rule">
      <p><strong>Facture :</strong> ${esc(row.number || row.id)}</p>
      <p><strong>Date :</strong> ${esc(issuedAt)}</p>
      <p><strong>Statut :</strong> ${esc(row.status)}</p>
      ${customer ? `<hr class="rule"><p><strong>Client :</strong> ${esc(customer.name)}</p>${customer.email ? `<p>${esc(customer.email)}</p>` : ''}${customer.phone ? `<p>${esc(customer.phone)}</p>` : ''}` : ''}
      <hr class="rule"><p class="line"><span>Montant total</span><span>${formatAmount(row.amount)}</span></p>
      ${paymentRows ? `<h2>Règlements</h2>${paymentRows}` : ''}
      <p class="line total"><span>Total facture</span><span>${formatAmount(row.amount)}</span></p>
      ${tenantRes.data?.owner_email ? `<footer>${esc(tenantRes.data.owner_email)}</footer>` : '<footer>Merci de votre confiance</footer>'}
    </body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.onafterprint = () => printWindow.close();
    printWindow.focus();
    printWindow.setTimeout(() => printWindow.print(), 300);
  };

  const filtered = rows.filter((r) =>
    JSON.stringify(r).toLowerCase().includes(search.toLowerCase())
  );

  const display = (f: FieldDef, row: Row) => {
    const v = row[f.name];
    if (f.type === 'ref') {
      const opt = refOptions[f.name]?.find((o) => o.value === v);
      return opt?.label ?? '—';
    }
    if (f.type === 'select') return <Badge tone={statusTone(String(v ?? ''))}>{String(v ?? '—')}</Badge>;
    if (v === null || v === undefined || v === '') return '—';
    if (f.type === 'number' && (f.name === 'price' || f.name === 'amount' || f.name === 'total' || f.name === 'cost'))
      return Number(v).toFixed(2);
    return String(v);
  };

  return (
    <>
      <PageHeader
        title={resource.titleKey}
        subtitle={`${filtered.length} ${filtered.length === 1 ? 'élément' : 'éléments'}`}
        actions={
          canCreate ? (
            <Button onClick={() => setEditing({})}>
              <Plus className="h-4 w-4" /> Ajouter
            </Button>
          ) : null
        }
      />

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>
      )}

      <div className="mb-4 max-w-sm">
        <SearchInput value={search} onChange={setSearch} placeholder="Rechercher..." />
      </div>

      <Card>
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          </div>
        ) : (
          <DataTable
            columns={[...gridFields.map((f) => ({ key: f.name, label: f.label })), { key: '_a', label: '', align: 'right' }]}
            rows={filtered}
            empty="Aucun élément"
            rowKey={(r, i) => ((r as Row).id as string) ?? String(i)}
            renderRow={(r) => {
              const row = r as Row;
              return (
                <>
                  {gridFields.map((f) => (
                    <td key={f.name} className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {display(f, row)}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {resource.key === 'invoices' && (
                        <button
                          onClick={() => printReceipt(row)}
                          title="Imprimer le ticket de caisse"
                          aria-label="Imprimer le ticket de caisse"
                          className="rounded p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                      )}
                      {canEdit && <button
                        onClick={() => setEditing(row)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>}
                      {canDelete && <button
                        onClick={() => remove(row.id as string)}
                        className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>}
                    </div>
                  </td>
                </>
              );
            }}
          />
        )}
      </Card>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Modifier' : 'Ajouter'}
        wide
      >
        {editing && (
          <form className="space-y-4" onSubmit={save}>
            {formFields.map((f) => (
              <Field key={f.name} label={f.label} required={f.required}>
                {f.type === 'textarea' ? (
                  <textarea name={f.name} rows={3} defaultValue={(editing[f.name] as string) ?? ''} className={inputClass} />
                ) : f.type === 'select' ? (
                  <select name={f.name} defaultValue={(editing[f.name] as string) ?? f.options?.[0]} className={inputClass}>
                    {f.options?.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                ) : f.type === 'ref' ? (
                  <select name={f.name} defaultValue={(editing[f.name] as string) ?? ''} className={inputClass}>
                    <option value="">—</option>
                    {refOptions[f.name]?.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={f.name}
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                    step={f.step}
                    defaultValue={editing[f.name] as string | number | undefined}
                    required={f.required}
                    className={inputClass}
                  />
                )}
              </Field>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Annuler</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Enregistrer
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
