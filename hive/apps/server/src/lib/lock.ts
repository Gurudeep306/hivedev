import { hkdfSync } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { vaultItems } from '../db/schema.js';
import { HttpError } from './errors.js';
import { open, seal } from './crypto.js';
import { openFor, sealFor } from './vault.js';

/**
 * Passkey-locked keys (FINAL-PLAN §10.1, K8).
 *
 * Each user who turns this on gets one random lock key. It is stored only wrapped, once per enrolled passkey, with
 * a key derived from that passkey's PRF output (WebAuthn `prf` extension) and a per-passkey salt. Locked vault items
 * are sealed with the lock key, so the database plus the instance key cannot open them.
 *
 * Unlocking sends the PRF output to the server once; the server unwraps the lock key and keeps it in memory for
 * this session only (never on disk), until you lock again, sign out, the time runs out or the server restarts.
 * Unattended work has no session, so it can never use a locked key.
 */
export const UNLOCK_MS = 12 * 3600_000;

export const kekFrom = (prf: Buffer, salt: Buffer) => Buffer.from(hkdfSync('sha256', prf, salt, 'hive:lock-kek', 32));
export const wrapAad = (userId: string, passkeyId: string) => `lock:${userId}:${passkeyId}`;
const itemAad = (userId: string, itemId: string) => `locked:${userId}:${itemId}`;

export function unlockedKey(hive: Hive, sessionId: string | undefined, userId: string): Buffer | null {
  if (!sessionId) return null;
  const u = hive.unlocks.get(sessionId);
  if (!u || u.userId !== userId) return null;
  if (u.until < Date.now()) { lockSession(hive, sessionId); return null; }
  return u.key;
}
export const unlockedUntil = (hive: Hive, sessionId: string | undefined, userId: string) =>
  unlockedKey(hive, sessionId, userId) ? hive.unlocks.get(sessionId!)!.until : null;

export function setUnlocked(hive: Hive, sessionId: string, userId: string, key: Buffer) {
  lockSession(hive, sessionId);
  hive.unlocks.set(sessionId, { userId, key, until: Date.now() + UNLOCK_MS });
}
export function lockSession(hive: Hive, sessionId: string) {
  const u = hive.unlocks.get(sessionId);
  if (u) { u.key.fill(0); hive.unlocks.delete(sessionId); }
}
/** Locks every session except those of `keepUserId` (break-glass), or of one user. */
export function lockWhere(hive: Hive, test: (userId: string) => boolean) {
  for (const [sid, u] of hive.unlocks) if (test(u.userId)) lockSession(hive, sid);
}
export function pruneUnlocks(hive: Hive) {
  const now = Date.now();
  for (const [sid, u] of hive.unlocks) if (u.until < now) lockSession(hive, sid);
}

export const lockedError = () => new HttpError(423, 'locked', 'This key is locked with your passkey. Unlock your keys to use it.');

type Item = Pick<typeof vaultItems.$inferSelect, 'id' | 'userId' | 'sealed' | 'locked'>;

/** Opens a vault item: plain items with the user's data key, locked items only in a session that unlocked them. */
export function openSecret(hive: Hive, item: Item, sessionId?: string): string {
  if (!item.locked) return openFor(hive, item.userId, item.id, item.sealed);
  const key = unlockedKey(hive, sessionId, item.userId);
  if (!key) throw lockedError();
  return open(key, item.sealed, itemAad(item.userId, item.id)).toString('utf8');
}
export function sealSecret(hive: Hive, userId: string, itemId: string, plain: string, locked: boolean, sessionId?: string): Buffer {
  if (!locked) return sealFor(hive, userId, itemId, plain);
  const key = unlockedKey(hive, sessionId, userId);
  if (!key) throw lockedError();
  return seal(key, Buffer.from(plain, 'utf8'), itemAad(userId, itemId));
}
export const canOpen = (hive: Hive, item: Item | undefined, sessionId?: string) => !!item && (!item.locked || !!unlockedKey(hive, sessionId, item.userId));

export function itemOf(hive: Hive, userId: string, itemId: string | null) {
  if (!itemId) return undefined;
  return hive.db.select().from(vaultItems).where(and(eq(vaultItems.id, itemId), eq(vaultItems.userId, userId))).get();
}
