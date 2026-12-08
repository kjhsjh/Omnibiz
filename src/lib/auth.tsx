import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiClient } from './api-client';

export type Locale = 'fr' | 'ar' | 'en';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  locale: Locale;
  is_super_admin: boolean;
}

export interface TenantMembership {
  tenant_id: string;
  role_key: string;
  role_name: string;
  permissions: string[];
}

interface AuthContextValue {
  loading: boolean;
  profile: Profile | null;
  userId: string | null;
  memberships: TenantMembership[];
  isSuperAdmin: boolean;
  locale: Locale;
  setLocale: (l: Locale) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  loading: true,
  profile: null,
  userId: null,
  memberships: [],
  isSuperAdmin: false,
  locale: 'fr',
  setLocale: () => {},
  refresh: async () => {},
  signOut: async () => {},
});


const ROLE_NAME: Record<string, string> = {
  super_admin: 'Super Admin',
  owner: 'Propriétaire',
  manager: 'Directeur',
  accountant: 'Comptable',
  sales: 'Responsable ventes',
  employee: 'Employé',
  teacher: 'Enseignant',
  student: 'Élève',
  customer: 'Client',
};

async function loadState(): Promise<{
  profile: Profile | null;
  memberships: TenantMembership[];
}> {
  const { data: sessionData } = await apiClient.auth.getSession();
  const uid = sessionData.session?.user.id;
  if (!uid) return { profile: null, memberships: [] };

  const { data: profile } = await apiClient
    .from('profiles')
    .select('id, full_name, email, locale, is_super_admin')
    .eq('id', uid)
    .maybeSingle();

  const { data: tus } = await apiClient
    .from('tenant_users')
    .select('tenant_id, role_id, roles(key, name, permissions)')
    .eq('user_id', uid)
    .eq('status', 'active');

  const membershipRows = (tus ?? []) as Array<{
    tenant_id: string;
    roles?: { key?: string; name?: string; permissions?: unknown[] } | Array<{ key?: string; name?: string; permissions?: unknown[] }> | null;
  }>;
  const memberships: TenantMembership[] = membershipRows.map((tu) => {
    const role = Array.isArray(tu.roles) ? tu.roles[0] : tu.roles;
    return {
      tenant_id: tu.tenant_id,
      role_key: role?.key ?? 'employee',
      role_name: role?.name ?? ROLE_NAME[role?.key ?? ''] ?? 'Membre',
      permissions: Array.isArray(role?.permissions)
        ? role.permissions.filter((permission): permission is string => typeof permission === 'string')
        : [],
    };
  });

  return { profile: (profile as Profile) ?? null, memberships };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [locale, setLocaleState] = useState<Locale>('fr');

  const refresh = useCallback(async () => {
    const { profile: p, memberships: m } = await loadState();
    setProfile(p);
    setMemberships(m);
    setUserId(p?.id ?? null);
    if (p?.locale) setLocaleState(p.locale as Locale);
    else setLocaleState('fr');
  }, []);

  useEffect(() => {
    void (async () => {
      await refresh();
      setLoading(false);
    })();

    const { data } = apiClient.auth.onAuthStateChange(() => {
      void refresh();
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const setLocale = (l: Locale) => {
    setLocaleState(l);
    if (userId) {
      apiClient.from('profiles').update({ locale: l }).eq('id', userId).then(() => {});
    }
  };

  const signOut = async () => {
    await apiClient.auth.signOut();
    setProfile(null);
    setMemberships([]);
    setUserId(null);
  };

  return (
    <AuthContext.Provider
      value={{
        loading,
        profile,
        userId,
        memberships,
        isSuperAdmin: profile?.is_super_admin ?? false,
        locale,
        setLocale,
        refresh,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export { ROLE_NAME };
