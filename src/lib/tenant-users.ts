import { API_ENDPOINT, getAccessToken } from './api-client';

export interface AddMemberArgs {
  tenant_id: string;
  email: string;
  password?: string;
  full_name?: string;
  role?: string;
}

export async function callTenantUsers(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const token = getAccessToken();
  if (!token) return { ok: false, error: 'Session expirée. Reconnectez-vous.' };

  try {
    const response = await fetch(`${API_ENDPOINT}/tenant-users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, error: json.error ?? `Erreur ${response.status}` };
    return { ok: json.ok !== false, error: json.error };
  } catch {
    return { ok: false, error: 'Impossible de joindre le service des comptes.' };
  }
}
