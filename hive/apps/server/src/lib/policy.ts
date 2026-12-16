import { and, eq, gte, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { chats, keyringEntries, ledger, users } from '../db/schema.js';
import { getSetting, setSetting } from './settings.js';
import { auditAs } from './audit.js';

/*
 * Admin policies: limits on what members may use, an announcement for everyone, how long data is kept,
 * passkey-only admin access and the weekly usage summary. Each is one row in `settings`.
 */

export const DAY = 864e5;
type H = Pick<Hive, 'db'>;

// ── Limits ──
/** A daily request cap and the AIs someone may use. null means no limit. Admins and the owner are never limited. */
export type Limit = { daily: number | null; ais: string[] | null };
export type Limits = { all: Limit; people: Record<string, Partial<Limit>> };
export const LIMITS_DEFAULT: Limits = { all: { daily: null, ais: null }, people: {} };
export const limitsOf = (h: H): Limits => ({ ...LIMITS_DEFAULT, ...getSetting<Limits>(h.db, 'admin.limits') });

/** The limit that applies to this person, or null when none does. */
export function limitFor(h: H, userId: string): Limit | null {
  const u = h.db.select({ role: users.role }).from(users).where(eq(users.id, userId)).get();
  if (!u || u.role === 'owner' || u.role === 'admin') return null;
  const l = limitsOf(h);
  const own = l.people[userId] ?? {};
  const out: Limit = { daily: own.daily !== undefined ? own.daily : l.all.daily, ais: own.ais !== undefined ? own.ais : l.all.ais };
  return out.daily == null && out.ais == null ? null : out;
}

const asker = sql<string>`coalesce(${ledger.byUserId}, ${ledger.userId})`;
/** Requests this person made since midnight UTC, on any AI. */
export const usedToday = (h: H, userId: string) =>
  h.db.select({ n: sql<number>`count(*)` }).from(ledger).where(and(gte(ledger.at, Math.floor(Date.now() / DAY) * DAY), sql`${asker} = ${userId}`)).get()?.n ?? 0;

/** Why this person can't send right now, or null. */
export function dailyBlock(h: H, userId: string): string | null {
  const l = limitFor(h, userId);
  if (l?.daily == null) return null;
  const used = usedToday(h, userId);
  if (used < l.daily) return null;
  return `You’ve used today’s ${l.daily} request${l.daily === 1 ? '' : 's'} on this Hive. It resets at 00:00 UTC (05:30 IST). Ask an admin if you need more.`;
}

/** The AIs an admin can allow or not: Hive free, each AI service someone has connected and the plan programs. */
export function aiChoices(h: H) {
  const ids = h.db.selectDistinct({ p: keyringEntries.provider }).from(keyringEntries).all().map((r) => r.p);
  return ['house', ...ids.sort(), 'plan:claude', 'plan:codex', 'plan:antigravity'];
}

// ── Announcement ──
export type Announcement = { id: string; text: string; tone: 'info' | 'warn'; until: number | null; at: number };
export function announcement(h: H): Announcement | null {
  const a = getSetting<Announcement>(h.db, 'admin.announce');
  return a && a.text && (!a.until || a.until > Date.now()) ? a : null;
}

// ── Passkey-only admin access ──
export const passkeyOnly = (h: H) => getSetting<boolean>(h.db, 'admin.passkeyOnly') === true;

// ── Retention ──
export type Retention = { chatsDays: number | null; disabledDays: number | null; lastRun: number | null; lastResult: { chats: number; accounts: number } | null };
export const RETENTION_DEFAULT: Retention = { chatsDays: null, disabledDays: null, lastRun: null, lastResult: null };
export const retentionOf = (h: H): Retention => ({ ...RETENTION_DEFAULT, ...getSetting<Retention>(h.db, 'admin.retention') });

/** What retention would remove now: unpinned chats untouched for N days, and accounts disabled for N days (never bans or requests to join). */
function due(h: H, r: Retention) {
  const now = Date.now();
  const oldChats = r.chatsDays ? and(eq(chats.pinned, false), lt(chats.updatedAt, now - r.chatsDays * DAY)) : undefined;
  const oldAccounts = r.disabledDays ? and(isNotNull(users.disabledAt), lt(users.disabledAt, now - r.disabledDays * DAY), isNull(users.bannedAt), isNull(users.pendingAt), ne(users.role, 'owner')) : undefined;
  return { oldChats, oldAccounts };
}
export function retentionPreview(h: H, r = retentionOf(h)) {
  const { oldChats, oldAccounts } = due(h, r);
  return {
    chats: oldChats ? h.db.select({ n: sql<number>`count(*)` }).from(chats).where(oldChats).get()?.n ?? 0 : 0,
    accounts: oldAccounts ? h.db.select({ n: sql<number>`count(*)` }).from(users).where(oldAccounts).get()?.n ?? 0 : 0,
  };
}

/** Delete what retention says is due. Accounts hand their shared work to the owner. Writes one audit row. */
export function runRetention(hive: Hive, erase: (id: string, handTo: string) => unknown, actorId: string | null = null) {
  const r = retentionOf(hive);
  const { oldChats, oldAccounts } = due(hive, r);
  let nChats = 0, nAccounts = 0;
  if (oldChats) nChats = hive.db.delete(chats).where(oldChats).run().changes;
  if (oldAccounts) {
    const owner = hive.db.select({ id: users.id }).from(users).where(eq(users.role, 'owner')).get();
    if (owner) for (const u of hive.db.select({ id: users.id }).from(users).where(oldAccounts).all()) { erase(u.id, owner.id); nAccounts++; }
  }
  const result = { chats: nChats, accounts: nAccounts };
  setSetting(hive.db, 'admin.retention', { ...r, lastRun: Date.now(), lastResult: result });
  if (nChats || nAccounts || actorId) auditAs(hive, actorId, 'retention.ran', null, result);
  return result;
}

/** Once a day, from the hourly job. */
export function retentionJob(hive: Hive, erase: (id: string, handTo: string) => unknown) {
  const r = retentionOf(hive);
  if (!r.chatsDays && !r.disabledDays) return;
  if (r.lastRun && Date.now() - r.lastRun < DAY - 60_000) return;
  runRetention(hive, erase);
}

// ── Weekly usage summary in the Inbox ──
export type Weekly = { on: boolean; last: number | null };
export const weeklyOf = (h: H): Weekly => ({ on: true, last: null, ...getSetting<Weekly>(h.db, 'admin.weekly') });

export function weekNumbers(h: H, end = Date.now()) {
  const span = (from: number, to: number) => h.db.select({ n: sql<number>`count(*)`, e: sql<number>`coalesce(sum(case when ${ledger.status} = 'ok' then 0 else 1 end), 0)`, p: sql<number>`count(distinct ${asker})` })
    .from(ledger).where(and(gte(ledger.at, from), lt(ledger.at, to))).get() ?? { n: 0, e: 0, p: 0 };
  const top = h.db.select({ provider: ledger.provider, n: sql<number>`count(*)` }).from(ledger).where(and(gte(ledger.at, end - 7 * DAY), lt(ledger.at, end))).groupBy(ledger.provider).orderBy(sql`count(*) desc`).limit(3).all();
  return { now: span(end - 7 * DAY, end), before: span(end - 14 * DAY, end - 7 * DAY), top };
}

/** Sends the summary to every active owner and admin once a week. The first run only starts the clock. */
export function weeklyJob(hive: Hive, name: (provider: string) => string) {
  const w = weeklyOf(hive);
  if (!w.on) return;
  const now = Date.now();
  if (!w.last) { setSetting(hive.db, 'admin.weekly', { ...w, last: now }); return; }
  if (now - w.last < 7 * DAY) return;
  const { now: a, before: b, top } = weekNumbers(hive, now);
  const change = b.n ? `${a.n >= b.n ? '+' : '−'}${Math.abs(Math.round(((a.n - b.n) / b.n) * 100))}% on the week before` : 'no requests the week before';
  const body = [
    `${a.n.toLocaleString('en-IN')} requests from ${a.p} ${a.p === 1 ? 'person' : 'people'} (${change}).`,
    `${a.e.toLocaleString('en-IN')} failed${a.n ? ` (${Math.round((a.e / a.n) * 100)}%)` : ''}.`,
    top.length ? `Most used: ${top.map((t) => `${name(t.provider)} ${t.n}`).join(', ')}.` : '',
    'Counts only, never what anyone asked. Turn this off in Admin panel → AI & usage.',
  ].filter(Boolean).join('\n');
  for (const u of hive.db.select({ id: users.id }).from(users).where(and(sql`${users.role} in ('owner','admin')`, isNull(users.disabledAt))).all()) {
    hive.engine.inbox.notify(u.id, 'This week on your Hive', { topic: 'usage', body, ref: { link: '/admin#usage' } });
  }
  setSetting(hive.db, 'admin.weekly', { ...w, last: now });
}
