// "Continue with Google": OpenID Connect code flow with PKCE. The owner pastes a free Google OAuth client in
// Settings → Sign-in; its secret is sealed with the instance key. Tests answer Google's calls through hive.fetch.
import { createHash } from 'node:crypto';
import type { Hive } from '../app.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

export const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
export const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

type Stored = { clientId: string; sealed: string; updatedAt: number };
const KEY = 'google.oauth';
const AAD = 'google-oauth';
const sealKey = (hive: Pick<Hive, 'instanceKey'>) => deriveKey(hive.instanceKey, AAD);

export const googleRedirect = (hive: Pick<Hive, 'config'>) => `${hive.config.origin}/api/auth/google/callback`;
export function googleClient(hive: Pick<Hive, 'db'>) {
  const s = getSetting<Stored>(hive.db, KEY);
  return s ? { clientId: s.clientId, updatedAt: s.updatedAt } : null;
}
export function saveGoogleClient(hive: Pick<Hive, 'db' | 'instanceKey'>, clientId: string, clientSecret: string) {
  setSetting(hive.db, KEY, { clientId, sealed: seal(sealKey(hive), Buffer.from(clientSecret), AAD).toString('base64'), updatedAt: Date.now() } satisfies Stored);
}
export const forgetGoogleClient = (hive: Pick<Hive, 'db'>) => deleteSetting(hive.db, KEY);
function secret(hive: Pick<Hive, 'db' | 'instanceKey'>) {
  const s = getSetting<Stored>(hive.db, KEY);
  if (!s) throw new HttpError(409, 'no_google', 'Google sign-in isn’t set up on this Hive yet.');
  return { clientId: s.clientId, clientSecret: open(sealKey(hive), Buffer.from(s.sealed, 'base64'), AAD).toString('utf8') };
}

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

export function googleAuthUrl(hive: Pick<Hive, 'db' | 'config'>, state: string, verifier: string, opts: { hd?: string | null; hint?: string } = {}) {
  const c = googleClient(hive);
  if (!c) throw new HttpError(409, 'no_google', 'Google sign-in isn’t set up on this Hive yet.');
  const q = new URLSearchParams({
    client_id: c.clientId, redirect_uri: googleRedirect(hive), response_type: 'code', scope: 'openid email profile',
    state, code_challenge: pkceChallenge(verifier), code_challenge_method: 'S256', prompt: 'select_account',
  });
  if (opts.hd) q.set('hd', opts.hd); // a hint only: the domain is checked again on the way back
  return `${GOOGLE_AUTH}?${q}`;
}

export type GoogleUser = { sub: string; email: string | null; emailVerified: boolean; name: string; hd: string | null; picture: string | null };

/** Swaps the code for tokens, then asks Google who signed in. */
export async function googleUser(hive: Pick<Hive, 'db' | 'config' | 'instanceKey' | 'fetch'>, code: string, verifier: string): Promise<GoogleUser> {
  const { clientId, clientSecret } = secret(hive);
  const res = await hive.fetch(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: googleRedirect(hive), grant_type: 'authorization_code', code_verifier: verifier }).toString(),
  });
  const t = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || typeof t.access_token !== 'string') throw new HttpError(502, 'google', `Google didn’t sign you in (${String(t.error ?? res.status).slice(0, 80)}).`);
  const ui = await hive.fetch(GOOGLE_USERINFO, { headers: { Authorization: `Bearer ${t.access_token}`, Accept: 'application/json' } });
  const u = await ui.json().catch(() => ({})) as Record<string, unknown>;
  if (!ui.ok || typeof u.sub !== 'string' || !u.sub) throw new HttpError(502, 'google', 'Google didn’t say who you are.');
  const email = typeof u.email === 'string' ? u.email.toLowerCase() : null;
  return {
    sub: u.sub, email, emailVerified: u.email_verified === true || u.email_verified === 'true',
    name: typeof u.name === 'string' && u.name.trim() ? u.name.trim().slice(0, 60) : (email?.split('@')[0] ?? 'Google user'),
    hd: typeof u.hd === 'string' ? u.hd.toLowerCase() : null, picture: typeof u.picture === 'string' ? u.picture : null,
  };
}

/** Free mail services: a team can't limit Google sign-in to these, or anyone could join. */
export const PUBLIC_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.co.in', 'ymail.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.net', 'mail.com',
  'zoho.com', 'zohomail.in', 'yandex.com', 'yandex.ru', 'rediffmail.com', 'tutanota.com', 'fastmail.com', 'hey.com', 'qq.com', '163.com',
]);

/** A free username from an email or a name: "asha.k@x.com" → "asha.k", then asha.k2, asha.k3… */
export function freeUsername(taken: (u: string) => boolean, seed: string) {
  let base = seed.toLowerCase().split('@')[0]!.replace(/[^a-z0-9_.-]/g, '').replace(/^[^a-z0-9]+/, '').slice(0, 28);
  if (base.length < 2) base = `user${base}`;
  if (!taken(base)) return base;
  for (let i = 2; i < 10_000; i++) if (!taken(`${base}${i}`)) return `${base}${i}`;
  throw new HttpError(409, 'username', 'Couldn’t pick a username. Sign up with a username instead.');
}
