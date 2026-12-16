import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { generateAuthenticationOptions, type AuthenticationResponseJSON } from '@simplewebauthn/server';
import { lockKeys, passkeys, vaultItems } from '../db/schema.js';
import { otherSite } from '../auth/sites.js';
import { requireStepUp, requireUser } from '../auth/session.js';
import { saveChallenge, takeChallenge, verifyAssertion } from '../auth/webauthn.js';
import { audit } from '../lib/audit.js';
import { open, seal } from '../lib/crypto.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { kekFrom, lockSession, lockedError, openSecret, sealSecret, setUnlocked, unlockedKey, unlockedUntil, wrapAad } from '../lib/lock.js';

const Json = z.record(z.string(), z.unknown());
const Prf = z.string().regex(/^[A-Za-z0-9_-]+$/).max(100).optional();
const NO_PRF = 'This passkey or browser can’t lock keys (it has no PRF support). Try another passkey, or a recent Chrome, Edge or Safari.';

/** Passkey-locked keys: set up, unlock for this session, lock again, and lock or unlock single keys. */
export async function lockRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;
  const sid = (req: FastifyRequest) => req.session?.id;
  const enrolled = (userId: string) => db.select({ l: lockKeys, name: passkeys.name }).from(lockKeys).innerJoin(passkeys, eq(passkeys.id, lockKeys.passkeyId)).where(eq(lockKeys.userId, userId)).all();
  const prfBytes = (prf: string | undefined) => {
    const b = prf ? Buffer.from(prf, 'base64url') : null;
    if (!b || b.length !== 32) throw badRequest('prf_unsupported', NO_PRF);
    return b;
  };
  /** A passkey prompt that also asks each allowed passkey for its PRF output on its own salt. */
  const prfOptions = async (salts: Record<string, string>, transports: Map<string, string[] | null>) => {
    const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: 'required', allowCredentials: Object.keys(salts).map((id) => ({ id, transports: (transports.get(id) ?? undefined) as never })) });
    return { ...options, extensions: { prf: { evalByCredential: Object.fromEntries(Object.entries(salts).map(([id, s]) => [id, { first: s }])) } } };
  };
  const take = (req: FastifyRequest, challengeId: string, userId: string) => JSON.parse(takeChallenge(hive, challengeId, 'lock', userId)) as { challenge: string; salts: Record<string, string>; mode: 'enroll' | 'unlock' };
  const ownPasskey = async (userId: string, response: AuthenticationResponseJSON, salts: Record<string, string>, challenge: string) => {
    const id = String(response.id ?? '');
    const pk = db.select().from(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.userId, userId))).get();
    if (!pk || !salts[id]) throw unauthorized('Use one of the passkeys offered.');
    await verifyAssertion(hive, pk, response, challenge, true);
    return pk;
  };

  app.get('/api/lock', async (req) => {
    const u = requireUser(req);
    const e = enrolled(u.id);
    const lockedItems = db.select({ id: vaultItems.id }).from(vaultItems).where(and(eq(vaultItems.userId, u.id), eq(vaultItems.locked, true))).all().length;
    return { setUp: e.length > 0, passkeys: e.map((r) => ({ id: r.l.passkeyId, name: r.name, since: r.l.createdAt })), unlockedUntil: unlockedUntil(hive, sid(req), u.id), lockedItems };
  });

  // ── Set up: wrap your lock key with a passkey. The first passkey creates the lock key; more passkeys need it unlocked. ──
  app.post('/api/lock/enroll/options', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    const e = enrolled(u.id);
    if (e.length && !unlockedKey(hive, sid(req), u.id)) throw badRequest('unlock_first', 'Unlock your keys first, then add another passkey.');
    const done = new Set(e.map((r) => r.l.passkeyId));
    const mine = db.select().from(passkeys).where(eq(passkeys.userId, u.id)).all().filter((p) => !done.has(p.id) && !otherSite(p.rpId, hive));
    if (!mine.length) throw badRequest('no_passkey', e.length ? 'All your passkeys can already open your locked keys.' : 'Add a passkey first (Settings → Security).');
    const salts = Object.fromEntries(mine.map((p) => [p.id, randomBytes(32).toString('base64url')]));
    const options = await prfOptions(salts, new Map(mine.map((p) => [p.id, p.transports])));
    return { challengeId: saveChallenge(hive, 'lock', JSON.stringify({ challenge: options.challenge, salts, mode: 'enroll' }), u.id), options };
  });

  app.post('/api/lock/enroll/verify', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    const body = z.object({ challengeId: z.string(), response: Json, prf: Prf }).parse(req.body);
    const ch = take(req, body.challengeId, u.id);
    if (ch.mode !== 'enroll') throw badRequest('challenge', 'That request expired. Try again.');
    const pk = await ownPasskey(u.id, body.response as unknown as AuthenticationResponseJSON, ch.salts, ch.challenge);
    const prf = prfBytes(body.prf);
    const first = enrolled(u.id).length === 0;
    const key = first ? randomBytes(32) : unlockedKey(hive, sid(req), u.id);
    if (!key) throw badRequest('unlock_first', 'Unlock your keys first, then add another passkey.');
    const salt = Buffer.from(ch.salts[pk.id]!, 'base64url');
    db.insert(lockKeys).values({ passkeyId: pk.id, userId: u.id, salt, wrapped: seal(kekFrom(prf, salt), key, wrapAad(u.id, pk.id)) }).onConflictDoNothing().run();
    if (first) setUnlocked(hive, sid(req)!, u.id, key);
    audit(req, 'lock.enrolled', u.id, { passkey: pk.name });
    return { ok: true, unlockedUntil: unlockedUntil(hive, sid(req), u.id) };
  });

  // ── Unlock for this session ──
  app.post('/api/lock/unlock/options', async (req) => {
    const u = requireUser(req);
    const e = enrolled(u.id);
    if (!e.length) throw badRequest('not_set_up', 'Passkey-locked keys aren’t set up yet.');
    const salts = Object.fromEntries(e.map((r) => [r.l.passkeyId, r.l.salt.toString('base64url')]));
    const transports = new Map(db.select({ id: passkeys.id, t: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, u.id)).all().map((p) => [p.id, p.t]));
    const options = await prfOptions(salts, transports);
    return { challengeId: saveChallenge(hive, 'lock', JSON.stringify({ challenge: options.challenge, salts, mode: 'unlock' }), u.id), options };
  });

  app.post('/api/lock/unlock/verify', async (req) => {
    const u = requireUser(req);
    const body = z.object({ challengeId: z.string(), response: Json, prf: Prf }).parse(req.body);
    const ch = take(req, body.challengeId, u.id);
    if (ch.mode !== 'unlock') throw badRequest('challenge', 'That request expired. Try again.');
    const pk = await ownPasskey(u.id, body.response as unknown as AuthenticationResponseJSON, ch.salts, ch.challenge);
    const row = db.select().from(lockKeys).where(and(eq(lockKeys.passkeyId, pk.id), eq(lockKeys.userId, u.id))).get();
    if (!row) throw badRequest('not_set_up', 'That passkey can’t open your locked keys.');
    const kek = kekFrom(prfBytes(body.prf), row.salt);
    let key: Buffer;
    try { key = open(kek, row.wrapped, wrapAad(u.id, pk.id)); } catch {
      audit(req, 'lock.unlock_failed', u.id, { passkey: pk.name });
      throw badRequest('prf_mismatch', 'That passkey didn’t give the answer it gave at setup, so your keys stay locked.');
    }
    setUnlocked(hive, sid(req)!, u.id, key);
    audit(req, 'lock.unlocked', u.id, { passkey: pk.name });
    return { ok: true, unlockedUntil: unlockedUntil(hive, sid(req), u.id) };
  });

  app.post('/api/lock/lock', async (req) => {
    const u = requireUser(req);
    if (sid(req)) lockSession(hive, sid(req)!);
    audit(req, 'lock.locked', u.id);
    return { ok: true };
  });

  /** Lock or unlock one vault item (a Keyring key included). Both directions need your keys unlocked; unlocking for good also needs a fresh check. */
  app.post('/api/lock/items/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { locked } = z.object({ locked: z.boolean() }).parse(req.body);
    const item = db.select().from(vaultItems).where(and(eq(vaultItems.id, id), eq(vaultItems.userId, u.id))).get();
    if (!item) throw notFound();
    if (!enrolled(u.id).length) throw badRequest('not_set_up', 'Set up passkey-locked keys first.');
    if (!unlockedKey(hive, sid(req), u.id)) throw lockedError();
    if (!locked) requireStepUp(req);
    if (item.locked !== locked) {
      const plain = openSecret(hive, item, sid(req));
      db.update(vaultItems).set({ sealed: sealSecret(hive, u.id, id, plain, locked, sid(req)), locked, updatedAt: Date.now() }).where(and(eq(vaultItems.id, id), eq(vaultItems.userId, u.id))).run();
      audit(req, locked ? 'vault.locked' : 'vault.lock_removed', id, { name: item.name });
    }
    return { ok: true, locked };
  });
}
