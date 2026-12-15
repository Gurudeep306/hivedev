// "Continue with GitHub": the OAuth web flow with a GitHub OAuth app the owner registers (free). The secret is sealed
// with the instance key. Only the verified primary email is used. Tests answer GitHub's calls with FakeGitHub.
import type { Hive } from '../app.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

type Stored = { clientId: string; sealed: string; updatedAt: number };
const KEY = 'github.signin';
const AAD = 'github-signin';
const sealKey = (hive: Pick<Hive, 'instanceKey'>) => deriveKey(hive.instanceKey, AAD);

export type GitHubUser = { sub: string; login: string; name: string; email: string | null; emailVerified: boolean; hd: null };

export const githubRedirect = (hive: Pick<Hive, 'config'>) => `${hive.config.origin}/api/auth/github/callback`;
export function githubClient(hive: Pick<Hive, 'db'>) {
  const s = getSetting<Stored>(hive.db, KEY);
  return s ? { clientId: s.clientId, updatedAt: s.updatedAt } : null;
}
export function saveGithubClient(hive: Pick<Hive, 'db' | 'instanceKey'>, clientId: string, clientSecret: string) {
  setSetting(hive.db, KEY, { clientId, sealed: seal(sealKey(hive), Buffer.from(clientSecret), AAD).toString('base64'), updatedAt: Date.now() } satisfies Stored);
}
export const forgetGithubClient = (hive: Pick<Hive, 'db'>) => deleteSetting(hive.db, KEY);
function secret(hive: Pick<Hive, 'db' | 'instanceKey'>) {
  const s = getSetting<Stored>(hive.db, KEY);
  if (!s) throw new HttpError(409, 'no_github', 'GitHub sign-in isn’t set up on this Hive yet.');
  return { clientId: s.clientId, clientSecret: open(sealKey(hive), Buffer.from(s.sealed, 'base64'), AAD).toString('utf8') };
}

export function githubAuthUrl(hive: Pick<Hive, 'db' | 'config'>, state: string) {
  const c = githubClient(hive);
  if (!c) throw new HttpError(409, 'no_github', 'GitHub sign-in isn’t set up on this Hive yet.');
  const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: githubRedirect(hive), scope: 'read:user user:email', state, allow_signup: 'true' });
  return `${hive.config.githubWeb}/login/oauth/authorize?${q}`;
}

/** Swaps the code for a token, then asks GitHub who signed in and for their verified primary email. */
export async function githubUser(hive: Pick<Hive, 'db' | 'config' | 'instanceKey' | 'fetch'>, code: string): Promise<GitHubUser> {
  const { clientId, clientSecret } = secret(hive);
  const res = await hive.fetch(`${hive.config.githubWeb}/login/oauth/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: githubRedirect(hive) }),
  });
  const tok = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !tok.access_token) throw new Error(`GitHub token: ${tok.error ?? res.status}`);
  const h = { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Hive' };
  const me = (await (await hive.fetch(`${hive.config.githubApi}/user`, { headers: h })).json()) as { id?: number; login?: string; name?: string | null };
  if (!me.id || !me.login) throw new Error('GitHub user: no id');
  const emails = (await (await hive.fetch(`${hive.config.githubApi}/user/emails`, { headers: h })).json().catch(() => [])) as { email: string; primary: boolean; verified: boolean }[];
  const main = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified) : undefined;
  return { sub: String(me.id), login: me.login, name: (me.name || me.login).slice(0, 60), email: main?.email ?? null, emailVerified: !!main, hd: null };
}
