import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { callTenantUsers } from '@/lib/tenant-users';
import {
  Card, Button, Modal, Field, inputClass, DataTable, PageHeader,
} from '@/components/ui';
import { Trash2, Plus, Loader2 } from 'lucide-react';

interface MemberRow {
  id: string;
  user_id: string;
  status: string;
  profiles: { full_name: string; email: string } | null;
  roles: { name: string } | { name: string }[] | null;
}
interface TenantInfo { owner_id: string }

const ROLE_OPTIONS = [
  { value: 'owner', label: 'Propriétaire' },
  { value: 'manager', label: 'Directeur' },
  { value: 'accountant', label: 'Comptable' },
  { value: 'sales', label: 'Responsable ventes' },
  { value: 'employee', label: 'Employé' },
  { value: 'teacher', label: 'Enseignant' },
  { value: 'customer', label: 'Client' },
];

export default function TeamView({ tenantId }: { tenantId: string }) {
  const { userId } = useAuth();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [membersRes, tenantRes] = await Promise.all([
      apiClient
        .from('tenant_users')
        .select('id, user_id, status, profiles(full_name, email), roles(name)')
        .eq('tenant_id', tenantId),
      apiClient.from('tenants').select('owner_id').eq('id', tenantId).maybeSingle(),
    ]);
    setMembers((membersRes.data as unknown as MemberRow[]) ?? []);
    setOwnerId((tenantRes.data as TenantInfo | null)?.owner_id ?? null);
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const addMember = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const res = await callTenantUsers({
      action: 'add',
      tenant_id: tenantId,
      email: String(fd.get('email') ?? ''),
      password: String(fd.get('password') ?? '') || undefined,
      full_name: String(fd.get('full_name') ?? ''),
      role: String(fd.get('role') ?? 'employee'),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? 'Erreur');
      return;
    }
    setModal(false);
    load();
  };

  const removeMember = async (targetUserId: string) => {
    setError('');
    const res = await callTenantUsers({ action: 'remove', tenant_id: tenantId, user_id: targetUserId });
    if (!res.ok) setError(res.error ?? 'Erreur');
    load();
  };

  return (
    <>
      <PageHeader
        title="Employés"
        subtitle="Gérez l'équipe de votre espace de travail"
        actions={
          <Button onClick={() => setModal(true)}>
            <Plus className="h-4 w-4" /> Ajouter un membre
          </Button>
        }
      />

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>
      )}

      <Card>
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          </div>
        ) : (
          <DataTable
            columns={[
              { key: 'name', label: 'Nom' },
              { key: 'email', label: 'E-mail' },
              { key: 'role', label: 'Rôle' },
              { key: 'status', label: 'Statut' },
              { key: 'actions', label: '', align: 'right' },
            ]}
            rows={members}
            empty="Aucun membre"
            rowKey={(r) => (r as MemberRow).id}
            renderRow={(r) => {
              const m = r as MemberRow;
              const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
              const role = Array.isArray(m.roles) ? m.roles[0] : m.roles;
              const isOwnerRow = m.user_id === ownerId;
              return (
                <>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                    {profile?.full_name || '—'}{m.user_id === userId ? ' (vous)' : ''}
                  </td>
                  <td className="px-4 py-3 text-slate-500">{profile?.email ?? '—'}</td>
                  <td className="px-4 py-3 text-slate-500">{isOwnerRow ? 'Propriétaire' : role?.name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      {m.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end">
                      {isOwnerRow || m.user_id === userId ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        <button
                          onClick={() => removeMember(m.user_id)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </>
              );
            }}
          />
        )}
      </Card>

      <Modal open={modal} onClose={() => setModal(false)} title="Ajouter un membre" wide>
        <form className="space-y-4" onSubmit={addMember}>
          <Field label="Nom complet" required>
            <input name="full_name" required className={inputClass} placeholder="Jean Dupont" />
          </Field>
          <Field label="E-mail" required>
            <input name="email" type="email" required className={inputClass} placeholder="jean@exemple.com" dir="ltr" />
          </Field>
          <Field label="Rôle">
            <select name="role" defaultValue="employee" className={inputClass}>
              {ROLE_OPTIONS.filter((r) => r.value !== 'owner').map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Mot de passe initial" required>
            <input name="password" type="password" required minLength={8} className={inputClass} placeholder="8 caractères min." dir="ltr" />
          </Field>
          <p className="text-xs text-slate-400">
            Si cette personne a déjà un compte avec cet e-mail, elle est simplement ajoutée à votre espace.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModal(false)}>Annuler</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Ajouter
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
