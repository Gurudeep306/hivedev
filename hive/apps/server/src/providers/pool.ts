// Team pool: keys people share with their teams. A member's chat can use them after their own; the requests count
// against the owner's caps and ₹0 guard, and the ledger records who asked. Locked keys and memberships are never shared.
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, keyShares, teamMembers, teams, users } from '../db/schema.js';
import { provider } from './catalog.js';
import { couldCost } from './guard.js';
import { isLocked, type Entry } from './target.js';

export type Shared = { entry: Entry; by: string; byId: string; team: string; teamId: string };

/** Why this key can't be shared, or null. */
export function cantShare(hive: Hive, e: Entry): string | null {
  const def = provider(e.provider);
  if (!def || def.auth === 'bridge' || !e.vaultItemId) return 'Memberships stay with their owner. Share an API key instead.';
  if (isLocked(hive, e)) return 'This key is locked with your passkey, so others can’t use it. Unlock it first.';
  if (couldCost(def, e) && !e.monthlyCapUsd) return 'This key can cost money. Set a monthly cap before you share it.';
  return null;
}

/** Keys others shared with the teams you're in (yours left out), one row per key. */
export function sharedWith(hive: Hive, userId: string): Shared[] {
  const mine = hive.db.select({ id: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId)).all().map((r) => r.id);
  if (!mine.length) return [];
  const rows = hive.db.select({ entry: keyringEntries, by: users.displayName, byId: users.id, team: teams.name, teamId: teams.id })
    .from(keyShares)
    .innerJoin(keyringEntries, eq(keyringEntries.id, keyShares.entryId))
    .innerJoin(users, eq(users.id, keyShares.sharedBy))
    .innerJoin(teams, eq(teams.id, keyShares.teamId))
    // The sharer must still be in the team: leaving takes their keys out of its pool.
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, keyShares.teamId), eq(teamMembers.userId, keyShares.sharedBy)))
    .where(and(inArray(keyShares.teamId, mine), ne(keyringEntries.userId, userId), eq(keyringEntries.enabled, true), isNull(users.disabledAt)))
    .all();
  const seen = new Map<string, Shared>();
  for (const r of rows) if (!seen.has(r.entry.id) && !cantShare(hive, r.entry)) seen.set(r.entry.id, r);
  return [...seen.values()];
}

/** The teams a key is shared with. */
export const sharesOf = (hive: Hive, entryId: string) => hive.db.select({ teamId: teams.id, team: teams.name, slug: teams.slug })
  .from(keyShares).innerJoin(teams, eq(teams.id, keyShares.teamId)).where(eq(keyShares.entryId, entryId)).all();

/** A team's pool, for its page. */
export const poolOf = (hive: Hive, teamId: string) => hive.db.select({ entry: keyringEntries, by: users.displayName, byId: users.id })
  .from(keyShares).innerJoin(keyringEntries, eq(keyringEntries.id, keyShares.entryId)).innerJoin(users, eq(users.id, keyShares.sharedBy))
  .innerJoin(teamMembers, and(eq(teamMembers.teamId, keyShares.teamId), eq(teamMembers.userId, keyShares.sharedBy)))
  .where(eq(keyShares.teamId, teamId)).all()
  .map((r) => ({ entryId: r.entry.id, provider: r.entry.provider, name: provider(r.entry.provider)?.name ?? r.entry.provider, label: r.entry.label, by: r.by, byId: r.byId, enabled: r.entry.enabled, status: r.entry.status, usable: !cantShare(hive, r.entry) && r.entry.enabled }));
