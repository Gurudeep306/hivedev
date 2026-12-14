import { and, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, vaultItems } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { openFor } from '../lib/vault.js';
import { provider } from './catalog.js';
import { baseOf, type Target } from './client.js';
import { refresh } from './fuel.js';

export type Entry = typeof keyringEntries.$inferSelect;

/** The secret behind an entry, opened with the owner's own key. Only ever used server-side for a request. */
export function targetFor(hive: Hive, entry: Entry): Target {
  const def = provider(entry.provider);
  if (!def) throw notFound('This source is no longer in the catalog.');
  if (!entry.vaultItemId) throw badRequest('no_key', 'This source has no key.');
  const item = hive.db.select().from(vaultItems).where(and(eq(vaultItems.id, entry.vaultItemId), eq(vaultItems.userId, entry.userId))).get();
  if (!item) throw badRequest('no_key', 'The key for this source was removed. Add it again.');
  return { def, secret: openFor(hive, entry.userId, item.id, item.sealed), baseUrl: baseOf(def, entry.baseUrl) };
}

export const refreshEntry = (hive: Hive, e: Entry) => refresh(hive, e, () => targetFor(hive, e));
