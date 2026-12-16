import { eq } from 'drizzle-orm';
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { Hive } from '../app.js';
import { challenges, passkeys } from '../db/schema.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

export const CHALLENGE_MS = 5 * 60_000;
type Kind = (typeof challenges.$inferInsert)['kind'];

export function saveChallenge(hive: Hive, kind: Kind, challenge: string, userId: string | null) {
  const id = newId('ch_');
  hive.db.insert(challenges).values({ id, kind, challenge, userId, expiresAt: Date.now() + CHALLENGE_MS }).run();
  return id;
}

/** Challenges are single use: read and delete together. */
export function takeChallenge(hive: Hive, id: string, kind: Kind, userId: string | null) {
  const row = hive.db.select().from(challenges).where(eq(challenges.id, id)).get();
  if (row) hive.db.delete(challenges).where(eq(challenges.id, id)).run();
  if (!row || row.kind !== kind || row.expiresAt < Date.now() || (userId !== null && row.userId !== userId)) throw badRequest('challenge', 'That request expired. Try again.');
  return row.challenge;
}

/** Checks a passkey assertion against a stored passkey and moves its counter on. */
export async function verifyAssertion(hive: Hive, pk: typeof passkeys.$inferSelect, response: AuthenticationResponseJSON, expectedChallenge: string, requireUV = false) {
  const v = await verifyAuthenticationResponse({
    response, expectedChallenge, expectedOrigin: hive.config.origin, expectedRPID: hive.config.rpId, requireUserVerification: requireUV,
    credential: { id: pk.id, publicKey: new Uint8Array(pk.publicKey), counter: pk.counter, transports: (pk.transports ?? undefined) as never },
  }).catch(() => ({ verified: false as const, authenticationInfo: null }));
  if (!v.verified) throw unauthorized('That passkey check failed. Try again.');
  hive.db.update(passkeys).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: Date.now() }).where(eq(passkeys.id, pk.id)).run();
}
