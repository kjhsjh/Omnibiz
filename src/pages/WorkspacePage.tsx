import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Globe2, Moon, Sun, Languages, LogOut, Loader2, LayoutDashboard, Package, Boxes,
  ClipboardList, CreditCard, Wallet, Users, CalendarDays, Sparkles, BookOpen,
  GraduationCap, Presentation, ClipboardCheck, UserCheck, Building2, UserCog,
  BarChart3, ShoppingCart, TrendingUp, AlertTriangle, FileText, UserPlus, KeyRound,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useT, formatMoney } from '@/lib/i18n-hooks';
import { Card, StatCard, BarChart, Badge, statusTone } from '@/components/ui';
import { MODULE_ICONS, RESOURCES } from '@/lib/resources';
import ResourceView from './ResourceView';
import TeamView from './TeamView';
import PosView from './PosView';
import ChangePasswordModal from './ChangePasswordModal';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: string;
  branding: { primary?: string };
  category_id: string;
}
interface Category { id: string; name: string; config: { modules: string[] } }
interface ModuleRow { key: string; name: string }
type Row = Record<string, unknown>;

const ICONS: Record<string, typeof Package> = { ...MODULE_ICONS, TrendingUp };

export default function WorkspacePage() {
  const { tenantId: paramId } = useParams();
  const { memberships, userId, locale, setLocale, signOut } = useAuth();
  const navigate = useNavigate();
  const t = useT();

  const resolvedId = paramId ?? memberships[0]?.tenant_id;
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [modules, setModules] = useState<ModuleRow[]>([]);
  const [enabledKeys, setEnabledKeys] = useState<string[]>([]);
  const [active, setActive] = useState('dashboard');
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [loading, setLoading] = useState(true);
  const [isOwner, setIsOwner] = useState(false);
  const [pwdModal, setPwdModal] = useState(false);

  // dashboard data
  const [stats, setStats] = useState<{ revenue: number; expenses: number; orders: number; customers: number; products: number; lowStock: number; monthly: { label: string; value: number }[]; recent: Row[] } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    if (!resolvedId) return;
    (async () => {
      setLoading(true);
      const [tnRes, catRes, modRes, tmRes] = await Promise.all([
        supabase.from('tenants').select('*').eq('id', resolvedId).maybeSingle(),
        supabase.from('tenants').select('business_categories(id, name, config)').eq('id', resolvedId).maybeSingle(),
        supabase.from('platform_modules').select('key, name'),
        supabase.from('tenant_modules').select('module_key, enabled').eq('tenant_id', resolvedId),
      ]);
      const tn = tnRes.data as (Tenant & { owner_id?: string }) | null;
      setTenant(tn);
      setIsOwner(tn?.owner_id === userId);
      const cat = (catRes.data as { business_categories: Category } | null)?.business_categories ?? null;
      setCategory(cat);
      setModules((modRes.data as ModuleRow[]) ?? []);
      const overrides = (tmRes.data as { module_key: string; enabled: boolean }[]) ?? [];
      const catModules = cat?.config?.modules ?? [];
      const keys = catModules.filter((k) => overrides.find((o) => o.module_key === k)?.enabled !== false);
      setEnabledKeys(keys);
      setLoading(false);
    })();
  }, [resolvedId, userId]);

  // dashboard stats
  useEffect(() => {
    if (!resolvedId || active !== 'dashboard') return;
    (async () => {
      const [inv, exp, ord, cus, prod] = await Promise.all([
        supabase.from('invoices').select('amount, created_at').eq('tenant_id', resolvedId),
        supabase.from('expenses').select('amount').eq('tenant_id', resolvedId),
        supabase.from('orders').select('id, total, created_at, status, reference').eq('tenant_id', resolvedId).order('created_at', { ascending: false }).limit(8),
        supabase.from('customers').select('id', { count: 'exact', head: true }).eq('tenant_id', resolvedId),
        supabase.from('products').select('id, name, stock, low_stock_threshold').eq('tenant_id', resolvedId),
      ]);
      const invoices = inv.data ?? [];
      const expenseList = exp.data ?? [];
      const revenue = invoices.reduce((s, i) => s + Number(i.amount), 0);
      const expenseTotal = expenseList.reduce((s, e) => s + Number(e.amount), 0);

      const monthly: { label: string; value: number }[] = [];
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = d.toLocaleDateString(locale === 'ar' ? 'ar' : locale === 'en' ? 'en-US' : 'fr-FR', { month: 'short' });
        const value = invoices
          .filter((x) => {
            const c = new Date(x.created_at as string);
            return c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth();
          })
          .reduce((s, x) => s + Number(x.amount), 0);
        monthly.push({ label, value });
      }

      const products = prod.data ?? [];
      setStats({
        revenue,
        expenses: expenseTotal,
        orders: (ord.data ?? []).length,
        customers: cus.count ?? 0,
        products: products.length,
        lowStock: products.filter((p) => p.stock <= p.low_stock_threshold).length,
        monthly,
        recent: (ord.data as Row[]) ?? [],
      });
    })();
  }, [resolvedId, active, locale]);

  const nav = useMemo(() => {
    const items: { key: string; label: string; icon: typeof Package }[] = [
      { key: 'dashboard', label: t('ws.dashboard'), icon: LayoutDashboard },
    ];
    enabledKeys
      .filter((k) => k !== 'dashboard' && k !== 'settings' && (k !== 'employees' || isOwner))
      .forEach((k) => {
        const mod = modules.find((m) => m.key === k);
        if (mod) items.push({ key: k, label: mod.name, icon: ICONS[k] ?? Package });
      });
    if (isOwner) {
      items.push({ key: 'employees', label: 'Employés', icon: UserPlus });
    }
    return items;
  }, [enabledKeys, modules, t, isOwner]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 dark:bg-slate-950">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    );
  }
  if (!tenant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 dark:bg-slate-950">
        <p className="text-slate-500">Espace introuvable.</p>
      </div>
    );
  }

  const primary = tenant.branding?.primary ?? '#2563eb';
  const isRtl = locale === 'ar';

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-slate-100 dark:bg-slate-950">
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white"
              style={{ backgroundColor: primary }}
            >
              {tenant.name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{tenant.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{category?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {memberships.length > 1 && (
              <select
                onChange={(e) => navigate(`/ws/${e.target.value}`)}
                value={resolvedId}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {memberships.map((m) => (
                  <option key={m.tenant_id} value={m.tenant_id}>Espace {m.tenant_id.slice(0, 6)}</option>
                ))}
              </select>
            )}
            <button onClick={() => setLocale(locale === 'fr' ? 'en' : locale === 'en' ? 'ar' : 'fr')} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <Languages className="h-4 w-4" />
            </button>
            <button onClick={() => setPwdModal(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Mon compte">
              <KeyRound className="h-4 w-4" />
            </button>
            <button onClick={() => setDark(!dark)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button onClick={signOut} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6">
        {/* sidebar */}
        <aside className="hidden w-52 shrink-0 md:block">
          <nav className="sticky top-20 space-y-1">
            {nav.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setActive(key)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active === key
                    ? 'text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
                style={active === key ? { backgroundColor: primary } : undefined}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          {/* mobile nav */}
          <div className="mb-4 flex gap-1 overflow-x-auto md:hidden">
            {nav.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setActive(key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                  active === key ? 'text-white' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                }`}
                style={active === key ? { backgroundColor: primary } : undefined}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {active === 'dashboard' && stats && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard label={t('ws.revenue')} value={formatMoney(stats.revenue, locale)} icon={<TrendingUp className="h-5 w-5" />} accent="text-emerald-600 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300" />
                <StatCard label={t('ws.expenses')} value={formatMoney(stats.expenses, locale)} icon={<Wallet className="h-5 w-5" />} accent="text-amber-600 bg-amber-50 dark:bg-amber-950 dark:text-amber-300" />
                <StatCard label={t('ws.profit')} value={formatMoney(stats.revenue - stats.expenses, locale)} icon={<BarChart3 className="h-5 w-5" />} accent="text-blue-600 bg-blue-50 dark:bg-blue-950 dark:text-blue-300" />
                <StatCard label={t('ws.orders')} value={String(stats.orders)} icon={<ClipboardList className="h-5 w-5" />} accent="text-violet-600 bg-violet-50 dark:bg-violet-950 dark:text-violet-300" />
              </div>

              {stats.lowStock > 0 && enabledKeys.includes('products') && (
                <Card className="mt-4 border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4" />
                    <p className="text-sm font-medium">{stats.lowStock} produit(s) en stock faible</p>
                  </div>
                </Card>
              )}

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">{t('ws.revenue')} — 6 {locale === 'en' ? 'months' : 'mois'}</h3>
                  <BarChart data={stats.monthly} formatValue={(v) => formatMoney(v, locale)} />
                </Card>
                <Card>
                  <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Dernières commandes</h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stats.recent.map((o) => (
                      <div key={String(o.id)} className="flex items-center justify-between px-5 py-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-white">{String(o.reference ?? '—')}</p>
                          <p className="text-xs text-slate-400">{new Date(String(o.created_at)).toLocaleDateString()}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{Number(o.total).toFixed(2)}</span>
                          <Badge tone={statusTone(String(o.status))}>{String(o.status)}</Badge>
                        </div>
                      </div>
                    ))}
                    {stats.recent.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-400">{t('ws.none')}</p>}
                  </div>
                </Card>
              </div>
            </>
          )}

          {active !== 'dashboard' && active === 'employees' && isOwner && resolvedId && (
            <TeamView tenantId={resolvedId} />
          )}

          {active !== 'dashboard' && active === 'pos' && resolvedId && (
            <PosView tenantId={resolvedId} isOwner={isOwner} />
          )}

          {active !== 'dashboard' && active !== 'employees' && active !== 'pos' && RESOURCES[active] && (
            <ResourceView tenantId={resolvedId} resource={RESOURCES[active]} reloadToken={0} />
          )}
        </main>
      </div>

      <ChangePasswordModal open={pwdModal} onClose={() => setPwdModal(false)} />
    </div>
  );
}
