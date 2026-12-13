// The signed-in person, and sign-in / sign-out (src/users.js on the server).

export interface Me {
  username: string
  role: 'owner' | 'admin' | 'user'
  mayHive: boolean
}

export interface AccountState {
  user: Me | null
  /** No one has an account yet: the first person to register becomes the owner. */
  setup: boolean
  /** New people may register (HIVE_SIGNUP is not "closed"). */
  signup: boolean
}

async function send(path: string, body?: unknown): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({ ok: false, error: `The server answered ${r.status}` }))
  return r.ok ? data : { ...data, ok: false, error: data?.error || `The server answered ${r.status}` }
}

export async function loadAccount(): Promise<AccountState> {
  const d = await send('/api/user/me')
  if (!d.ok) throw new Error(d.error || 'Could not reach Hive')
  return { user: (d.user as Me | null) ?? null, setup: !!d.setup, signup: d.signup !== false }
}

export const signIn = (username: string, password: string) => send('/api/user/login', { username, password })
export const register = (username: string, password: string) => send('/api/user/register', { username, password })
export const signOut = () => send('/api/user/logout', {})
