import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Hive } from '../app.js';
import { recoveryCodes, users, type Role } from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';
import { badRequest } from '../lib/errors.js';
import { newId, sha256 } from '../lib/ids.js';
import { userKey } from '../lib/vault.js';

export const Username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{1,31}$/, 'Use 2–32 letters, numbers, dots, dashes or underscores.');
export const DisplayName = z.string().trim().min(1, 'Enter a name.').max(60);
export const Password = z.string().min(12, 'Use at least 12 characters.').max(200);
export const Email = z.string().trim().email().max(200);

export const userCount = (hive: Pick<Hive, 'db'>) => hive.db.select({ n: sql<number>`count(*)` }).from(users).get()!.n;

export async function createUser(hive: Pick<Hive, 'db' | 'instanceKey'>, input: { username: string; displayName: string; email?: string | null; password?: string | null; role: Role }) {
  if (hive.db.select({ id: users.id }).from(users).where(eq(users.username, input.username)).get()) throw badRequest('username_taken', 'That username is taken.');
  const id = newId('u_');
  hive.db.insert(users).values({
    id, username: input.username, displayName: input.displayName, email: input.email ?? null, role: input.role,
    passwordHash: input.password ? await hashPassword(input.password) : null, webauthnId: randomBytes(32).toString('base64url'),
  }).run();
  userKey(hive, id); // create the user's data key now
  return id;
}

/** 10 single-use codes like 7KQ4-M2XD-9HPA. Stored as hashes; shown to the user once. */
export function newRecoveryCodes(hive: Pick<Hive, 'db'>, userId: string): string[] {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: 10 }, () => {
    const b = randomBytes(12);
    const s = Array.from(b, (x) => alphabet[x % alphabet.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  });
  hive.db.transaction((tx) => {
    tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
    for (const c of codes) tx.insert(recoveryCodes).values({ id: newId('rc_'), userId, codeHash: sha256(normCode(c)) }).run();
  });
  return codes;
}
export const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
