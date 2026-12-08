import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { callTenantUsers } from '@/lib/tenant-users';
import {
  Card, Button, Modal, Field, inputClass, DataTable, PageHeader, SearchInput,
} from '@/components/ui';
import { KeyRound, Loader2 } from 'lucide-react';

interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  is_super_admin: boolean;
  created_at: string;
}
interface RoleRow { key: string; name: string }
interface MembershipRow {
  tenant_id: string;
  user_id: string;
  status: string;
  roles: RoleRow | RoleRow[] | null;
}
interface TenantRow { id: string; name: string }

export default function UsersView() {
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [resetTarget, setResetTarget] = useState<ProfileRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    const [pr, ms, tn] = await Promise.all([
      apiClient.from('profiles').select('*').order('created_at', { ascending: false }).limit(500),
      apiClient.from('tenant_users').select('tenant_id, user_id, status, roles(key, name)'),
      apiClient.from('tenants').select('id, name'),
    ]);
    const firstError = pr.error ?? ms.error ?? tn.error;
    if (firstError) setError(firstError.message);
    setProfiles((pr.data as ProfileRow[]) ?? []);
    setMemberships((ms.data as MembershipRow[]) ?? []);
    setTenants((tn.data as TenantRow[]) ?? []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const resetPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const res = await callTenantUsers({
      action: 'reset_password',
      user_id: resetTarget.id,
      password: String(fd.get('password') ?? ''),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? 'Erreur');
      return;
    }
    setResetTarget(null);
    setNotice(`Mot de passe de ${resetTarget.email} réinitialisé.`);
    load();
  };

  const filtered = profiles.filter(
    (p) => p.email.toLowerCase().includes(search.toLowerCase()) || p.full_name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <PageHeader title="Utilisateurs" subtitle={`${profiles.length} compte(s) sur la plateforme`} />
      {notice && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{notice}</p>
      )}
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
            columns={[
              { key: 'name', label: 'Nom' },
              { key: 'email', label: 'E-mail' },
              { key: 'workspaces', label: 'Espaces' },
              { key: 'role', label: 'Rôle' },
              { key: 'actions', label: '', align: 'right' },
            ]}
            rows={filtered}
            empty="Aucun utilisateur"
            rowKey={(r) => (r as ProfileRow).id}
            renderRow={(r) => {
              const p = r as ProfileRow;
              const userMemberships = memberships.filter((m) => m.user_id === p.id);
              const myTenants = userMemberships
                .map((m) => tenants.find((t) => t.id === m.tenant_id)?.name)
                .filter(Boolean);
              const myRoles = userMemberships
                .map((m) => Array.isArray(m.roles) ? m.roles[0]?.name : m.roles?.name)
                .filter((role): role is string => Boolean(role));
              const roles = p.is_super_admin ? ['Super Admin', ...myRoles] : myRoles;
              return (
                <>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{p.full_name || '—'}</td>
                  <td className="px-4 py-3 text-slate-500">{p.email}</td>
                  <td className="px-4 py-3 text-slate-500">{myTenants.length ? myTenants.join(', ') : '—'}</td>
                  <td className="px-4 py-3">
                    {roles.length ? (
                      <div className="flex flex-wrap gap-1">
                        {roles.filter((role, index) => roles.indexOf(role) === index).map((role) => (
                          <span key={role} className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            {role}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end">
                      <button
                        onClick={() => { setNotice(''); setError(''); setResetTarget(p); }}
                        className="rounded p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
                        title="Réinitialiser le mot de passe"
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </>
              );
            }}
          />
        )}
      </Card>

      <Modal open={!!resetTarget} onClose={() => setResetTarget(null)} title="Réinitialiser le mot de passe">
        {resetTarget && (
          <form className="space-y-4" onSubmit={resetPassword}>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Nouveau mot de passe pour <strong>{resetTarget.email}</strong>. Communiquez-le à l'utilisateur ;
              il pourra le modifier depuis son écran « Mon compte ».
            </p>
            <Field label="Nouveau mot de passe" required>
              <input name="password" type="password" required minLength={8} className={inputClass} placeholder="8 caractères min." dir="ltr" />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setResetTarget(null)}>Annuler</Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Réinitialiser
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
