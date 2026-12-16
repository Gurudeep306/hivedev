import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { passkeys, recoveryCodes, sessions, users } from '../db/schema.js';
import { otherSite } from '../auth/sites.js';
import { lockSession } from '../lib/lock.js';
import { endSession, markStepUp, requireStepUp, requireUser, revokeUserSessions, startSession, STEP_UP_MS } from '../auth/session.js';
import { DisplayName, Email, newRecoveryCodes, normCode, Password, Username } from '../auth/users.js';
import { audit } from '../lib/audit.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { offMessage } from '../auth/pending.js';
import { sha256 } from '../lib/ids.js';

const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
const failed = () => unauthorized('That username and password don’t match.');

const validZone = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export async function authRoutes(app: FastifyInstance) {
  const { db } = app.hive;

  app.get('/api/auth/me', async (req) => {
    const u = requireUser(req);
    const all = db.select({ rpId: passkeys.rpId }).from(passkeys).where(eq(passkeys.userId, u.id)).all();
    // Only passkeys made for this address count; ones from an old address are listed apart.
    const pk = all.filter((p) => !otherSite(p.rpId, app.hive)).length;
    const hasPassword = !!db.select({ p: users.passwordHash }).from(users).where(eq(users.id, u.id)).get()?.p;
    const codesLeft = db.select({ id: recoveryCodes.id }).from(recoveryCodes).where(and(eq(recoveryCodes.userId, u.id), isNull(recoveryCodes.usedAt))).all().length;
    const stepUpUntil = req.session?.stepUpAt ? req.session.stepUpAt + STEP_UP_MS : null;
    return { user: u, passkeys: pk, oldPasskeys: all.length - pk, site: app.hive.config.rpId, hasPassword, recoveryCodesLeft: codesLeft, stepUpUntil, sessionMethod: req.session?.method };
  });

  app.post('/api/auth/login', limited, async (req, reply) => {
    const body = z.object({ username: z.string().trim().toLowerCase().max(254), password: z.string().max(200) }).parse(req.body);
    // Email or username. An email shared by more than one account signs none of them in (use the username then).
    const byEmail = body.username.includes('@') ? db.select().from(users).where(sql`lower(${users.email}) = ${body.username}`).limit(2).all() : [];
    const u = byEmail.length ? (byEmail.length === 1 ? byEmail[0] : undefined) : db.select().from(users).where(eq(users.username, body.username)).get();
    const ok = await verifyPassword(body.password, u?.passwordHash);
    if (u && ok && u.disabledAt && offMessage(u)) { audit(req, 'auth.login_failed', u.id, { username: body.username, method: 'password', why: u.pendingAt ? 'pending' : 'banned' }, null); throw forbidden(offMessage(u)!); }
    if (!u || !ok || u.disabledAt) { audit(req, 'auth.login_failed', u?.id ?? null, { username: body.username, method: 'password' }, null); throw failed(); }
    startSession(req, reply, u.id, 'password', { stepUp: true });
    audit(req, 'auth.login', u.id, { method: 'password' }, u.id);
    return { ok: true };
  });

  app.post('/api/auth/recovery', limited, async (req, reply) => {
    const body = z.object({ username: z.string().trim().toLowerCase().max(64), code: z.string().max(40) }).parse(req.body);
    const u = db.select().from(users).where(eq(users.username, body.username)).get();
    const hit = u && !u.disabledAt && db.select().from(recoveryCodes).where(and(eq(recoveryCodes.userId, u.id), eq(recoveryCodes.codeHash, sha256(normCode(body.code))), isNull(recoveryCodes.usedAt))).get();
    if (!u || !hit) { audit(req, 'auth.login_failed', u?.id ?? null, { username: body.username, method: 'recovery' }, null); throw unauthorized('That recovery code didn’t work. Each code works once.'); }
    db.update(recoveryCodes).set({ usedAt: Date.now() }).where(eq(recoveryCodes.id, hit.id)).run();
    startSession(req, reply, u.id, 'recovery', { stepUp: true });
    audit(req, 'auth.recovery_used', u.id, {}, u.id);
    app.hive.bus.publish('security', { kind: 'recovery_used' }, { userId: u.id });
    return { ok: true, message: 'Signed in. Add a new passkey now, then make new recovery codes.' };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.user) audit(req, 'auth.logout', req.user.id);
    if (req.session) lockSession(app.hive, req.session.id);
    endSession(req, reply);
    return { ok: true };
  });

  /** Step-up with a password, for accounts that use one. Passkey step-up lives in passkeys.ts. */
  app.post('/api/auth/stepup/password', limited, async (req) => {
    const u = requireUser(req);
    const { password } = z.object({ password: z.string().max(200) }).parse(req.body);
    const row = db.select({ p: users.passwordHash }).from(users).where(eq(users.id, u.id)).get();
    if (!(await verifyPassword(password, row?.p))) { audit(req, 'auth.stepup_failed', u.id); throw unauthorized('That password isn’t right.'); }
    markStepUp(req);
    audit(req, 'auth.stepup', u.id, { method: 'password' });
    return { ok: true, stepUpUntil: Date.now() + STEP_UP_MS };
  });

  app.post('/api/auth/recovery-codes', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    const codes = newRecoveryCodes(app.hive, u.id);
    audit(req, 'auth.recovery_regenerated', u.id);
    return { recoveryCodes: codes };
  });

  app.post('/api/auth/password', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    const { password } = z.object({ password: Password }).parse(req.body);
    db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, u.id)).run();
    revokeUserSessions(req, u.id, req.session?.id);
    audit(req, 'auth.password_changed', u.id);
    return { ok: true };
  });

  app.delete('/api/auth/password', async (req) => {
    const u = requireUser(req);
    requireStepUp(req);
    if (!db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, u.id)).get()) throw badRequest('last_method', 'Add a passkey before removing your password.');
    db.update(users).set({ passwordHash: null }).where(eq(users.id, u.id)).run();
    audit(req, 'auth.password_removed', u.id);
    return { ok: true };
  });

  // Profile
  app.patch('/api/me', async (req) => {
    const u = requireUser(req);
    const body = z.object({ displayName: DisplayName.optional(), email: Email.nullable().optional(), theme: z.enum(['dark', 'light', 'system']).optional(), username: Username.optional(),
      timeZone: z.string().max(64).refine(validZone, 'Pick a time zone from the list.').nullable().optional() }).parse(req.body);
    if (body.username && body.username !== u.username && db.select({ id: users.id }).from(users).where(eq(users.username, body.username)).get()) throw badRequest('username_taken', 'That username is taken.');
    if (!Object.keys(body).length) return { ok: true }; // nothing to change
    db.update(users).set(body).where(eq(users.id, u.id)).run();
    audit(req, 'user.profile', u.id, { fields: Object.keys(body) });
    return { ok: true };
  });

  // Sessions and devices (your own)
  app.get('/api/sessions', async (req) => {
    const u = requireUser(req);
    const rows = db.select().from(sessions).where(eq(sessions.userId, u.id)).orderBy(desc(sessions.lastSeenAt)).all();
    return { sessions: rows.map((s) => ({ id: s.id.slice(0, 16), current: s.id === req.session?.id, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, method: s.method, userAgent: s.userAgent, ip: s.ip })) };
  });
  app.delete('/api/sessions/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string().min(8).max(16) }).parse(req.params);
    const mine = db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, u.id)).all().find((s) => s.id.startsWith(id));
    if (!mine) throw notFound();
    db.delete(sessions).where(and(eq(sessions.id, mine.id), eq(sessions.userId, u.id))).run();
    audit(req, 'session.revoked', u.id);
    return { ok: true };
  });
  app.post('/api/sessions/revoke-others', async (req) => {
    const u = requireUser(req);
    revokeUserSessions(req, u.id, req.session?.id);
    audit(req, 'session.revoked_others', u.id);
    return { ok: true };
  });
}
