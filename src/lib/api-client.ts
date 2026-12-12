/* Les lignes CRUD sont dynamiques, comme dans l’ancien client Supabase; ce fichier est l’adaptateur non typé. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type ApiError = { message: string; status?: number };
type ApiResult<T = any> = { data: T | null; error: ApiError | null; count: number | null };
type AuthUser = { id: string; email: string; user_metadata?: Record<string, unknown> };
type AuthSession = { access_token: string; expires_at?: number; user: AuthUser };
type Filter = { column: string; operator: 'eq' | 'in'; value: unknown };
type QueryPayload = {
  table: string;
  operation: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
  columns: string;
  returning: boolean;
  filters: Filter[];
  order?: { column: string; ascending: boolean };
  limit?: number;
  count?: 'exact';
  head?: boolean;
  single?: boolean;
  maybeSingle?: boolean;
  payload?: unknown;
};

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
const SESSION_KEY = 'omnibiz.session';
const listeners = new Set<(event: string, session: AuthSession | null) => void>();

function readSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (!session.access_token || !session.user?.id) return null;
    if (session.expires_at && session.expires_at < Math.floor(Date.now() / 1000)) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

function emitAuth(event: string, session: AuthSession | null) {
  listeners.forEach((listener) => listener(event, session));
}

function storeSession(session: AuthSession | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
  emitAuth(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
}

async function request(path: string, init: RequestInit = {}): Promise<{ body: any; error: ApiError | null }> {
  const session = readSession();
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);

  try {
    const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && session) storeSession(null);
      return { body, error: { message: String(body.error || `Erreur ${response.status}`), status: response.status } };
    }
    return { body, error: null };
  } catch {
    return { body: null, error: { message: 'Impossible de joindre le serveur Omnibiz.' } };
  }
}

export const API_ENDPOINT = API_BASE;
/** Appel authentifié d'une route API dédiée (ex. /pos/checkout). */
export { request as apiRequest };
export const getAccessToken = () => readSession()?.access_token ?? null;

class QueryBuilder implements PromiseLike<ApiResult> {
  private payload: QueryPayload;
  private resultPromise?: Promise<ApiResult>;

  constructor(table: string) {
    this.payload = {
      table,
      operation: 'select',
      columns: '*',
      returning: false,
      filters: [],
    };
  }

  select(columns = '*', options?: { count?: 'exact'; head?: boolean }) {
    this.payload.columns = columns;
    this.payload.returning = true;
    if (options?.count) this.payload.count = options.count;
    if (options?.head) this.payload.head = true;
    return this;
  }

  insert(payload: unknown) {
    this.payload.operation = 'insert';
    this.payload.payload = payload;
    return this;
  }

  upsert(payload: unknown, _options?: { onConflict?: string }) {
    void _options;
    this.payload.operation = 'upsert';
    this.payload.payload = payload;
    return this;
  }

  update(payload: unknown) {
    this.payload.operation = 'update';
    this.payload.payload = payload;
    return this;
  }

  delete() {
    this.payload.operation = 'delete';
    return this;
  }

  eq(column: string, value: unknown) {
    this.payload.filters.push({ column, operator: 'eq', value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.payload.filters.push({ column, operator: 'in', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.payload.order = { column, ascending: options?.ascending ?? true };
    return this;
  }

  limit(value: number) {
    this.payload.limit = Math.max(0, Math.floor(value));
    return this;
  }

  single() {
    this.payload.single = true;
    this.payload.maybeSingle = false;
    return this;
  }

  maybeSingle() {
    this.payload.maybeSingle = true;
    this.payload.single = false;
    return this;
  }

  private async execute(): Promise<ApiResult> {
    if (!this.resultPromise) {
      this.resultPromise = request('/query', {
        method: 'POST',
        body: JSON.stringify(this.payload),
      }).then(({ body, error }) => ({
        data: error ? null : (body?.data ?? null),
        error,
        count: error ? null : (body?.count ?? null),
      }));
    }
    return this.resultPromise;
  }

  then<TResult1 = ApiResult, TResult2 = never>(
    onfulfilled?: ((value: ApiResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
}

async function authRequest(path: string, body?: unknown) {
  return request(path, {
    method: 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const apiClient = {
  from: (table: string) => new QueryBuilder(table),
  auth: {
    async getSession(): Promise<{ data: { session: AuthSession | null }; error: null }> {
      return { data: { session: readSession() }, error: null };
    },
    onAuthStateChange(callback: (event: string, session: AuthSession | null) => void) {
      listeners.add(callback);
      queueMicrotask(() => callback('INITIAL_SESSION', readSession()));
      return { data: { subscription: { unsubscribe: () => { listeners.delete(callback); } } } };
    },
    async signUp(args: { email: string; password: string; options?: { data?: Record<string, unknown> } }) {
      const { body, error } = await authRequest('/auth/signup', {
        email: args.email,
        password: args.password,
        full_name: args.options?.data?.full_name ?? '',
        locale: args.options?.data?.locale ?? 'fr',
      });
      if (error) return { data: { user: null, session: null }, error };
      const session = body.session as AuthSession;
      storeSession(session);
      return { data: { user: session.user, session }, error: null };
    },
    async signInWithPassword(args: { email: string; password: string }) {
      const { body, error } = await authRequest('/auth/signin', args);
      if (error) return { data: { user: null, session: null }, error };
      const session = body.session as AuthSession;
      storeSession(session);
      return { data: { user: session.user, session }, error: null };
    },
    async signOut() {
      await authRequest('/auth/signout');
      storeSession(null);
      return { error: null };
    },
    async updateUser(args: { password: string }) {
      const { body, error } = await authRequest('/auth/password', args);
      return { data: error ? null : body, error };
    },
  },
  async rpc(name: string) {
    if (name !== 'bootstrap_super_admin') {
      return { data: null, error: { message: `Procédure inconnue : ${name}` } };
    }
    const { body, error } = await authRequest('/auth/bootstrap-super-admin');
    return { data: error ? null : body?.data ?? null, error };
  },
};
