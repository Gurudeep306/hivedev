import type { FastifyInstance } from 'fastify';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { passkeys, sessions, users } from '../db/schema.js';
import { requireRole, requireStepUp, revokeUserSessions } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';

export async function adminUserRoutes(app: FastifyInstance) {
  const { db } = app.hive;

  app.get('/api/admin/users', async (req) => {
    requireRole(req, 'admin');
    const rows = db.select({
      id: users.id, username: users.username, displayName: users.displayName, role: users.role, createdAt: users.createdAt, disabledAt: users.disabledAt,
      passkeys: sql<number>`(select count(*) from ${passkeys} where ${passkeys.userId} = ${users.id})`,
      lastSeenAt: sql<number | null>`(select max(${sessions.lastSeenAt}) from ${sessions} where ${sessions.userId} = ${users.id})`,
    }).from(users).orderBy(desc(users.createdAt)).all();
    return { users: rows };
  });

  const target = (id: string) => { const u = db.select().from(users).where(eq(users.id, id)).get(); if (!u) throw notFound(); return u; };

  app.patch('/api/admin/users/:id', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { role } = z.object({ role: z.enum(['admin', 'member', 'viewer']) }).parse(req.body);
    const u = target(id);
    if (u.role === 'owner') throw forbidden('The owner’s role can’t be changed here.');
    if ((u.role === 'admin' || role === 'admin') && me.role !== 'owner') throw forbidden('Only the owner can change admins.');
    db.update(users).set({ role }).where(eq(users.id, id)).run();
    revokeUserSessions(req, id); // new role applies from their next sign-in
    audit(req, 'user.role_changed', id, { from: u.role, to: role });
    return { ok: true };
  });

  /** Offboarding: disables sign-in and ends every session. (Bridges and keys are revoked here too from phase 3–4.) */
  app.post('/api/admin/users/:id/disable', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (u.id === me.id) throw badRequest('self', 'You can’t disable your own account.');
    if (u.role === 'owner' || (u.role === 'admin' && me.role !== 'owner')) throw forbidden();
    db.update(users).set({ disabledAt: Date.now() }).where(eq(users.id, id)).run();
    revokeUserSessions(req, id);
    app.hive.bridges.disconnectUser(id, 'This account was disabled.');
    audit(req, 'user.disabled', id);
    app.hive.bus.publish('member.disabled', { id }, 'admins');
    return { ok: true };
  });

  app.post('/api/admin/users/:id/enable', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (u.role === 'admin' && me.role !== 'owner') throw forbidden();
    db.update(users).set({ disabledAt: null }).where(eq(users.id, id)).run();
    audit(req, 'user.enabled', id);
    return { ok: true };
  });
}
