import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { userKeys } from '../db/schema.js';
import { open, seal } from './crypto.js';

/** Each user has their own data key, wrapped by the instance key. Admins have no route to another user's key. */
export function userKey(hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string): Buffer {
  const row = hive.db.select().from(userKeys).where(eq(userKeys.userId, userId)).get();
  if (row) return open(hive.instanceKey, row.wrapped, `user-key:${userId}`);
  const key = randomBytes(32);
  hive.db.insert(userKeys).values({ userId, wrapped: seal(hive.instanceKey, key, `user-key:${userId}`) }).run();
  return key;
}
export const sealFor = (hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string, itemId: string, plain: string) => seal(userKey(hive, userId), Buffer.from(plain, 'utf8'), `vault:${userId}:${itemId}`);
export const openFor = (hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string, itemId: string, sealed: Buffer) => open(userKey(hive, userId), sealed, `vault:${userId}:${itemId}`).toString('utf8');
