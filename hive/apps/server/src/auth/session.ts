import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, lt } from 'drizzle-orm';
import { sessions, users, type Role } from '../db/schema.js';
import { sha256, token } from '../lib/ids.js';
import { lockSession } from '../lib/lock.js';
import { forbidden, HttpError, stepUpRequired, unauthorized } from '../lib/errors.js';
import { passkeyOnly } from '../lib/policy.js';

export const SESSION_DAYS = 30;
export const IDLE_DAYS = 14;
export const STEP_UP_MS = 10 * 60_000;
const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export type SessionUser = { id: string; username: string; displayName: string; role: Role; theme: string; email: string | null; timeZone: string | null };
export type SessionInfo = { id: string; stepUpAt: number | null; method: string; createdAt: number };

export const cookieName = (secure: boolean) => (secure ? '__Host-hive' : 'hive');

export function startSession(req: FastifyRequest, reply: FastifyReply, userId: string, method: string, opts: { stepUp?: boolean } = {}) {
  const { db, config } = req.server.hive;
  const t = token(32), now = Date.now();
  db.insert(sessions).values({
    id: sha256(t), userId, method, lastSeenAt: now, expiresAt: now + SESSION_DAYS * 864e5,
    stepUpAt: opts.stepUp ? now : null, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300), ip: req.ip,
  }).run();
  reply.setCookie(cookieName(config.secureCookies), t, {
    path: '/', httpOnly: true, sameSite: 'strict', secure: config.secureCookies, maxAge: SESSION_DAYS * 86400,
  });
}

export function endSession(req: FastifyRequest, reply: FastifyReply) {
  const { db, config } = req.server.hive;
  if (req.session) db.delete(sessions).where(eq(sessions.id, req.session.id)).run();
  reply.clearCookie(cookieName(config.secureCookies), { path: '/' });
}

/** onRequest hook: reads the cookie and attaches req.user / req.session. */
export async function loadSession(req: FastifyRequest) {
  const { db, config } = req.server.hive;
  const raw = req.cookies[cookieName(config.secureCookies)];
  if (!raw) return;
  const id = sha256(raw), now = Date.now();
  const row = db.select({ s: sessions, u: users }).from(sessions).innerJoin(users, eq(users.id, sessions.userId)).where(eq(sessions.id, id)).get();
  if (!row || row.s.expiresAt < now || row.s.lastSeenAt < now - IDLE_DAYS * 864e5 || row.u.disabledAt) return;
  if (now - row.s.lastSeenAt > 60_000) db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id)).run();
  req.user = { id: row.u.id, username: row.u.username, displayName: row.u.displayName, role: row.u.role, theme: row.u.theme, email: row.u.email, timeZone: row.u.timeZone };
  req.session = { id, stepUpAt: row.s.stepUpAt, method: row.s.method, createdAt: row.s.createdAt };
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
export function requireRole(req: FastifyRequest, role: Role): SessionUser {
  const u = requireUser(req);
  if (RANK[u.role] < RANK[role]) throw forbidden();
  // When the owner turns on passkey-only admin access, admin powers need a passkey sign-in (the owner may also use a recovery code).
  if (RANK[role] >= RANK.admin && passkeyOnly(req.server.hive)) {
    const m = req.session?.method;
    if (m !== 'passkey' && !(u.role === 'owner' && m === 'recovery')) throw new HttpError(403, 'passkey_required', 'Admin tools need a passkey sign-in on this Hive. Sign out, then sign in with your passkey.');
  }
  return u;
}
export const atLeast = (have: Role, want: Role) => RANK[have] >= RANK[want];

/** Sensitive actions need a fresh passkey (or password) check within the last 10 minutes. */
export function requireStepUp(req: FastifyRequest) {
  requireUser(req);
  if (!req.session?.stepUpAt || Date.now() - req.session.stepUpAt > STEP_UP_MS) throw stepUpRequired();
}
export function markStepUp(req: FastifyRequest) {
  if (!req.session) return;
  const now = Date.now();
  req.server.hive.db.update(sessions).set({ stepUpAt: now }).where(eq(sessions.id, req.session.id)).run();
  req.session.stepUpAt = now;
}

export function revokeUserSessions(req: FastifyRequest, userId: string, exceptId?: string) {
  const { db } = req.server.hive;
  const all = db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId)).all();
  for (const s of all) if (s.id !== exceptId) { db.delete(sessions).where(and(eq(sessions.id, s.id), eq(sessions.userId, userId))).run(); lockSession(req.server.hive, s.id); }
}

export function pruneSessions(req: { server: FastifyRequest['server'] }) {
  req.server.hive.db.delete(sessions).where(lt(sessions.expiresAt, Date.now())).run();
}
