// Each person's own GitHub account, connected through Hive's GitHub App (a user-to-server token).
// Copilot's cloud agent only works for people, so Copilot-led runs act as you. The token is sealed with the
// instance key, refreshed when it runs out, and never leaves the server.
import type { Hive } from '../app.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';
import { appRecord, appSecrets } from './client.js';

type Stored = { login: string; sealed: string; connectedAt: number };
type Tokens = { access: string; accessExp: number | null; refresh: string | null; refreshExp: number | null };
const KEY = (userId: string) => `github.user.${userId}`;
const AAD = 'github-user';
const sealKey = (hive: Hive) => deriveKey(hive.instanceKey, AAD);

export function githubAccount(hive: Hive, userId: string) {
  const s = getSetting<Stored>(hive.db, KEY(userId));
  return s ? { login: s.login, connectedAt: s.connectedAt } : null;
}
export const forgetGithub = (hive: Hive, userId: string) => deleteSetting(hive.db, KEY(userId));

function save(hive: Hive, userId: string, login: string, t: Tokens, connectedAt = Date.now()) {
  setSetting(hive.db, KEY(userId), { login, connectedAt, sealed: seal(sealKey(hive), Buffer.from(JSON.stringify(t)), AAD).toString('base64') } satisfies Stored);
}

/** Exchanges a code (or a refresh token) at github.com for user-to-server tokens. */
async function exchange(hive: Hive, grant: { code: string } | { refresh_token: string }): Promise<Tokens> {
  const app = appRecord(hive);
  if (!app) throw new HttpError(409, 'no_github', 'Connect the GitHub App first (Control room → GitHub).');
  const res = await hive.fetch(`${hive.config.githubWeb}/login/oauth/access_token`, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'hive-server' },
    body: JSON.stringify({ client_id: app.clientId, client_secret: appSecrets(hive, app).clientSecret, ...('code' in grant ? { code: grant.code } : { grant_type: 'refresh_token', refresh_token: grant.refresh_token }) }),
  });
  const j = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || typeof j.access_token !== 'string') throw new HttpError(502, 'github_user', `GitHub didn't sign you in: ${String(j.error_description ?? j.error ?? res.status).slice(0, 200)}`);
  const now = Date.now();
  return {
    access: j.access_token, accessExp: typeof j.expires_in === 'number' ? now + j.expires_in * 1000 : null,
    refresh: typeof j.refresh_token === 'string' ? j.refresh_token : null, refreshExp: typeof j.refresh_token_expires_in === 'number' ? now + j.refresh_token_expires_in * 1000 : null,
  };
}

export async function connectGithub(hive: Hive, userId: string, code: string) {
  const t = await exchange(hive, { code });
  const res = await hive.fetch(`${hive.config.githubApi}/user`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hive-server', Authorization: `token ${t.access}` } });
  const u = await res.json().catch(() => ({})) as { login?: string };
  if (!res.ok || !u.login) throw new HttpError(502, 'github_user', 'GitHub didn’t say who you are.');
  save(hive, userId, u.login, t);
  return u.login;
}

/** A working token for this person, refreshed when it's within 5 minutes of running out. */
export async function userToken(hive: Hive, userId: string): Promise<string> {
  const s = getSetting<Stored>(hive.db, KEY(userId));
  if (!s) throw new HttpError(409, 'no_github_user', 'Connect your GitHub account first (Settings → GitHub account).');
  const t = JSON.parse(open(sealKey(hive), Buffer.from(s.sealed, 'base64'), AAD).toString('utf8')) as Tokens;
  if (!t.accessExp || t.accessExp - Date.now() > 5 * 60_000) return t.access;
  if (!t.refresh || (t.refreshExp && t.refreshExp < Date.now())) throw new HttpError(409, 'no_github_user', 'Your GitHub sign-in ran out. Connect your GitHub account again (Settings → GitHub account).');
  const fresh = await exchange(hive, { refresh_token: t.refresh });
  save(hive, userId, s.login, fresh, s.connectedAt);
  return fresh.access;
}
