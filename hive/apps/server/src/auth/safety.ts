// Sign-up and safety: who can join (invite / open / approval), throwaway-email blocking, the Cloudflare Turnstile bot
// check (free, off until the owner adds keys), bans, and the small daily cap on Hive free for brand-new accounts.
import { and, eq, gte, isNotNull, or, sql } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { ledger, userIdentities, users } from '../db/schema.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

export const MODES = ['invite', 'open', 'approval'] as const;
export type Mode = (typeof MODES)[number];

/** Who can make an account. The old `signup.open = true` reads as open. */
export function signupMode(hive: Pick<Hive, 'db'>): Mode {
  const m = getSetting<Mode>(hive.db, 'signup.mode');
  if (m && MODES.includes(m)) return m;
  return getSetting<boolean>(hive.db, 'signup.open') === true ? 'open' : 'invite';
}
export function setSignupMode(hive: Pick<Hive, 'db'>, m: Mode) {
  setSetting(hive.db, 'signup.mode', m);
  setSetting(hive.db, 'signup.open', m !== 'invite'); // older readers
}
/** Anyone may ask for an account (open, or with approval). */
export const anyoneCanAsk = (hive: Pick<Hive, 'db'>) => signupMode(hive) !== 'invite';

// ---------- Settings ----------
export type Safety = { blockThrowaway: boolean; extraDomains: string[]; newDays: number; newDailyFree: number };
const DEFAULTS: Safety = { blockThrowaway: true, extraDomains: [], newDays: 7, newDailyFree: 30 };
export const safety = (hive: Pick<Hive, 'db'>): Safety => ({ ...DEFAULTS, ...(getSetting<Partial<Safety>>(hive.db, 'signup.safety') ?? {}) });
export const saveSafety = (hive: Pick<Hive, 'db'>, s: Safety) => setSetting(hive.db, 'signup.safety', s);

// ---------- Throwaway emails ----------
/** Common disposable-inbox services. Subdomains count too. The admin's own list adds to it. */
export const THROWAWAY = [
  '10minutemail.com', '10minutemail.net', '1secmail.com', '1secmail.net', '1secmail.org', '20minutemail.com', 'burnermail.io',
  'discard.email', 'dispostable.com', 'emailfake.com', 'emailondeck.com', 'fakeinbox.com', 'generator.email', 'getnada.com',
  'grr.la', 'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.net', 'guerrillamail.org',
  'guerrillamailblock.com', 'inboxkitten.com', 'mail.tm', 'mailcatch.com', 'maildrop.cc', 'mailinator.com', 'mailinator.net',
  'mailnesia.com', 'mailpoof.com', 'mailsac.com', 'mintemail.com', 'moakt.com', 'mohmal.com', 'mytemp.email', 'nada.email',
  'pokemail.net', 'sharklasers.com', 'spam4.me', 'spamgourmet.com', 'tempail.com', 'tempinbox.com', 'tempmail.com',
  'tempmail.net', 'tempmailo.com', 'temp-mail.io', 'temp-mail.org', 'tempr.email', 'throwawaymail.com', 'tmpmail.net',
  'tmpmail.org', 'trashmail.com', 'trashmail.de', 'trashmail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
];
const THROW = new Set(THROWAWAY);
export function isThrowaway(hive: Pick<Hive, 'db'>, email: string | null | undefined) {
  const s = safety(hive);
  if (!email || !s.blockThrowaway) return false;
  let d = email.toLowerCase().split('@')[1]?.trim() ?? '';
  const extra = new Set(s.extraDomains.map((x) => x.toLowerCase()));
  while (d.includes('.')) { if (THROW.has(d) || extra.has(d)) return true; d = d.slice(d.indexOf('.') + 1); }
  return false;
}
export const cleanDomain = (d: string) => d.trim().toLowerCase().replace(/^@/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/** A banned person can't come back with the same email, on any account. */
export function bannedEmail(hive: Pick<Hive, 'db'>, email: string | null | undefined) {
  if (!email) return false;
  const e = email.trim().toLowerCase();
  const direct = hive.db.select({ id: users.id }).from(users).where(and(isNotNull(users.bannedAt), sql`lower(${users.email}) = ${e}`)).get();
  if (direct) return true;
  return !!hive.db.select({ id: users.id }).from(userIdentities).innerJoin(users, eq(users.id, userIdentities.userId))
    .where(and(isNotNull(users.bannedAt), sql`lower(${userIdentities.email}) = ${e}`)).get();
}

/** Why this email can't make an account, or null. */
export function emailProblem(hive: Pick<Hive, 'db'>, email: string | null | undefined): 'throwaway' | 'banned' | null {
  if (bannedEmail(hive, email)) return 'banned';
  if (isThrowaway(hive, email)) return 'throwaway';
  return null;
}

// ---------- Turnstile ----------
export const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
type TStored = { siteKey: string; sealed: string; updatedAt: number };
const TKEY = 'turnstile', TAAD = 'turnstile-secret';
const tKey = (hive: Pick<Hive, 'instanceKey'>) => deriveKey(hive.instanceKey, TAAD);
export function turnstile(hive: Pick<Hive, 'db'>) {
  const s = getSetting<TStored>(hive.db, TKEY);
  return s ? { siteKey: s.siteKey, updatedAt: s.updatedAt } : null;
}
export function saveTurnstile(hive: Pick<Hive, 'db' | 'instanceKey'>, siteKey: string, secret: string) {
  setSetting(hive.db, TKEY, { siteKey, sealed: seal(tKey(hive), Buffer.from(secret), TAAD).toString('base64'), updatedAt: Date.now() } satisfies TStored);
}
export const forgetTurnstile = (hive: Pick<Hive, 'db'>) => deleteSetting(hive.db, TKEY);

/** Checks a Turnstile token when keys are set; does nothing otherwise. Throws a plain 400 when the check fails. */
export async function checkHuman(hive: Pick<Hive, 'db' | 'instanceKey' | 'fetch'>, tok: string | undefined, ip?: string) {
  const s = getSetting<TStored>(hive.db, TKEY);
  if (!s) return;
  if (!tok) throw new HttpError(400, 'bot_check', 'Finish the quick check that you’re a person, then try again.');
  const secret = open(tKey(hive), Buffer.from(s.sealed, 'base64'), TAAD).toString('utf8');
  let ok = false;
  try {
    const r = await hive.fetch(TURNSTILE_VERIFY, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret, response: tok, ...(ip ? { remoteip: ip } : {}) }).toString() });
    ok = r.ok && ((await r.json()) as { success?: boolean }).success === true;
  } catch { ok = false; }
  if (!ok) throw new HttpError(400, 'bot_check', 'The check that you’re a person didn’t pass. Try it again.');
}

// ---------- New accounts on Hive free ----------
const DAY = 864e5;
/** Today's Hive free requests, the cap and when it resets, for accounts still in their first days. Null = no cap. */
export function houseCap(hive: Pick<Hive, 'db'>, userId: string) {
  const s = safety(hive);
  if (!s.newDailyFree) return null;
  const u = hive.db.select({ at: users.createdAt, role: users.role }).from(users).where(eq(users.id, userId)).get();
  if (!u || u.role === 'owner' || u.at < Date.now() - s.newDays * DAY) return null;
  const start = Math.floor(Date.now() / DAY) * DAY;
  const used = hive.db.select({ n: sql<number>`count(*)` }).from(ledger)
    .where(and(eq(ledger.provider, 'house'), gte(ledger.at, start), or(eq(ledger.byUserId, userId), eq(ledger.userId, userId)))).get()?.n ?? 0;
  return { used, limit: s.newDailyFree, resetsAt: start + DAY, until: u.at + s.newDays * DAY };
}
