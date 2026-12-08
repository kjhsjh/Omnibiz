import { supabase } from './supabase';

export interface AddMemberArgs {
  tenant_id: string;
  email: string;
  password?: string;
  full_name?: string;
  role?: string;
}

export async function callTenantUsers(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/tenant-users`;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token ?? '';

  if (!token) return { ok: false, error: 'Session expirée. Reconnectez-vous.' };

  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, error: json.error ?? `Erreur ${response.status}` };
    }
    return { ok: json.ok !== false, error: json.error };
  } catch {
    return { ok: false, error: 'Impossible de joindre le service des comptes.' };
  }
}
