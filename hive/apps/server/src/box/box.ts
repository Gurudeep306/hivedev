// Your hidden cloud box: a GitHub Codespace in your own GitHub account, with the Bridge and the official
// Claude Code and Codex programs on it. It runs your plan accounts with your laptop off and sleeps when idle.
// Hive holds only a GitHub token with the `codespace` scope (sealed), never a plan login: those stay on the box.
import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { bridges, challenges } from '../db/schema.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { sha256 } from '../lib/ids.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

/** The owner's GitHub OAuth app (registered once, free) and the repository the box is built from. */
export type BoxApp = { clientId: string; sealed: string; repo: string; ref: string; savedAt: number };
type GhStored = { login: string; sealed: string; connectedAt: number };
export type Box = { name: string; webUrl: string; repo: string; machine: string; bridgeId: string | null; createdAt: number };

export const BOX_MACHINE = 'basicLinux32gb'; // 2 cores, 8 GB: ~60 h a month inside GitHub's free personal quota
export const BOX_DEVCONTAINER = '.devcontainer/hive-box/devcontainer.json';
export const BOX_IDLE_MINUTES = 30;
export const BOX_SECRET = 'HIVE_PAIR';
/** How long a chat waits for a sleeping box. Tests shorten it. */
export const boxTiming = { wakeMs: 120_000, pollMs: 2_000 };

const APP_KEY = 'box.app';
const GH_KEY = (userId: string) => `box.gh.${userId}`;
const BOX_KEY = (userId: string) => `box.${userId}`;
const appKey = (hive: Hive) => deriveKey(hive.instanceKey, 'box-app');
const ghKey = (hive: Hive) => deriveKey(hive.instanceKey, 'box-github');

// ── The owner's OAuth app ──
export const boxApp = (hive: Hive) => getSetting<BoxApp>(hive.db, APP_KEY);
export function saveBoxApp(hive: Hive, v: { clientId: string; clientSecret?: string; repo: string; ref: string }) {
  const old = boxApp(hive);
  const sealed = v.clientSecret ? seal(appKey(hive), Buffer.from(v.clientSecret), 'box-app').toString('base64') : old?.sealed;
  if (!sealed) throw new HttpError(400, 'bad_box_app', 'Paste the OAuth app’s client secret.');
  setSetting(hive.db, APP_KEY, { clientId: v.clientId, sealed, repo: v.repo, ref: v.ref, savedAt: Date.now() } satisfies BoxApp);
}
export const forgetBoxApp = (hive: Hive) => deleteSetting(hive.db, APP_KEY);
const appSecret = (hive: Hive, a: BoxApp) => open(appKey(hive), Buffer.from(a.sealed, 'base64'), 'box-app').toString('utf8');
function mustApp(hive: Hive) {
  const a = boxApp(hive);
  if (!a) throw new HttpError(409, 'no_box_app', 'An owner has to set up cloud boxes first (Settings → GitHub).');
  return a;
}

// ── Your GitHub sign-in, for your own box only ──
export function boxGithub(hive: Hive, userId: string) {
  const s = getSetting<GhStored>(hive.db, GH_KEY(userId));
  return s ? { login: s.login, connectedAt: s.connectedAt } : null;
}
export const forgetBoxGithub = (hive: Hive, userId: string) => deleteSetting(hive.db, GH_KEY(userId));

export function authorizeUrl(hive: Hive, state: string) {
  const a = mustApp(hive);
  const q = new URLSearchParams({ client_id: a.clientId, state, scope: 'codespace', redirect_uri: `${hive.config.origin}/api/box/github/callback`, allow_signup: 'false' });
  return `${hive.config.githubWeb}/login/oauth/authorize?${q}`;
}

export async function connectBoxGithub(hive: Hive, userId: string, code: string) {
  const a = mustApp(hive);
  const res = await hive.fetch(`${hive.config.githubWeb}/login/oauth/access_token`, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'hive-server' },
    body: JSON.stringify({ client_id: a.clientId, client_secret: appSecret(hive, a), code, redirect_uri: `${hive.config.origin}/api/box/github/callback` }),
  });
  const j = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok || typeof j.access_token !== 'string') throw new HttpError(502, 'github_user', `GitHub didn’t sign you in: ${String(j.error_description ?? j.error ?? res.status).slice(0, 200)}`);
  const scopes = String(j.scope ?? '').split(/[ ,]+/);
  if (!scopes.includes('codespace')) throw new HttpError(403, 'github_scope', 'GitHub didn’t allow Codespaces access. Connect again and allow it.');
  const me = await gh<{ login?: string }>(hive, j.access_token, 'GET', '/user');
  if (!me.login) throw new HttpError(502, 'github_user', 'GitHub didn’t say who you are.');
  setSetting(hive.db, GH_KEY(userId), { login: me.login, connectedAt: Date.now(), sealed: seal(ghKey(hive), Buffer.from(j.access_token), 'box-github').toString('base64') } satisfies GhStored);
  return me.login;
}

function tokenFor(hive: Hive, userId: string) {
  const s = getSetting<GhStored>(hive.db, GH_KEY(userId));
  if (!s) throw new HttpError(409, 'no_box_github', 'Connect GitHub first.');
  return open(ghKey(hive), Buffer.from(s.sealed, 'base64'), 'box-github').toString('utf8');
}

async function gh<T>(hive: Hive, token: string, method: string, path: string, body?: unknown, ok404 = false): Promise<T> {
  const res = await hive.fetch(`${hive.config.githubApi}${path}`, {
    method, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hive-server', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && ok404) return null as T;
  if (res.status === 401) throw new HttpError(409, 'no_box_github', 'Your GitHub sign-in stopped working. Connect GitHub again.');
  const j = await res.json().catch(() => ({})) as T & { message?: string };
  if (!res.ok) throw new HttpError(502, 'github', `GitHub said no (${res.status}): ${String(j.message ?? '').slice(0, 200)}`);
  return j;
}

// ── Codespaces secrets are sealed to GitHub's key (libsodium sealed box), as GitHub requires ──
type Sodium = { ready: Promise<void>; crypto_box_seal(m: Uint8Array, pk: Uint8Array): Uint8Array; from_base64(s: string, v: number): Uint8Array; to_base64(b: Uint8Array, v: number): string; from_string(s: string): Uint8Array; base64_variants: { ORIGINAL: number } };
let sodium: Sodium | null = null;
export async function sealForGitHub(publicKeyB64: string, value: string) {
  // The package's ESM build is broken in 0.7.16; its CommonJS build works.
  sodium ??= createRequire(import.meta.url)('libsodium-wrappers') as Sodium;
  await sodium.ready;
  const v = sodium.base64_variants.ORIGINAL;
  return sodium.to_base64(sodium.crypto_box_seal(sodium.from_string(value), sodium.from_base64(publicKeyB64, v)), v);
}

// ── Pairing: a 10-minute single-use code, marked as the box's ──
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const codeId = (code: string) => `bp_${sha256(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))}`;
function boxPairCode(hive: Hive, userId: string) {
  const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  hive.db.delete(challenges).where(and(eq(challenges.kind, 'bridge'), eq(challenges.userId, userId), eq(challenges.challenge, 'box'))).run();
  hive.db.insert(challenges).values({ id: codeId(code), kind: 'bridge', userId, challenge: 'box', expiresAt: Date.now() + 10 * 60_000 }).run();
  return code;
}

async function setPairSecret(hive: Hive, userId: string, token: string, repo: string) {
  const code = boxPairCode(hive, userId);
  const r = await gh<{ id: number }>(hive, token, 'GET', `/repos/${repo}`);
  const k = await gh<{ key_id: string; key: string }>(hive, token, 'GET', '/user/codespaces/secrets/public-key');
  const encrypted_value = await sealForGitHub(k.key, `${hive.config.origin} ${code}`);
  await gh(hive, token, 'PUT', `/user/codespaces/secrets/${BOX_SECRET}`, { encrypted_value, key_id: k.key_id, selected_repository_ids: [r.id] });
}

/** Called when a Bridge pairs with a box code: that Bridge is now the box. An older box Bridge is removed. */
export function linkBoxBridge(hive: Hive, userId: string, bridgeId: string) {
  const b = getSetting<Box>(hive.db, BOX_KEY(userId));
  if (!b) return;
  if (b.bridgeId && b.bridgeId !== bridgeId) revokeBridge(hive, b.bridgeId);
  setSetting(hive.db, BOX_KEY(userId), { ...b, bridgeId });
  // The code is used up: take the secret off GitHub too.
  try { void gh(hive, tokenFor(hive, userId), 'DELETE', `/user/codespaces/secrets/${BOX_SECRET}`, undefined, true).catch(() => null); } catch { /* not connected */ }
}

function revokeBridge(hive: Hive, bridgeId: string) {
  hive.db.update(bridges).set({ revokedAt: Date.now() }).where(and(eq(bridges.id, bridgeId), isNull(bridges.revokedAt))).run();
  hive.bridges.disconnect(bridgeId, 'The cloud box was deleted.');
}

// ── The box itself ──
export const boxRecord = (hive: Hive, userId: string) => getSetting<Box>(hive.db, BOX_KEY(userId));
/** The Bridge id of your box, if it has paired. */
export const boxBridgeId = (hive: Hive, userId: string) => boxRecord(hive, userId)?.bridgeId ?? null;

type CsView = { name: string; web_url: string; state: string; machine?: { name?: string; display_name?: string } | null; last_used_at?: string };

export async function createBox(hive: Hive, userId: string) {
  if (boxRecord(hive, userId)) throw new HttpError(409, 'box_exists', 'You already have a cloud box.');
  const a = mustApp(hive);
  const token = tokenFor(hive, userId);
  await setPairSecret(hive, userId, token, a.repo);
  const cs = await gh<CsView>(hive, token, 'POST', `/repos/${a.repo}/codespaces`, {
    ref: a.ref, devcontainer_path: BOX_DEVCONTAINER, machine: BOX_MACHINE, idle_timeout_minutes: BOX_IDLE_MINUTES, display_name: 'Hive cloud box',
  });
  const box: Box = { name: cs.name, webUrl: cs.web_url, repo: a.repo, machine: BOX_MACHINE, bridgeId: null, createdAt: Date.now() };
  setSetting(hive.db, BOX_KEY(userId), box);
  return { ...box, state: cs.state };
}

/** Your box as GitHub sees it now. A box deleted on GitHub is forgotten here too. */
export async function boxStatus(hive: Hive, userId: string) {
  const b = boxRecord(hive, userId);
  if (!b) return null;
  const cs = await gh<CsView | null>(hive, tokenFor(hive, userId), 'GET', `/user/codespaces/${encodeURIComponent(b.name)}`, undefined, true);
  if (!cs) { forgetBox(hive, userId); return null; }
  return { ...b, state: cs.state, lastUsedAt: cs.last_used_at ?? null, online: !!b.bridgeId && hive.bridges.isOnline(b.bridgeId) };
}

export async function startBox(hive: Hive, userId: string) {
  const b = mustBox(hive, userId);
  await gh(hive, tokenFor(hive, userId), 'POST', `/user/codespaces/${encodeURIComponent(b.name)}/start`);
}
export async function stopBox(hive: Hive, userId: string) {
  const b = mustBox(hive, userId);
  await gh(hive, tokenFor(hive, userId), 'POST', `/user/codespaces/${encodeURIComponent(b.name)}/stop`);
}

/** A fresh pair code for the box: it pairs the next time it starts. */
export async function repairBox(hive: Hive, userId: string) {
  const b = mustBox(hive, userId);
  await setPairSecret(hive, userId, tokenFor(hive, userId), b.repo);
}

export async function deleteBox(hive: Hive, userId: string) {
  const b = mustBox(hive, userId);
  const token = tokenFor(hive, userId);
  await gh(hive, token, 'DELETE', `/user/codespaces/${encodeURIComponent(b.name)}`, undefined, true);
  await gh(hive, token, 'DELETE', `/user/codespaces/secrets/${BOX_SECRET}`, undefined, true).catch(() => null);
  forgetBox(hive, userId);
}

function forgetBox(hive: Hive, userId: string) {
  const b = boxRecord(hive, userId);
  if (b?.bridgeId) revokeBridge(hive, b.bridgeId);
  hive.db.delete(challenges).where(and(eq(challenges.kind, 'bridge'), eq(challenges.userId, userId), eq(challenges.challenge, 'box'))).run();
  deleteSetting(hive.db, BOX_KEY(userId));
}

function mustBox(hive: Hive, userId: string) {
  const b = boxRecord(hive, userId);
  if (!b) throw new HttpError(404, 'not_found', 'You don’t have a cloud box.');
  return b;
}

/** Wakes your box for a chat and waits for its Bridge (up to ~2 min). True when it's online. */
export async function wakeBox(hive: Hive, userId: string, signal?: AbortSignal): Promise<boolean> {
  const id = boxBridgeId(hive, userId);
  if (!id) return false;
  if (hive.bridges.isOnline(id)) return true;
  try { await startBox(hive, userId); } catch { return false; }
  const until = Date.now() + boxTiming.wakeMs;
  while (Date.now() < until && !signal?.aborted) {
    if (hive.bridges.isOnline(id)) return true;
    await new Promise((r) => setTimeout(r, boxTiming.pollMs));
  }
  return hive.bridges.isOnline(id);
}
