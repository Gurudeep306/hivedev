import { and, asc, desc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { fuelAlerts, fuelReadings, keyringEntries, ledger } from '../db/schema.js';
import { provider } from './catalog.js';
import { openRouterKey, type ChatResult, type Target } from './client.js';
import { dayStartUtc, monthStartUtc, requestsToday, spentThisMonth } from './guard.js';

type Entry = typeof keyringEntries.$inferSelect;
type Reading = { meter: string; label: string; used: number; limit: number | null; unit: 'usd' | 'requests' | 'tokens' | 'percent'; resetsAt: number | null; exact: boolean; source: 'api' | 'headers' | 'count' | 'bridge' };
export const THRESHOLDS = [50, 80, 100] as const;

// ── Reset times (UTC, as providers count them) ──
const DAY = 864e5;
export const nextUtcMidnight = (now = Date.now()) => dayStartUtc(new Date(now)) + DAY;
export const nextUtcMonth = (now = new Date()) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
export const nextUtcMonday = (now = new Date()) => { const d = dayStartUtc(now); const dow = (now.getUTCDay() + 6) % 7; return d + (7 - dow) * DAY; };
export const resetFor = (kind: string | null | undefined) => kind === 'daily' ? nextUtcMidnight() : kind === 'weekly' ? nextUtcMonday() : kind === 'monthly' ? nextUtcMonth() : null;
/** Groq-style durations: "2m59.56s", "1h2m3s", "7.66s", "120ms". */
export function parseDuration(s: string | null): number | null {
  if (!s) return null;
  let ms = 0, any = false;
  for (const [, n, u] of s.matchAll(/([\d.]+)(ms|h|m|s)/g)) { any = true; ms += Number(n) * (u === 'h' ? 3600e3 : u === 'm' ? 60e3 : u === 's' ? 1e3 : 1); }
  return any ? Math.round(ms) : null;
}

/** Saves a reading and raises 50/80/100% alerts, once per reset period. */
export function record(hive: Hive, e: Entry, r: Reading) {
  hive.db.insert(fuelReadings).values({ entryId: e.id, userId: e.userId, ...r }).run();
  if (r.limit == null || r.limit <= 0) return;
  const pct = (r.used / r.limit) * 100;
  const period = r.resetsAt ? String(r.resetsAt) : new Date().toISOString().slice(0, 10);
  for (const threshold of THRESHOLDS) {
    if (pct < threshold) continue;
    const res = hive.db.insert(fuelAlerts).values({ userId: e.userId, entryId: e.id, meter: r.meter, threshold, period }).onConflictDoNothing().run();
    if (res.changes) hive.bus.publish('fuel.alert', { entryId: e.id, label: `${provider(e.provider)?.name ?? e.provider} · ${r.label}`, meter: r.meter, threshold, resetsAt: r.resetsAt }, { userId: e.userId });
    // 80% and 100% also go to the Inbox, once per reset period, so they're seen even when Hive isn't open.
    if (res.changes && threshold >= 80) remind(hive, e, threshold === 100 ? `${provider(e.provider)?.name ?? e.provider} · ${e.label}: ${r.label} is used up` : `${provider(e.provider)?.name ?? e.provider} · ${e.label}: ${r.label} is ${threshold}% used`,
      `${r.resetsAt ? `It resets ${new Date(r.resetsAt).toUTCString().replace(/:\d\d GMT/, ' UTC')}. ` : ''}Auto moves on to your other AIs when it runs out. Add another free key in Your AIs to have more room.`);
  }
}

/** Readings that come back on every response (Groq reports requests left today). */
export function fromHeaders(hive: Hive, e: Entry, h: Headers) {
  const def = provider(e.provider);
  if (def?.fuel !== 'groq-headers') return;
  const limit = Number(h.get('x-ratelimit-limit-requests')), left = Number(h.get('x-ratelimit-remaining-requests'));
  if (!Number.isFinite(limit) || !Number.isFinite(left) || limit <= 0) return;
  const reset = parseDuration(h.get('x-ratelimit-reset-requests'));
  record(hive, e, { meter: 'requests.day', label: 'Requests today', used: limit - left, limit, unit: 'requests', resetsAt: reset != null ? Date.now() + reset : null, exact: true, source: 'headers' });
}

/** Reads every meter Hive can read for this source without spending anything. */
export async function refresh(hive: Hive, e: Entry, target?: () => Target) {
  const def = provider(e.provider);
  if (!def || def.auth === 'bridge') return;
  if (def.fuel === 'openrouter' && target) {
    try {
      const k = await openRouterKey(hive, target());
      if (k.limit != null) record(hive, e, { meter: 'credits', label: k.limit_reset ? `Key cap (${k.limit_reset})` : 'Key cap', used: Math.max(0, k.limit - (k.limit_remaining ?? 0)), limit: k.limit, unit: 'usd', resetsAt: resetFor(k.limit_reset), exact: true, source: 'api' });
      record(hive, e, { meter: 'spend.month', label: 'Spent this month', used: k.usage_monthly, limit: e.monthlyCapUsd, unit: 'usd', resetsAt: nextUtcMonth(), exact: true, source: 'api' });
      if (k.free_model_daily_requests) record(hive, e, { meter: 'free.day', label: 'Free-model requests today', used: k.free_model_daily_requests.used, limit: k.free_model_daily_requests.limit, unit: 'requests', resetsAt: nextUtcMidnight(), exact: true, source: 'api' });
      hive.db.update(keyringEntries).set({ expiresAt: k.expires_at ? Date.parse(k.expires_at) : null, status: 'ok', statusDetail: null, checkedAt: Date.now() }).where(eq(keyringEntries.id, e.id)).run();
    } catch (err) {
      const status = (err as { status?: number }).status;
      hive.db.update(keyringEntries).set({ status: status === 401 || status === 403 ? 'failing' : 'unknown', statusDetail: (err as Error).message, checkedAt: Date.now() }).where(eq(keyringEntries.id, e.id)).run();
    }
    return;
  }
  if (def.fuel === 'count' || (def.fuel === 'groq-headers' && e.dailyRequestCap)) {
    record(hive, e, { meter: 'requests.count', label: 'Requests today (Hive count)', used: requestsToday(hive, e.id), limit: e.dailyRequestCap, unit: 'requests', resetsAt: nextUtcMidnight(), exact: false, source: 'count' });
  }
  if (def.fuel === 'spend') {
    record(hive, e, { meter: 'spend.month', label: 'Spent this month', used: spentThisMonth(hive, e.id), limit: e.monthlyCapUsd, unit: 'usd', resetsAt: nextUtcMonth(), exact: false, source: 'count' });
  }
}

export function recordRequest(hive: Hive, e: Entry, model: string, purpose: string, r: ChatResult | { blocked: string }, on: { runId?: string | null; projectId?: string | null; by?: string } = {}) {
  if ('blocked' in r) {
    hive.db.insert(ledger).values({ userId: e.userId, byUserId: on.by ?? e.userId, entryId: e.id, provider: e.provider, model, purpose, runId: on.runId ?? null, projectId: on.projectId ?? null, status: 'blocked', note: r.blocked.slice(0, 200) }).run();
    return;
  }
  hive.db.insert(ledger).values({
    userId: e.userId, byUserId: on.by ?? e.userId, entryId: e.id, provider: e.provider, model: r.model || model, purpose, runId: on.runId ?? null, projectId: on.projectId ?? null,
    tokensIn: r.tokensIn, tokensOut: r.tokensOut, tokensCached: r.tokensCached, costUsd: r.costUsd,
    status: r.ok ? 'ok' : r.status === 429 ? 'rate_limited' : 'error', httpStatus: r.status || null, latencyMs: r.latencyMs, note: r.error?.slice(0, 200) ?? null,
  }).run();
  fromHeaders(hive, e, r.headers);
  if (r.status === 401 || r.status === 403) hive.db.update(keyringEntries).set({ status: 'failing', statusDetail: `${provider(e.provider)?.name} rejected the key.`, checkedAt: Date.now() }).where(eq(keyringEntries.id, e.id)).run();
}

/** Latest reading of each meter, with a forecast from this period's readings. */
export function meters(hive: Hive, entryId: string) {
  const rows = hive.db.select().from(fuelReadings).where(eq(fuelReadings.entryId, entryId)).orderBy(desc(fuelReadings.at)).limit(400).all();
  const latest = new Map<string, typeof rows[number]>();
  for (const r of rows) if (!latest.has(r.meter)) latest.set(r.meter, r);
  return [...latest.values()].map((r) => {
    const period = rows.filter((x) => x.meter === r.meter && x.resetsAt === r.resetsAt).sort((a, b) => a.at - b.at);
    let runsOutAt: number | null = null;
    const first = period[0];
    if (r.limit && first && r.at - first.at > 10 * 60_000 && r.used > first.used) {
      const rate = (r.used - first.used) / (r.at - first.at);
      const at = r.at + (r.limit - r.used) / rate;
      if (!r.resetsAt || at < r.resetsAt) runsOutAt = Math.round(at);
    }
    return { meter: r.meter, label: r.label, used: r.used, limit: r.limit, unit: r.unit, pct: r.limit ? Math.min(999, (r.used / r.limit) * 100) : null, resetsAt: r.resetsAt, exact: r.exact, source: r.source, at: r.at, runsOutAt };
  });
}

export function pruneReadings(hive: Hive) {
  hive.db.delete(fuelReadings).where(lt(fuelReadings.at, Date.now() - 30 * DAY)).run(); // ledger is kept forever (§14)
}

export const ledgerSince = (hive: Hive, userId: string, since: number, limit = 100, before?: number) =>
  hive.db.select().from(ledger).where(and(eq(ledger.userId, userId), gte(ledger.at, since), before ? lt(ledger.id, before) : undefined)).orderBy(desc(ledger.id)).limit(limit).all();

export const monthTotals = (hive: Hive, userId?: string) => hive.db.select({
  costUsd: sql<number>`coalesce(sum(${ledger.costUsd}), 0)`, requests: sql<number>`count(*)`,
  tokensIn: sql<number>`coalesce(sum(${ledger.tokensIn}), 0)`, tokensCached: sql<number>`coalesce(sum(${ledger.tokensCached}), 0)`,
}).from(ledger).where(and(gte(ledger.at, monthStartUtc()), userId ? eq(ledger.userId, userId) : undefined, sql`${ledger.status} != 'blocked'`)).get()!;

export const entriesOf = (hive: Hive, userId: string) => hive.db.select().from(keyringEntries).where(eq(keyringEntries.userId, userId)).orderBy(asc(keyringEntries.position)).all();

/** A reminder in the Inbox about one of your keys. */
export function remind(hive: Hive, e: Entry, title: string, body: string) {
  hive.engine?.inbox.notify(e.userId, title, { topic: 'keys', body, ref: { entryId: e.id, link: '/keyring' } });
}

/** Keys with an end date: a reminder 7 days before, 1 day before and when they've expired, each once. */
export function expiryReminders(hive: Hive, now = Date.now()) {
  for (const e of hive.db.select().from(keyringEntries).where(isNotNull(keyringEntries.expiresAt)).all()) {
    const left = e.expiresAt! - now;
    const stage = left <= 0 ? 0 : left <= DAY ? 1 : left <= 7 * DAY ? 7 : null;
    if (stage === null) continue;
    const res = hive.db.insert(fuelAlerts).values({ userId: e.userId, entryId: e.id, meter: 'expiry', threshold: stage, period: String(e.expiresAt) }).onConflictDoNothing().run();
    if (!res.changes) continue;
    const name = `${provider(e.provider)?.name ?? e.provider} · ${e.label}`;
    remind(hive, e, stage === 0 ? `${name} has expired` : `${name} expires ${stage === 1 ? 'tomorrow' : 'in a week'}`,
      stage === 0 ? 'Hive has stopped using it. Make a new key and press Replace key in its Settings.' : 'Make a new key before then and press Replace key in its Settings, so nothing stops.');
    if (stage === 0) hive.db.update(keyringEntries).set({ status: 'failing', statusDetail: 'Expired. Replace the key.', updatedAt: now }).where(eq(keyringEntries.id, e.id)).run();
  }
}
