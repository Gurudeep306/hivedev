import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { challenges, passkeys, users } from '../db/schema.js';
import { markStepUp, requireStepUp, requireUser, startSession, STEP_UP_MS } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

const CHALLENGE_MS = 5 * 60_000;
const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
const Json = z.record(z.string(), z.unknown());

export async function passkeyRoutes(app: FastifyInstance) {
  const { db, config } = app.hive;
  const rp = { rpID: config.rpId, expectedOrigin: config.origin };

  const saveChallenge = (kind: 'register' | 'login' | 'stepup', challenge: string, userId: string | null) => {
    const id = newId('ch_');
    db.insert(challenges).values({ id, kind, challenge, userId, expiresAt: Date.now() + CHALLENGE_MS }).run();
    return id;
  };
  /** Challenges are single use: read and delete together. */
  const takeChallenge = (id: string, kind: string, userId: string | null) => {
    const row = db.select().from(challenges).where(eq(challenges.id, id)).get();
    if (row) db.delete(challenges).where(eq(challenges.id, id)).run();
    if (!row || row.kind !== kind || row.expiresAt < Date.now() || (userId !== null && row.userId !== userId)) throw badRequest('challenge', 'That request expired. Try again.');
    return row.challenge;
  };
  const userPasskeys = (userId: string) => db.select().from(passkeys).where(eq(passkeys.userId, userId)).all();

  // ── Add a passkey to your account ──
  app.post('/api/passkeys/register/options', async (req) => {
    const u = requireUser(req);
    // Adding a sign-in method is sensitive: it needs a fresh check (every new session starts with one).
    requireStepUp(req);
    const row = db.select({ webauthnId: users.webauthnId }).from(users).where(eq(users.id, u.id)).get()!;
    const options = await generateRegistrationOptions({
      rpName: config.name, rpID: config.rpId, userName: u.username, userDisplayName: u.displayName,
      userID: Buffer.from(row.webauthnId, 'base64url'), attestationType: 'none',
      excludeCredentials: userPasskeys(u.id).map((p) => ({ id: p.id, transports: p.transports ?? undefined })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      extensions: { credProps: true } as never,
    });
    return { challengeId: saveChallenge('register', options.challenge, u.id), options };
  });

  app.post('/api/passkeys/register/verify', async (req) => {
    const u = requireUser(req);
    const body = z.object({ challengeId: z.string(), response: Json, name: z.string().trim().max(60).optional() }).parse(req.body);
    const expectedChallenge = takeChallenge(body.challengeId, 'register', u.id);
    const v = await verifyRegistrationResponse({ response: body.response as unknown as RegistrationResponseJSON, expectedChallenge, expectedOrigin: rp.expectedOrigin, expectedRPID: rp.rpID, requireUserVerification: false })
      .catch((e: Error) => { throw badRequest('passkey_invalid', `The passkey couldn’t be checked: ${e.message}`); });
    if (!v.verified) throw badRequest('passkey_invalid', 'The passkey couldn’t be checked.');
    const c = v.registrationInfo.credential;
    if (db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.id, c.id)).get()) throw badRequest('passkey_exists', 'That passkey is already added.');
    const name = body.name || guessName(req, v.registrationInfo.credentialDeviceType);
    db.insert(passkeys).values({ id: c.id, userId: u.id, publicKey: Buffer.from(c.publicKey), counter: c.counter, transports: (c.transports as string[] | undefined) ?? null, deviceType: v.registrationInfo.credentialDeviceType, backedUp: v.registrationInfo.credentialBackedUp, name }).run();
    audit(req, 'passkey.added', u.id, { name });
    return { ok: true, id: c.id, name };
  });

  // ── Sign in with a passkey (usernameless: the browser offers the saved passkeys) ──
  app.post('/api/passkeys/login/options', limited, async () => {
    const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: 'preferred' });
    return { challengeId: saveChallenge('login', options.challenge, null), options };
  });

  app.post('/api/passkeys/login/verify', limited, async (req, reply) => {
    const body = z.object({ challengeId: z.string(), response: Json }).parse(req.body);
    const expectedChallenge = takeChallenge(body.challengeId, 'login', null);
    const response = body.response as unknown as AuthenticationResponseJSON;
    const pk = db.select().from(passkeys).where(eq(passkeys.id, String(response.id ?? ''))).get();
    const user = pk && db.select().from(users).where(eq(users.id, pk.userId)).get();
    if (!pk || !user || user.disabledAt) { audit(req, 'auth.login_failed', null, { method: 'passkey' }, null); throw unauthorized('That passkey isn’t registered here.'); }
    await check(pk, response, expectedChallenge);
    startSession(req, reply, user.id, 'passkey', { stepUp: true });
    audit(req, 'auth.login', user.id, { method: 'passkey', passkey: pk.name }, user.id);
    return { ok: true };
  });

  // ── Step-up: prove it's you again before something sensitive ──
  app.post('/api/passkeys/stepup/options', async (req) => {
    const u = requireUser(req);
    const mine = userPasskeys(u.id);
    if (!mine.length) throw badRequest('no_passkey', 'This account has no passkey. Use your password instead.');
    const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: 'required', allowCredentials: mine.map((p) => ({ id: p.id, transports: (p.transports ?? undefined) as never })) });
    return { challengeId: saveChallenge('stepup', options.challenge, u.id), options };
  });

  app.post('/api/passkeys/stepup/verify', async (req) => {
    const u = requireUser(req);
    const body = z.object({ challengeId: z.string(), response: Json }).parse(req.body);
    const expectedChallenge = takeChallenge(body.challengeId, 'stepup', u.id);
    const response = body.response as unknown as AuthenticationResponseJSON;
    const pk = db.select().from(passkeys).where(and(eq(passkeys.id, String(response.id ?? '')), eq(passkeys.userId, u.id))).get();
    if (!pk) throw unauthorized('Use one of your own passkeys.');
    await check(pk, response, expectedChallenge, true);
    markStepUp(req);
    audit(req, 'auth.stepup', u.id, { method: 'passkey' });
    return { ok: true, stepUpUntil: Date.now() + STEP_UP_MS };
  });

  // ── Manage your passkeys ──
  app.get('/api/passkeys', async (req) => {
    const u = requireUser(req);
    return { passkeys: userPasskeys(u.id).map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt, backedUp: p.backedUp, deviceType: p.deviceType })) };
  });
  app.patch('/api/passkeys/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
    const r = db.update(passkeys).set({ name }).where(and(eq(passkeys.id, id), eq(passkeys.userId, u.id))).run();
    if (!r.changes) throw notFound();
    audit(req, 'passkey.renamed', u.id, { name });
    return { ok: true };
  });
  app.delete('/api/passkeys/:id', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const mine = userPasskeys(u.id);
    const hasPassword = !!db.select({ p: users.passwordHash }).from(users).where(eq(users.id, u.id)).get()?.p;
    if (!mine.some((p) => p.id === id)) throw notFound();
    if (mine.length === 1 && !hasPassword) throw badRequest('last_method', 'This is your only way to sign in. Add another passkey or a password first.');
    db.delete(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.userId, u.id))).run();
    audit(req, 'passkey.removed', u.id);
    return { ok: true };
  });

  async function check(pk: typeof passkeys.$inferSelect, response: AuthenticationResponseJSON, expectedChallenge: string, requireUV = false) {
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge, expectedOrigin: rp.expectedOrigin, expectedRPID: rp.rpID, requireUserVerification: requireUV,
      credential: { id: pk.id, publicKey: new Uint8Array(pk.publicKey), counter: pk.counter, transports: (pk.transports ?? undefined) as never },
    }).catch(() => ({ verified: false as const, authenticationInfo: null }));
    if (!v.verified) throw unauthorized('That passkey check failed. Try again.');
    db.update(passkeys).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: Date.now() }).where(eq(passkeys.id, pk.id)).run();
  }
}

function guessName(req: FastifyRequest, deviceType: string) {
  const ua = String(req.headers['user-agent'] ?? '');
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac OS/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  return deviceType === 'multiDevice' ? `${os} · synced passkey` : `${os} · security key`;
}
