import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { invites, users } from '../db/schema.js';
import { requireRole, requireStepUp, startSession } from '../auth/session.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { createUser, DisplayName, Password, Username } from '../auth/users.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { newId, sha256, token } from '../lib/ids.js';

/** Invites are links you copy and send yourself (no email service). Admins invite members and viewers; only the owner invites admins. */
export async function inviteRoutes(app: FastifyInstance) {
  const { db, config } = app.hive;

  app.post('/api/invites', async (req) => {
    const me = requireRole(req, 'admin');
    const body = z.object({ role: z.enum(['admin', 'member', 'viewer']).default('member'), note: z.string().trim().max(80).optional(), days: z.number().int().min(1).max(30).default(7) }).parse(req.body);
    if (body.role === 'admin' && me.role !== 'owner') throw forbidden('Only the owner can invite admins.');
    const t = token(24), id = newId('inv_');
    db.insert(invites).values({ id, tokenHash: sha256(t), role: body.role, note: body.note ?? null, createdBy: me.id, expiresAt: Date.now() + body.days * 864e5 }).run();
    audit(req, 'invite.created', id, { role: body.role, days: body.days });
    return { id, url: `${config.origin}/invite/${t}`, expiresAt: Date.now() + body.days * 864e5 };
  });

  app.get('/api/invites', async (req) => {
    requireRole(req, 'admin');
    const rows = db.select({ i: invites, by: users.displayName }).from(invites).innerJoin(users, eq(users.id, invites.createdBy)).orderBy(desc(invites.createdAt)).all();
    const now = Date.now();
    return { invites: rows.map(({ i, by }) => ({ id: i.id, role: i.role, note: i.note, createdBy: by, createdAt: i.createdAt, expiresAt: i.expiresAt, status: i.usedAt ? 'used' : i.revokedAt ? 'revoked' : i.expiresAt < now ? 'expired' : 'open' })) };
  });

  app.delete('/api/invites/:id', async (req) => {
    const me = requireRole(req, 'admin');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const inv = db.select().from(invites).where(eq(invites.id, id)).get();
    if (!inv) throw notFound();
    if (inv.role === 'admin' && me.role !== 'owner') throw forbidden();
    db.update(invites).set({ revokedAt: Date.now() }).where(and(eq(invites.id, id), isNull(invites.usedAt))).run();
    audit(req, 'invite.revoked', id);
    return { ok: true };
  });

  // Sign-up: invite only unless the owner opens it. Open sign-up makes members, never admins.
  const signupOpen = () => getSetting<boolean>(db, 'signup.open') === true;
  app.get('/api/signup', async () => ({ open: signupOpen() }));
  app.patch('/api/admin/signup', async (req) => {
    const me = requireRole(req, 'owner');
    const { open } = z.object({ open: z.boolean() }).parse(req.body);
    if (open) requireStepUp(req);
    setSetting(db, 'signup.open', open);
    audit(req, open ? 'signup.opened' : 'signup.closed', me.id);
    return { open };
  });
  app.post('/api/signup', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!signupOpen()) throw forbidden('This Hive is invite only. Ask the owner for an invite link.');
    const body = z.object({ username: Username, displayName: DisplayName, password: Password }).parse(req.body);
    const id = await createUser(app.hive, { username: body.username, displayName: body.displayName, password: body.password, role: 'member' });
    startSession(req, reply, id, 'signup', { stepUp: true });
    audit(req, 'signup.joined', id, { role: 'member' }, id);
    app.hive.bus.publish('member.joined', { id, displayName: body.displayName, role: 'member' }, 'admins');
    return { ok: true, needsPasskey: true };
  });

  const openInvite = (t: string) => {
    const inv = db.select().from(invites).where(eq(invites.tokenHash, sha256(t))).get();
    if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt < Date.now()) return null;
    return inv;
  };

  app.get('/api/invites/open/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { token: t } = z.object({ token: z.string().max(100) }).parse(req.params);
    const inv = openInvite(t);
    if (!inv) return { valid: false };
    const by = db.select({ n: users.displayName }).from(users).where(eq(users.id, inv.createdBy)).get();
    return { valid: true, role: inv.role, invitedBy: by?.n, expiresAt: inv.expiresAt };
  });

  app.post('/api/invites/open/:token/accept', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { token: t } = z.object({ token: z.string().max(100) }).parse(req.params);
    const body = z.object({ username: Username, displayName: DisplayName, password: Password.optional() }).parse(req.body);
    const inv = openInvite(t);
    if (!inv) throw badRequest('invite_invalid', 'This invite has expired or was already used. Ask for a new one.');
    // Mark used first, inside a transaction, so one link can't create two accounts.
    const claimed = db.update(invites).set({ usedAt: Date.now() }).where(and(eq(invites.id, inv.id), isNull(invites.usedAt))).run();
    if (!claimed.changes) throw badRequest('invite_invalid', 'This invite was just used.');
    const id = await createUser(app.hive, { username: body.username, displayName: body.displayName, password: body.password ?? null, role: inv.role }).catch((e) => {
      db.update(invites).set({ usedAt: null }).where(eq(invites.id, inv.id)).run();
      throw e;
    });
    db.update(invites).set({ usedBy: id }).where(eq(invites.id, inv.id)).run();
    startSession(req, reply, id, 'invite', { stepUp: true });
    audit(req, 'invite.accepted', id, { role: inv.role, invite: inv.id }, id);
    app.hive.bus.publish('member.joined', { id, displayName: body.displayName, role: inv.role }, 'admins');
    return { ok: true, needsPasskey: true };
  });

}
