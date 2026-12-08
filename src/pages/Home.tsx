import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Globe2, Plus, Loader2 } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { Button, Modal, Field, inputClass } from '@/components/ui';

interface CategoryOption { id: string; name: string; config: { modules: string[] } }

/**
 * Hub for signed-in non-super-admin users: redirects into their workspace,
 * or lets them create one if they have none.
 */
export default function Home() {
  const { memberships, profile, refresh } = useAuth();
  const navigate = useNavigate();
  const [modal, setModal] = useState(false);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!modal) return;
    apiClient.from('business_categories').select('id, name, config').order('name').then(({ data }) => {
      setCategories((data ?? []) as CategoryOption[]);
    });
  }, [modal]);

  const createWorkspace = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get('name') ?? '').trim();
    const categoryId = String(fd.get('category_id') ?? '');
    if (!name || !categoryId) {
      setError('Nom et secteur requis');
      setBusy(false);
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).slice(2, 6);
    const { data: tenant, error: err } = await apiClient
      .from('tenants')
      .insert({
        name,
        slug,
        category_id: categoryId,
        owner_id: profile?.id,
        owner_email: profile?.email ?? '',
        status: 'active',
      })
      .select('id')
      .single();
    if (err) {
      setError(err.message);
      setBusy(false);
      return;
    }
    // enable the modules configured for this category
    const cat = categories.find((c) => c.id === categoryId);
    if (cat?.config?.modules?.length) {
      const { error: modulesError } = await apiClient.from('tenant_modules').insert(
        cat.config.modules.map((k) => ({ tenant_id: tenant.id, module_key: k, enabled: true }))
      );
      if (modulesError) {
        await apiClient.from('tenants').delete().eq('id', tenant.id);
        setError(modulesError.message);
        setBusy(false);
        return;
      }
    }
    // creator becomes the first member (owner role)
    const { error: membershipError } = await apiClient
      .from('tenant_users')
      .insert({ tenant_id: tenant.id, user_id: profile?.id, status: 'active' });
    if (membershipError) {
      await apiClient.from('tenants').delete().eq('id', tenant.id);
      setError(membershipError.message);
      setBusy(false);
      return;
    }
    await refresh();
    navigate(`/ws/${tenant.id}`);
  };

  if (memberships.length >= 1) {
    // already handled by caller (redirect); safe fallback
    return null;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <Globe2 className="h-12 w-12 text-blue-600" />
      <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
        Bienvenue{profile?.full_name ? `, ${profile.full_name}` : ''}
      </h1>
      <p className="mt-2 max-w-md text-center text-slate-500 dark:text-slate-400">
        Vous ne faites partie d'aucun espace de travail. Créez votre entreprise pour démarrer,
        ou demandez à son propriétaire de vous y ajouter avec votre e-mail.
      </p>
      <Button onClick={() => setModal(true)} className="mt-6">
        <Plus className="h-4 w-4" /> Créer mon entreprise
      </Button>
      <p className="mt-6 text-xs text-slate-400">{profile?.email}</p>

      <Modal open={modal} onClose={() => setModal(false)} title="Nouvelle entreprise">
        <form className="space-y-4" onSubmit={createWorkspace}>
          <Field label="Nom de l'entreprise" required>
            <input name="name" required className={inputClass} placeholder="Ma boutique" />
          </Field>
          <Field label="Secteur d'activité" required>
            <select name="category_id" required className={inputClass} defaultValue="">
              <option value="" disabled>Choisir un secteur...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModal(false)}>Annuler</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Créer
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
