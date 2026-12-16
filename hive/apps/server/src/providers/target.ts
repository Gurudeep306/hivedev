import { and, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, vaultItems } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { canOpen, openSecret } from '../lib/lock.js';
import { provider } from './catalog.js';
import { baseOf, type Target } from './client.js';
import { refresh } from './fuel.js';

export type Entry = typeof keyringEntries.$inferSelect;

/**
 * The secret behind an entry, opened with the owner's own key. Only ever used server-side for a request.
 * A passkey-locked key opens only with `sessionId` of a session that unlocked it; jobs pass none.
 */
export function targetFor(hive: Hive, entry: Entry, sessionId?: string): Target {
  const def = provider(entry.provider);
  if (!def) throw notFound('This source is no longer in the catalog.');
  if (!entry.vaultItemId) throw badRequest('no_key', 'This source has no key.');
  const item = hive.db.select().from(vaultItems).where(and(eq(vaultItems.id, entry.vaultItemId), eq(vaultItems.userId, entry.userId))).get();
  if (!item) throw badRequest('no_key', 'The key for this source was removed. Add it again.');
  return { def, secret: openSecret(hive, item, sessionId), baseUrl: baseOf(def, entry.baseUrl) };
}

/** Refreshes readings; reads a provider's usage API only when the key can be opened (never a locked key from a job). */
export function refreshEntry(hive: Hive, e: Entry, sessionId?: string) {
  const item = e.vaultItemId ? hive.db.select().from(vaultItems).where(and(eq(vaultItems.id, e.vaultItemId), eq(vaultItems.userId, e.userId))).get() : undefined;
  return refresh(hive, e, canOpen(hive, item, sessionId) ? () => targetFor(hive, e, sessionId) : undefined);
}

export const isLocked = (hive: Hive, e: Entry) => !!e.vaultItemId && !!hive.db.select({ l: vaultItems.locked }).from(vaultItems).where(eq(vaultItems.id, e.vaultItemId)).get()?.l;
