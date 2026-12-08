import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Globe2, Building2, Users, DollarSign, TrendingUp, Plus, Pencil, Trash2,
  Moon, Sun, Languages, LayoutGrid, Layers, CreditCard, Megaphone, LogOut,
  Power, Search, KeyRound,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { callTenantUsers } from '@/lib/tenant-users';
import { useT, formatMoney } from '@/lib/i18n-hooks';
import UsersView from './UsersView';
import ChangePasswordModal from './ChangePasswordModal';
import {
  Card, StatCard, Button, Badge, Modal, Field, inputClass, DataTable,
  PageHeader, statusTone, BarChart, ConfirmDelete, SearchInput,
} from '@/components/ui';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: string;
  owner_id?: string | null;
  owner_email: string;
  created_at: string;
  category_id: string;
  plan_id: string;
  branding: { primary?: string };
}
interface Category { id: string; key: string; name: string; description: string; icon: string; config: { modules: string[] } }
interface Plan { id: string; name: string; description: string; monthly_price: number; annual_price: number; max_employees: number; max_branches: number; is_active: boolean }
interface ModuleRow { id: string; key: string; name: string; description: string; is_core: boolean }
interface Announcement { id: string; title: string; body: string; level: string; created_at: string }

type Tab = 'overview' | 'tenants' | 'categories' | 'modules' | 'plans' | 'announcements' | 'users';

export default function PlatformAdmin() {
  const t = useT();
  const navigate = useNavigate();
  const { profile, signOut, locale, setLocale } = useAuth();
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [tab, setTab] = useState<Tab>('overview');
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [modules, setModules] = useState<ModuleRow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [userCount, setUserCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // modals
  const [tenantModal, setTenantModal] = useState<null | Partial<Tenant>>(null);
  const [tenantError, setTenantError] = useState('');
  const [categoryModal, setCategoryModal] = useState<null | Partial<Category>>(null);
  const [planModal, setPlanModal] = useState<null | Partial<Plan>>(null);
  const [announceModal, setAnnounceModal] = useState<null | Partial<Announcement>>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: string; id: string } | null>(null);
  const [search, setSearch] = useState('');
  const [pwdModal, setPwdModal] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  const load = async () => {
    setLoading(true);
    const [tn, ct, pl, md, an, cnt] = await Promise.all([
      supabase.from('tenants').select('*').order('created_at', { ascending: false }),
      supabase.from('business_categories').select('*').order('name'),
      supabase.from('subscription_plans').select('*').order('sort_order'),
      supabase.from('platform_modules').select('*').order('name'),
      supabase.from('announcements').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
    ]);
    setTenants(tn.data ?? []);
    setCategories(ct.data ?? []);
    setPlans(pl.data ?? []);
    setModules(md.data ?? []);
    setAnnouncements(an.data ?? []);
    setUserCount(cnt.count ?? 0);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const mrr = useMemo(
    () => tenants
      .filter((tn) => tn.status === 'active')
      .reduce((sum, tn) => sum + (plans.find((p) => p.id === tn.plan_id)?.monthly_price ?? 0), 0),
    [tenants, plans]
  );

  const growth = useMemo(() => {
    const months: { label: string; value: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = d.toLocaleDateString(locale === 'ar' ? 'ar' : locale === 'en' ? 'en-US' : 'fr-FR', { month: 'short' });
      const count = tenants.filter((tn) => {
        const c = new Date(tn.created_at);
        return c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth();
      }).length;
      months.push({ label, value: count });
    }
    return months;
  }, [tenants, locale]);

  const sectorCounts = useMemo(() => {
    const map = new Map<string, number>();
    tenants.forEach((tn) => {
      const cat = categories.find((c) => c.id === tn.category_id);
      if (cat) map.set(cat.name, (map.get(cat.name) ?? 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [tenants, categories]);

  const filteredTenants = tenants.filter(
    (tn) => tn.name.toLowerCase().includes(search.toLowerCase()) || tn.owner_email.includes(search.toLowerCase())
  );

  const saveTenant = async (data: Partial<Tenant>, ownerPassword: string) => {
    setTenantError('');
    const name = data.name?.trim() ?? '';
    const ownerEmail = data.owner_email?.trim().toLowerCase() ?? '';
    if (!name) {
      setTenantError('Le nom de l’entreprise est requis.');
      return;
    }
    if (!data.id && (!ownerEmail || ownerPassword.length < 6)) {
      setTenantError('L’e-mail et un mot de passe de 6 caractères minimum sont requis pour créer le compte propriétaire.');
      return;
    }

    const baseSlug = (data.slug?.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/^-|-$/g, '');
    const payload = {
      name,
      slug: data.id ? baseSlug : `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`,
      owner_email: ownerEmail,
      category_id: data.category_id || null,
      plan_id: data.plan_id || null,
      status: data.status ?? 'active',
    };

    if (data.id) {
      const { error: updateError } = await supabase.from('tenants').update(payload).eq('id', data.id);
      if (updateError) {
        setTenantError(updateError.message);
        return;
      }
      if (ownerEmail) {
        const ownerResult = await callTenantUsers({
          action: 'add',
          tenant_id: data.id,
          email: ownerEmail,
          password: ownerPassword || undefined,
          full_name: name,
          role: 'owner',
        });
        if (!ownerResult.ok) {
          setTenantError(ownerResult.error ?? 'Le compte propriétaire n’a pas pu être créé.');
          return;
        }
      }
    } else {
      const { data: created, error: err } = await supabase.from('tenants').insert(payload).select('id').single();
      if (err || !created) {
        setTenantError(err?.message ?? 'L’entreprise n’a pas pu être créée.');
        return;
      }
      const cat = categories.find((c) => c.id === payload.category_id);
      if (cat?.config?.modules?.length) {
        const { error: modulesError } = await supabase.from('tenant_modules').insert(
          cat.config.modules.map((k) => ({ tenant_id: created.id, module_key: k, enabled: true }))
        );
        if (modulesError) {
          setTenantError(modulesError.message);
          setTenantModal({ ...data, id: created.id });
          return;
        }
      }
      const ownerResult = await callTenantUsers({
        action: 'add',
        tenant_id: created.id,
        email: ownerEmail,
        password: ownerPassword,
        full_name: name,
        role: 'owner',
      });
      if (!ownerResult.ok) {
        setTenantError(ownerResult.error ?? 'Le compte propriétaire n’a pas pu être créé.');
        setTenantModal({ ...data, id: created.id, owner_email: ownerEmail });
        return;
      }
    }
    setTenantModal(null);
    await load();
  };

  const toggleTenantStatus = async (tn: Tenant) => {
    await supabase.from('tenants').update({ status: tn.status === 'active' ? 'suspended' : 'active' }).eq('id', tn.id);
    load();
  };

  const saveCategory = async (data: Partial<Category>) => {
    if (!data.name || !data.key) return;
    const payload = { name: data.name, key: data.key, description: data.description ?? '', icon: data.icon || 'Store', config: data.config ?? { modules: [] } };
    if (data.id) await supabase.from('business_categories').update(payload).eq('id', data.id);
    else await supabase.from('business_categories').insert(payload);
    setCategoryModal(null);
    load();
  };

  const savePlan = async (data: Partial<Plan>) => {
    if (!data.name) return;
    const payload = {
      name: data.name,
      description: data.description ?? '',
      monthly_price: Number(data.monthly_price) || 0,
      annual_price: Number(data.annual_price) || 0,
      max_employees: Number(data.max_employees) || 0,
      max_branches: Number(data.max_branches) || 1,
      is_active: data.is_active ?? true,
    };
    if (data.id) await supabase.from('subscription_plans').update(payload).eq('id', data.id);
    else await supabase.from('subscription_plans').insert(payload);
    setPlanModal(null);
    load();
  };

  const saveAnnouncement = async (data: Partial<Announcement>) => {
    if (!data.title) return;
    await supabase.from('announcements').insert({ title: data.title, body: data.body ?? '', level: data.level ?? 'info' });
    setAnnounceModal(null);
    load();
  };

  const doDelete = async () => {
    if (!confirmDel) return;
    const table = { tenant: 'tenants', category: 'business_categories', plan: 'subscription_plans', announcement: 'announcements' }[confirmDel.kind];
    if (table) await supabase.from(table).delete().eq('id', confirmDel.id);
    setConfirmDel(null);
    load();
  };

  const toggleCategoryModule = async (cat: Category, moduleKey: string) => {
    const mods = cat.config?.modules ?? [];
    const next = mods.includes(moduleKey) ? mods.filter((m) => m !== moduleKey) : [...mods, moduleKey];
    await supabase.from('business_categories').update({ config: { ...cat.config, modules: next } }).eq('id', cat.id);
    load();
  };

  const toggleModule = async (m: ModuleRow) => {
    await supabase.from('platform_modules').update({ is_core: !m.is_core }).eq('id', m.id);
    load();
  };

  const nav: { key: Tab; label: string; icon: typeof Building2 }[] = [
    { key: 'overview', label: t('sa.overview'), icon: TrendingUp },
    { key: 'tenants', label: t('sa.tenants'), icon: Building2 },
    { key: 'categories', label: t('sa.categories'), icon: Layers },
    { key: 'modules', label: t('sa.modules'), icon: LayoutGrid },
    { key: 'plans', label: t('sa.plans'), icon: CreditCard },
    { key: 'announcements', label: t('sa.announcements'), icon: Megaphone },
    { key: 'users', label: t('sa.users'), icon: Users },
  ];

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950">
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Globe2 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{t('app.name')}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('sa.title')}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setPwdModal(true)}>
              <KeyRound className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'fr' ? 'en' : locale === 'en' ? 'ar' : 'fr')}>
              <Languages className="h-4 w-4" />
              {locale.toUpperCase()}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDark(!dark)}>
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        {/* side nav */}
        <aside className="hidden w-56 shrink-0 md:block">
          <nav className="sticky top-20 space-y-1">
            {nav.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  tab === key
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          {/* mobile tab bar */}
          <div className="mb-4 flex gap-1 overflow-x-auto md:hidden">
            {nav.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                  tab === key ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-20">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <>
                  <PageHeader title={t('sa.overview')} subtitle={`${profile?.full_name ?? ''} · ${t('sa.title')}`} />
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label={t('sa.totalTenants')} value={String(tenants.length)} icon={<Building2 className="h-5 w-5" />} sub={`${tenants.filter((x) => x.status === 'active').length} ${t('sa.activeTenants').toLowerCase()}`} />
                    <StatCard label={t('sa.revenue')} value={formatMoney(mrr, locale)} icon={<DollarSign className="h-5 w-5" />} accent="text-emerald-600 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300" />
                    <StatCard label={t('sa.users')} value={String(userCount)} icon={<Users className="h-5 w-5" />} accent="text-violet-600 bg-violet-50 dark:bg-violet-950 dark:text-violet-300" />
                    <StatCard label={t('sa.suspended')} value={String(tenants.filter((x) => x.status === 'suspended').length)} icon={<Power className="h-5 w-5" />} accent="text-amber-600 bg-amber-50 dark:bg-amber-950 dark:text-amber-300" />
                  </div>

                  <div className="mt-6 grid gap-4 lg:grid-cols-2">
                    <Card className="p-5">
                      <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">{t('sa.growth')}</h3>
                      <BarChart data={growth} />
                    </Card>
                    <Card className="p-5">
                      <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">{t('sa.popularSectors')}</h3>
                      <div className="space-y-3">
                        {sectorCounts.map(([name, count]) => (
                          <div key={name} className="flex items-center gap-3">
                            <span className="w-40 truncate text-sm text-slate-600 dark:text-slate-300">{name}</span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div className="h-full rounded-full bg-blue-500" style={{ width: `${(count / Math.max(tenants.length, 1)) * 100}%` }} />
                            </div>
                            <span className="w-8 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{count}</span>
                          </div>
                        ))}
                        {sectorCounts.length === 0 && <p className="text-sm text-slate-400">—</p>}
                      </div>
                    </Card>
                  </div>

                  <Card className="mt-6">
                    <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t('sa.recentTenants')}</h3>
                    </div>
                    <DataTable
                      columns={[
                        { key: 'name', label: t('sa.name') },
                        { key: 'sector', label: t('sa.sector') },
                        { key: 'plan', label: t('sa.plan') },
                        { key: 'status', label: t('sa.status') },
                      ]}
                      rows={tenants.slice(0, 5)}
                      empty={t('ws.none')}
                      rowKey={(r) => (r as Tenant).id}
                      renderRow={(r) => {
                        const tn = r as Tenant;
                        return (
                          <>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{tn.name}</td>
                            <td className="px-4 py-3 text-slate-500">{categories.find((c) => c.id === tn.category_id)?.name ?? '—'}</td>
                            <td className="px-4 py-3 text-slate-500">{plans.find((p) => p.id === tn.plan_id)?.name ?? '—'}</td>
                            <td className="px-4 py-3"><Badge tone={statusTone(tn.status)}>{tn.status}</Badge></td>
                          </>
                        );
                      }}
                    />
                  </Card>
                </>
              )}

              {tab === 'tenants' && (
                <>
                  <PageHeader
                    title={t('sa.tenants')}
                    actions={
                      <Button onClick={() => { setTenantError(''); setTenantModal({}); }}>
                        <Plus className="h-4 w-4" /> {t('sa.newTenant')}
                      </Button>
                    }
                  />
                  <div className="mb-4 max-w-sm">
                    <SearchInput value={search} onChange={setSearch} placeholder={t('sa.searchPlaceholder')} />
                  </div>
                  <Card>
                    <DataTable
                      columns={[
                        { key: 'name', label: t('sa.name') },
                        { key: 'email', label: 'E-mail' },
                        { key: 'sector', label: t('sa.sector') },
                        { key: 'plan', label: t('sa.plan') },
                        { key: 'status', label: t('sa.status') },
                        { key: 'actions', label: t('sa.actions'), align: 'right' },
                      ]}
                      rows={filteredTenants}
                      empty={t('ws.none')}
                      rowKey={(r) => (r as Tenant).id}
                      renderRow={(r) => {
                        const tn = r as Tenant;
                        return (
                          <>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold text-white" style={{ backgroundColor: tn.branding?.primary ?? '#2563eb' }}>
                                  {tn.name.slice(0, 2).toUpperCase()}
                                </span>
                                <span className="font-medium text-slate-900 dark:text-white">{tn.name}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-500">{tn.owner_email}</td>
                            <td className="px-4 py-3 text-slate-500">{categories.find((c) => c.id === tn.category_id)?.name ?? '—'}</td>
                            <td className="px-4 py-3 text-slate-500">{plans.find((p) => p.id === tn.plan_id)?.name ?? '—'}</td>
                            <td className="px-4 py-3"><Badge tone={statusTone(tn.status)}>{tn.status}</Badge></td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <button onClick={() => navigate(`/ws/${tn.id}`)} className="rounded p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950" title="Ouvrir">
                                  <LayoutGrid className="h-4 w-4" />
                                </button>
                                <button onClick={() => { setTenantError(''); setTenantModal(tn); }} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={t('sa.edit')}>
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button onClick={() => toggleTenantStatus(tn)} className="rounded p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950" title={tn.status === 'active' ? t('sa.suspend') : t('sa.activate')}>
                                  <Power className="h-4 w-4" />
                                </button>
                                <button onClick={() => setConfirmDel({ kind: 'tenant', id: tn.id })} className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950" title={t('sa.delete')}>
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </>
                        );
                      }}
                    />
                  </Card>
                </>
              )}

              {tab === 'categories' && (
                <>
                  <PageHeader
                    title={t('sa.categories')}
                    actions={
                      <Button onClick={() => setCategoryModal({ config: { modules: [] } })}>
                        <Plus className="h-4 w-4" /> {t('sa.newCategory')}
                      </Button>
                    }
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    {categories.map((cat) => (
                      <Card key={cat.id} className="p-5">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-semibold text-slate-900 dark:text-white">{cat.name}</h3>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{cat.description}</p>
                          </div>
                          <div className="flex gap-1">
                            <button onClick={() => setCategoryModal(cat)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button onClick={() => setConfirmDel({ kind: 'category', id: cat.id })} className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{t('sa.config')}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {modules.map((m) => {
                            const on = cat.config?.modules?.includes(m.key) ?? false;
                            return (
                              <button
                                key={m.key}
                                onClick={() => toggleCategoryModule(cat, m.key)}
                                className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                                  on
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                                }`}
                              >
                                {m.name}
                              </button>
                            );
                          })}
                        </div>
                      </Card>
                    ))}
                  </div>
                </>
              )}

              {tab === 'modules' && (
                <>
                  <PageHeader title={t('sa.modules')} />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {modules.map((m) => (
                      <Card key={m.id} className="flex items-center justify-between p-4">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-white">{m.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{m.description}</p>
                        </div>
                        <button
                          onClick={() => toggleModule(m)}
                          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${m.is_core ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                        >
                          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${m.is_core ? 'left-[22px]' : 'left-0.5'}`} />
                        </button>
                      </Card>
                    ))}
                  </div>
                </>
              )}

              {tab === 'plans' && (
                <>
                  <PageHeader
                    title={t('sa.plans')}
                    actions={
                      <Button onClick={() => setPlanModal({ is_active: true })}>
                        <Plus className="h-4 w-4" /> {t('sa.newPlan')}
                      </Button>
                    }
                  />
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {plans.map((p) => (
                      <Card key={p.id} className="p-5">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-semibold text-slate-900 dark:text-white">{p.name}</h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{p.description}</p>
                          </div>
                          <div className="flex gap-1">
                            <button onClick={() => setPlanModal(p)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button onClick={() => setConfirmDel({ kind: 'plan', id: p.id })} className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
                          {formatMoney(p.monthly_price, locale)}
                          <span className="text-sm font-normal text-slate-400"> / {locale === 'en' ? 'month' : 'mois'}</span>
                        </p>
                        <div className="mt-3 space-y-1 text-sm text-slate-500 dark:text-slate-400">
                          <p>• {p.max_employees} {locale === 'en' ? 'employees' : 'employés'}</p>
                          <p>• {p.max_branches} {locale === 'en' ? 'branches' : 'branches'}</p>
                          <p>• {formatMoney(p.annual_price, locale)} / {locale === 'en' ? 'year' : 'an'}</p>
                        </div>
                        <div className="mt-3">
                          <Badge tone={p.is_active ? 'green' : 'slate'}>{p.is_active ? (locale === 'en' ? 'Active' : 'Actif') : (locale === 'en' ? 'Inactive' : 'Inactif')}</Badge>
                        </div>
                      </Card>
                    ))}
                  </div>
                </>
              )}

              {tab === 'users' && <UsersView />}

              {tab === 'announcements' && (
                <>
                  <PageHeader
                    title={t('sa.announcements')}
                    actions={
                      <Button onClick={() => setAnnounceModal({})}>
                        <Plus className="h-4 w-4" /> {t('sa.newAnnouncement')}
                      </Button>
                    }
                  />
                  <div className="space-y-3">
                    {announcements.map((a) => (
                      <Card key={a.id} className="flex items-start justify-between p-5">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-slate-900 dark:text-white">{a.title}</h3>
                            <Badge tone={a.level === 'success' ? 'green' : a.level === 'warning' ? 'amber' : 'blue'}>{a.level}</Badge>
                          </div>
                          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{a.body}</p>
                          <p className="mt-2 text-xs text-slate-400">{new Date(a.created_at).toLocaleDateString()}</p>
                        </div>
                        <button onClick={() => setConfirmDel({ kind: 'announcement', id: a.id })} className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </Card>
                    ))}
                    {announcements.length === 0 && <p className="py-10 text-center text-sm text-slate-400">{t('ws.none')}</p>}
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>

      {/* modals */}
      <Modal open={!!tenantModal} onClose={() => setTenantModal(null)} title={tenantModal?.id ? t('sa.edit') : t('sa.newTenant')}>
        {tenantError && (
          <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{tenantError}</p>
        )}
        {tenantModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.target as HTMLFormElement);
              saveTenant({
                id: tenantModal.id,
                name: String(fd.get('name') ?? ''),
                slug: String(fd.get('slug') ?? ''),
                owner_email: String(fd.get('owner_email') ?? ''),
                category_id: String(fd.get('category_id') ?? ''),
                plan_id: String(fd.get('plan_id') ?? ''),
                status: String(fd.get('status') ?? 'active'),
              }, String(fd.get('owner_password') ?? ''));
            }}
          >
            <Field label={t('sa.name')} required>
              <input name="name" defaultValue={tenantModal.name} required className={inputClass} />
            </Field>
            <Field label="Slug">
              <input name="slug" defaultValue={tenantModal.slug} className={inputClass} placeholder="mon-entreprise" dir="ltr" />
            </Field>
            <Field label="E-mail propriétaire">
              <input name="owner_email" type="email" defaultValue={tenantModal.owner_email} className={inputClass} dir="ltr" />
            </Field>
            <Field label={tenantModal.id ? 'Mot de passe du propriétaire (si le compte reste à créer)' : 'Mot de passe du propriétaire'} required={!tenantModal.id}>
              <input
                name="owner_password"
                type="password"
                minLength={6}
                required={!tenantModal.id}
                className={inputClass}
                placeholder={tenantModal.id ? 'Laisser vide si le compte existe déjà' : '6 caractères min.'}
                dir="ltr"
              />
            </Field>
            <Field label={t('sa.sector')}>
              <select name="category_id" defaultValue={tenantModal.category_id} className={inputClass}>
                <option value="">—</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label={t('sa.plan')}>
              <select name="plan_id" defaultValue={tenantModal.plan_id} className={inputClass}>
                <option value="">—</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
            <Field label={t('sa.status')}>
              <select name="status" defaultValue={tenantModal.status ?? 'active'} className={inputClass}>
                <option value="active">active</option>
                <option value="suspended">suspended</option>
                <option value="pending">pending</option>
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setTenantModal(null)}>{t('sa.cancel')}</Button>
              <Button type="submit">{t('sa.save')}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!categoryModal} onClose={() => setCategoryModal(null)} title={categoryModal?.id ? t('sa.edit') : t('sa.newCategory')}>
        {categoryModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.target as HTMLFormElement);
              saveCategory({
                id: categoryModal.id,
                name: String(fd.get('name') ?? ''),
                key: String(fd.get('key') ?? ''),
                description: String(fd.get('description') ?? ''),
                icon: String(fd.get('icon') ?? 'Store'),
                config: categoryModal.config ?? { modules: [] },
              });
            }}
          >
            <Field label={t('sa.name')} required>
              <input name="name" defaultValue={categoryModal.name} required className={inputClass} />
            </Field>
            <Field label="Clé" required>
              <input name="key" defaultValue={categoryModal.key} required className={inputClass} dir="ltr" placeholder="retail" />
            </Field>
            <Field label="Description">
              <input name="description" defaultValue={categoryModal.description} className={inputClass} />
            </Field>
            <Field label="Icône">
              <input name="icon" defaultValue={categoryModal.icon ?? 'Store'} className={inputClass} dir="ltr" placeholder="Store" />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCategoryModal(null)}>{t('sa.cancel')}</Button>
              <Button type="submit">{t('sa.save')}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!planModal} onClose={() => setPlanModal(null)} title={planModal?.id ? t('sa.edit') : t('sa.newPlan')}>
        {planModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.target as HTMLFormElement);
              savePlan({
                id: planModal.id,
                name: String(fd.get('name') ?? ''),
                description: String(fd.get('description') ?? ''),
                monthly_price: Number(fd.get('monthly_price')),
                annual_price: Number(fd.get('annual_price')),
                max_employees: Number(fd.get('max_employees')),
                max_branches: Number(fd.get('max_branches')),
                is_active: fd.get('is_active') === 'on',
              });
            }}
          >
            <Field label={t('sa.name')} required>
              <input name="name" defaultValue={planModal.name} required className={inputClass} />
            </Field>
            <Field label="Description">
              <input name="description" defaultValue={planModal.description} className={inputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('sa.price')}>
                <input name="monthly_price" type="number" step="0.01" defaultValue={planModal.monthly_price ?? 0} className={inputClass} />
              </Field>
              <Field label={locale === 'en' ? 'Annual price' : 'Prix annuel'}>
                <input name="annual_price" type="number" step="0.01" defaultValue={planModal.annual_price ?? 0} className={inputClass} />
              </Field>
              <Field label={locale === 'en' ? 'Max employees' : 'Employés max'}>
                <input name="max_employees" type="number" defaultValue={planModal.max_employees ?? 3} className={inputClass} />
              </Field>
              <Field label={locale === 'en' ? 'Max branches' : 'Branches max'}>
                <input name="max_branches" type="number" defaultValue={planModal.max_branches ?? 1} className={inputClass} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input name="is_active" type="checkbox" defaultChecked={planModal.is_active ?? true} className="h-4 w-4 rounded" />
              {locale === 'en' ? 'Active' : 'Actif'}
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPlanModal(null)}>{t('sa.cancel')}</Button>
              <Button type="submit">{t('sa.save')}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!announceModal} onClose={() => setAnnounceModal(null)} title={t('sa.newAnnouncement')}>
        {announceModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.target as HTMLFormElement);
              saveAnnouncement({
                title: String(fd.get('title') ?? ''),
                body: String(fd.get('body') ?? ''),
                level: String(fd.get('level') ?? 'info'),
              });
            }}
          >
            <Field label="Titre" required>
              <input name="title" required className={inputClass} />
            </Field>
            <Field label="Message">
              <textarea name="body" rows={3} className={inputClass} />
            </Field>
            <Field label="Niveau">
              <select name="level" className={inputClass} defaultValue="info">
                <option value="info">info</option>
                <option value="success">success</option>
                <option value="warning">warning</option>
              </select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setAnnounceModal(null)}>{t('sa.cancel')}</Button>
              <Button type="submit">{t('sa.save')}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!confirmDel} onClose={() => setConfirmDel(null)} title={t('ws.deleteConfirm')}>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDel(null)}>{t('sa.cancel')}</Button>
          <Button variant="danger" onClick={doDelete}>{t('sa.delete')}</Button>
        </div>
      </Modal>

      <ChangePasswordModal open={pwdModal} onClose={() => setPwdModal(false)} />
    </div>
  );
}
