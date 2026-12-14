import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { lockKeys, passkeys, vaultItems } from '../db/schema.js';

/**
 * Passkeys belong to one site name (the WebAuthn RP ID). When Hive moves to a new address,
 * passkeys made for the old one can't be used any more. At start-up:
 * - passkeys saved before this was recorded are marked with the site Hive runs under;
 * - a passkey lock made only with old passkeys is removed when nothing is locked with it
 *   (it could never be opened again, and it would block setting the lock up anew).
 */
export function settlePasskeySites(hive: Hive) {
  const { db, config } = hive;
  db.update(passkeys).set({ rpId: config.rpId }).where(isNull(passkeys.rpId)).run();
  const stale = db.select({ userId: lockKeys.userId, passkeyId: lockKeys.passkeyId, rpId: passkeys.rpId })
    .from(lockKeys).innerJoin(passkeys, eq(passkeys.id, lockKeys.passkeyId)).all();
  const byUser = new Map<string, { here: number; old: string[] }>();
  for (const s of stale) {
    const u = byUser.get(s.userId) ?? { here: 0, old: [] };
    if (s.rpId === config.rpId) u.here++; else u.old.push(s.passkeyId);
    byUser.set(s.userId, u);
  }
  for (const [userId, u] of byUser) {
    if (u.here || !u.old.length) continue;
    const locked = db.select({ id: vaultItems.id }).from(vaultItems).where(and(eq(vaultItems.userId, userId), eq(vaultItems.locked, true))).all().length;
    if (!locked) db.delete(lockKeys).where(and(eq(lockKeys.userId, userId), inArray(lockKeys.passkeyId, u.old))).run();
  }
}

/** Passkeys made for another site name than the one Hive runs under now. */
export const otherSite = (rpId: string | null, hive: Hive) => !!rpId && rpId !== hive.config.rpId;

