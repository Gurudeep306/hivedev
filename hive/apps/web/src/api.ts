export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public issues?: { path: string; message: string }[]) { super(message); }
}

type StepUpHandler = () => Promise<boolean>;
let stepUpHandler: StepUpHandler | null = null;
/** The app shell registers a dialog that asks for a passkey (or password) when the server wants a fresh check. */
export const onStepUp = (h: StepUpHandler | null) => { stepUpHandler = h; };

export async function api<T = any>(method: string, url: string, body?: unknown, retry = true): Promise<T> {
  // The static demo answers from recorded data. Written inline so normal builds drop it and its data entirely.
  if (import.meta.env.VITE_DEMO === '1') return (await import('./demo/replay')).replay<T>(method, url);
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { 'x-hive': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (res.ok) return data as T;
  const err = new ApiError(res.status, data?.error ?? 'error', data?.message ?? 'Something went wrong.', data?.issues);
  if (err.code === 'step_up_required' && retry && stepUpHandler && (await stepUpHandler())) return api<T>(method, url, body, false);
  throw err;
}
export const get = <T = any>(u: string) => api<T>('GET', u);
export const post = <T = any>(u: string, b: unknown = {}) => api<T>('POST', u, b);
export const patch = <T = any>(u: string, b: unknown = {}) => api<T>('PATCH', u, b);
export const put = <T = any>(u: string, b: unknown = {}) => api<T>('PUT', u, b);
export const del = <T = any>(u: string) => api<T>('DELETE', u);

export type Me = { user: { id: string; username: string; displayName: string; role: 'owner' | 'admin' | 'member' | 'viewer'; theme: string; email: string | null; timeZone: string | null }; passkeys: number; oldPasskeys?: number; site?: string; hasPassword: boolean; recoveryCodesLeft: number; stepUpUntil: number | null };
export const fieldError = (e: unknown, field: string) => e instanceof ApiError ? e.issues?.find((i) => i.path === field)?.message : undefined;
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** For plain links (downloads) that need a fresh check: ask first, then the link works for 10 minutes. */
export async function ensureStepUp() {
  const me = await get<Me>('/api/auth/me');
  if (me.stepUpUntil && me.stepUpUntil - Date.now() > 30_000) return true;
  return stepUpHandler ? stepUpHandler() : false;
}
