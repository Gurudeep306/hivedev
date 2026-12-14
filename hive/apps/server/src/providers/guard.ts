import { and, eq, gte, sql } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, ledger } from '../db/schema.js';
import { getSetting } from '../lib/settings.js';
import { costsMoney, provider, type ProviderDef } from './catalog.js';
import { isFreeModel } from './client.js';

type Entry = typeof keyringEntries.$inferSelect;
export const DEFAULT_FX = 88; // ~₹ per US$; the owner can change it in the Control Room

/** ₹0 guard: the owner's switch for anything that costs money beyond subscriptions. Off by default. */
export const paidAllowed = (hive: Pick<Hive, 'db'>) => getSetting<boolean>(hive.db, 'guard.allowPaid') === true;
export const fxRate = (hive: Pick<Hive, 'db'>) => getSetting<number>(hive.db, 'fx.usdInr') ?? DEFAULT_FX;

export const monthStartUtc = (now = new Date()) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
export const dayStartUtc = (now = new Date()) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

export function spentThisMonth(hive: Pick<Hive, 'db'>, entryId: string) {
  return hive.db.select({ s: sql<number>`coalesce(sum(${ledger.costUsd}), 0)` }).from(ledger)
    .where(and(eq(ledger.entryId, entryId), gte(ledger.at, monthStartUtc()))).get()!.s;
}
export function requestsToday(hive: Pick<Hive, 'db'>, entryId: string) {
  return hive.db.select({ n: sql<number>`count(*)` }).from(ledger)
    .where(and(eq(ledger.entryId, entryId), gte(ledger.at, dayStartUtc()), sql`${ledger.status} != 'blocked'`)).get()!.n;
}

/** True when using this entry (with this model) could cost money. */
export function couldCost(def: ProviderDef, entry: Entry, model?: string) {
  if (costsMoney(def)) return true;
  if (def.id === 'openrouter') return model ? !isFreeModel(model) : entry.allowPaidModels;
  return false;
}

/** Why a request may not go out, or null when it may. Checked before every model call. */
export function blockReason(hive: Pick<Hive, 'db'>, entry: Entry, model: string): string | null {
  const def = provider(entry.provider);
  if (!def) return 'This source is no longer in the catalog.';
  if (!entry.enabled) return 'This source is turned off.';
  if (def.auth === 'bridge') return `${def.name} runs only through its own agent on your Bridge, never as an API key.`;
  if (entry.dailyRequestCap != null && requestsToday(hive, entry.id) >= entry.dailyRequestCap) return `Today’s cap of ${entry.dailyRequestCap} requests is used up.`;
  if (couldCost(def, entry, model)) {
    if (def.id === 'openrouter' && !entry.allowPaidModels) return `${model} is a paid model. This source only uses free models until you allow paid ones.`;
    if (!paidAllowed(hive)) return 'Paid sources are off for this Hive (₹0 guard). The owner can turn them on in the Control Room.';
    if (!entry.monthlyCapUsd || entry.monthlyCapUsd <= 0) return 'Set a monthly cap before using a paid source.';
    if (spentThisMonth(hive, entry.id) >= entry.monthlyCapUsd) return `This month’s cap of $${entry.monthlyCapUsd} is reached.`;
  }
  return null;
}
