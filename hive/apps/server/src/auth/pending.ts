// Accounts waiting for approval (sign-up "with approval"). They exist but stay switched off until an admin approves.
import { and, inArray, isNull } from 'drizzle-orm';
import { eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { users } from '../db/schema.js';

export function markPending(hive: Hive, id: string, displayName: string) {
  const now = Date.now();
  hive.db.update(users).set({ pendingAt: now, disabledAt: now }).where(eq(users.id, id)).run();
  const admins = hive.db.select({ id: users.id }).from(users).where(and(inArray(users.role, ['owner', 'admin']), isNull(users.disabledAt))).all();
  for (const a of admins) hive.engine.inbox.notify(a.id, `${displayName} asked to join`, { topic: 'people', body: 'Approve or turn down the request in Admin panel → People.', ref: { link: '/admin#people' } });
  hive.bus.publish('member.waiting', { id, displayName }, 'admins');
}

/** The plain message a waiting or banned account sees when it tries to sign in. */
export function offMessage(u: { pendingAt: number | null; bannedAt: number | null }) {
  if (u.pendingAt) return 'Your account is waiting for an admin to approve it. You can sign in once they do.';
  if (u.bannedAt) return 'This account has been banned from this Hive.';
  return null;
}
