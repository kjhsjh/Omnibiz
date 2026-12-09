const API_BASE = import.meta.env.VITE_API_URL ?? '';
const SESSION_KEY = 'omnibiz.intranet.session';

type ApiError = { message: string } | null;
type Result<T> = { data: T; error: ApiError; count?: number | null };
type RowData = any;
type AuthUser = { id: string; email: string; full_name: string; locale: string; is_super_admin: boolean };
export type LocalSession = { access_token: string; expires_at?: string; user: AuthUser };

type AuthListener = (event: string, session: LocalSession | null) => void;

function token(): string {
  return localStorage.getItem(SESSION_KEY) ?? '';
}

function storeSession(session: LocalSession | null): void {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

function readStoredSession(): LocalSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) as LocalSession : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<{ data: T | null; error: ApiError; status: number }> {
  try {
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    const accessToken = token();
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
    const body = await response.json().catch(() => ({})) as { data?: T; error?: string };
    if (!response.ok) return { data: null, error: { message: body.error ?? 'Opération impossible.' }, status: response.status };
    return { data: body.data ?? null, error: null, status: response.status };
  } catch {
    return { data: null, error: { message: 'Serveur intranet inaccessible.' }, status: 0 };
  }
}

class QueryBuilder<T = RowData> implements PromiseLike<Result<RowData[]>> {
  private method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET';
  private selection = '*';
  private filters: { field: string; value: unknown }[] = [];
  private orderBy: string | undefined;
  private maxRows: number | undefined;
  private offsetValue: number | undefined;
  private headOnly = false;
  private singleMode: 'single' | 'maybeSingle' | null = null;
  private body: Record<string, unknown> = {};

  constructor(private readonly table: string) {}

  select(selection = '*', options?: { count?: 'exact'; head?: boolean }): this {
    this.selection = selection;
    this.headOnly = options?.head === true;
    if (options?.count === 'exact') this.body.count = 'exact';
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.method = 'POST';
    this.body.values = values;
    return this;
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }): this {
    this.method = 'POST';
    this.body.values = values;
    this.body.upsert = true;
    if (options?.onConflict) this.body.onConflict = options.onConflict;
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.method = 'PATCH';
    this.body.values = values;
    return this;
  }

  delete(): this {
    this.method = 'DELETE';
    return this;
  }

  eq(field: string, value: unknown): this {
    this.filters.push({ field, value });
    return this;
  }

  order(field: string, options?: { ascending?: boolean }): this {
    this.orderBy = `${field}.${options?.ascending === false ? 'desc' : 'asc'}`;
    return this;
  }

  limit(value: number): this {
    this.maxRows = value;
    return this;
  }

  range(from: number, to: number): this {
    this.offsetValue = from;
    this.maxRows = to - from + 1;
    return this;
  }

  single(): Promise<Result<RowData>> {
    this.singleMode = 'single';
    return this.execute() as Promise<Result<RowData>>;
  }

  maybeSingle(): Promise<Result<RowData | null>> {
    this.singleMode = 'maybeSingle';
    return this.execute() as Promise<Result<RowData | null>>;
  }

  then<TResult1 = Result<RowData[]>, TResult2 = never>(
    onfulfilled?: ((value: Result<RowData[]>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<Result<RowData[]>> {
    const params = new URLSearchParams();
    if (this.method === 'GET') {
      params.set('select', this.selection);
      params.set('filters', JSON.stringify(this.filters));
      if (this.orderBy) params.set('order', this.orderBy);
      if (this.maxRows !== undefined) params.set('limit', String(this.maxRows));
      if (this.offsetValue !== undefined) params.set('offset', String(this.offsetValue));
      if (this.headOnly) params.set('head', 'true');
    } else {
      this.body.filters = Object.fromEntries(this.filters.map((filter) => [filter.field, filter.value]));
      if (this.selection !== '*') this.body.select = this.selection;
    }
    const path = `/api/data/${encodeURIComponent(this.table)}${this.method === 'GET' ? `?${params.toString()}` : ''}`;
    const response = await request<T[] | null>(path, {
      method: this.method,
      body: this.method === 'GET' ? undefined : JSON.stringify(this.body),
    });
    if (response.error) return { data: null, error: response.error, count: null };
    let data: RowData[] | RowData | null = response.data;
    if (this.headOnly) data = null;
    if (this.singleMode) {
      const list = Array.isArray(data) ? data : [];
      if (list.length === 0 && this.singleMode === 'maybeSingle') return { data: null, error: null, count: response.data ? list.length : null };
      if (list.length !== 1) return { data: null, error: { message: 'Résultat introuvable ou multiple.' }, count: list.length };
      data = list[0] as RowData;
    }
    return { data, error: null, count: (response as unknown as { count?: number }).count ?? null };
  }
}

const listeners = new Set<AuthListener>();

async function authenticate(path: string, body: Record<string, unknown>): Promise<{ data: { user: AuthUser; session: LocalSession } | null; error: ApiError }> {
  const response = await request<{ user: AuthUser; session: LocalSession }>(path, { method: 'POST', body: JSON.stringify(body) });
  if (!response.error && response.data?.session) {
    storeSession(response.data.session);
    listeners.forEach((listener) => listener('SIGNED_IN', response.data?.session ?? null));
  }
  return { data: response.data, error: response.error };
}

export const supabase = {
  from<T = RowData>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(table);
  },
  rpc(name: string): Promise<{ data: null; error: ApiError }> {
    return request<null>(`/api/auth/${name}`, { method: 'POST', body: JSON.stringify({}) }).then(({ data, error }) => ({ data, error }));
  },
  auth: {
    async getSession(): Promise<{ data: { session: LocalSession | null }; error: ApiError }> {
      const stored = readStoredSession();
      if (!stored) return { data: { session: null }, error: null };
      const response = await request<{ session: LocalSession | null }>('/api/auth/session');
      if (response.error || !response.data?.session) {
        storeSession(null);
        return { data: { session: null }, error: response.error };
      }
      storeSession(response.data.session);
      return { data: response.data, error: null };
    },
    async signUp(credentials: { email: string; password: string }): Promise<{ data: { user: AuthUser | null; session: LocalSession | null }; error: ApiError }> {
      const result = await authenticate('/api/auth/signup', credentials);
      return { data: { user: result.data?.user ?? null, session: result.data?.session ?? null }, error: result.error };
    },
    async signInWithPassword(credentials: { email: string; password: string }): Promise<{ data: { user: AuthUser | null; session: LocalSession | null }; error: ApiError }> {
      const result = await authenticate('/api/auth/signin', credentials);
      return { data: { user: result.data?.user ?? null, session: result.data?.session ?? null }, error: result.error };
    },
    async signOut(): Promise<{ error: ApiError }> {
      await request('/api/auth/signout', { method: 'POST', body: JSON.stringify({}) });
      storeSession(null);
      listeners.forEach((listener) => listener('SIGNED_OUT', null));
      return { error: null };
    },
    async updateUser(values: { password?: string }): Promise<{ data: { user: AuthUser | null }; error: ApiError }> {
      const response = await request<{ user: AuthUser }>('/api/auth/password', { method: 'PATCH', body: JSON.stringify(values) });
      return { data: { user: response.data?.user ?? null }, error: response.error };
    },
    onAuthStateChange(listener: AuthListener): { data: { subscription: { unsubscribe: () => void } } } {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    },
  },
  functions: {
    async invoke<T = Record<string, unknown>>(name: string, options: { body: Record<string, unknown> }): Promise<{ data: T | null; error: ApiError }> {
      const response = await request<T>(`/api/${name}`, { method: 'POST', body: JSON.stringify(options.body) });
      return { data: response.data, error: response.error };
    },
  },
};
