import type { FastifyInstance } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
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
      id: users.id, username: users.username, displayName: users.displayName, role: users.role, createdAt: users.createdAt, disabledAt: users.disabledAt, pendingAt: users.pendingAt, bannedAt: users.bannedAt, banReason: users.banReason,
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
    if (u.bannedAt || u.pendingAt) throw badRequest('use_unban', u.bannedAt ? 'Lift the ban instead.' : 'Approve the request instead.');
    db.update(users).set({ disabledAt: null }).where(eq(users.id, id)).run();
    audit(req, 'user.enabled', id);
    return { ok: true };
  });

  // ── Sign-up with approval, and bans ──
  app.post('/api/admin/users/:id/approve', async (req) => {
    requireRole(req, 'admin');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (!u.pendingAt) throw badRequest('not_waiting', 'That account isn’t waiting for approval.');
    db.update(users).set({ pendingAt: null, disabledAt: null }).where(eq(users.id, id)).run();
    audit(req, 'signup.approved', id);
    app.hive.bus.publish('member.joined', { id, displayName: u.displayName, role: u.role }, 'admins');
    return { ok: true };
  });
  app.post('/api/admin/users/:id/decline', async (req) => {
    requireRole(req, 'admin');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (!u.pendingAt) throw badRequest('not_waiting', 'That account isn’t waiting for approval.');
    db.delete(users).where(eq(users.id, id)).run();
    audit(req, 'signup.declined', id, { username: u.username });
    return { ok: true };
  });
  app.post('/api/admin/users/:id/ban', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().max(200).default('') }).parse(req.body ?? {});
    const u = target(id);
    if (u.id === me.id) throw badRequest('self', 'You can’t ban yourself.');
    if (u.role === 'owner' || (u.role === 'admin' && me.role !== 'owner')) throw forbidden();
    const now = Date.now();
    db.update(users).set({ bannedAt: now, banReason: reason || null, disabledAt: now, pendingAt: null }).where(eq(users.id, id)).run();
    revokeUserSessions(req, id);
    app.hive.bridges.disconnectUser(id, 'This account was banned.');
    audit(req, 'user.banned', id, { reason: reason || null });
    app.hive.bus.publish('member.disabled', { id }, 'admins');
    return { ok: true };
  });
  app.post('/api/admin/users/:id/unban', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (u.role === 'owner' || (u.role === 'admin' && me.role !== 'owner')) throw forbidden();
    if (!u.bannedAt) throw badRequest('not_banned', 'That account isn’t banned.');
    db.update(users).set({ bannedAt: null, banReason: null, disabledAt: null }).where(eq(users.id, id)).run();
    audit(req, 'user.unbanned', id);
    return { ok: true };
  });

  /** Who may act on whom: nobody on the owner, only the owner on admins. */
  const mayManage = (me: { id: string; role: string }, u: { role: string }) => u.role !== 'owner' && (u.role !== 'admin' || me.role === 'owner');

  // ── Sessions and devices of any person ──
  app.get('/api/admin/users/:id/sessions', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const me = requireRole(req, 'admin');
    if (me.id !== id && !mayManage(me, target(id))) throw forbidden('Only the owner can see this person’s sessions.');
    const rows = db.select({ id: sessions.id, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt, method: sessions.method, userAgent: sessions.userAgent, ip: sessions.ip })
      .from(sessions).where(eq(sessions.userId, id)).orderBy(desc(sessions.lastSeenAt)).all();
    return { sessions: rows.map((r) => ({ ...r, current: r.id === req.session?.id })) };
  });
  app.delete('/api/admin/users/:id/sessions/:sid', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id, sid } = z.object({ id: z.string(), sid: z.string() }).parse(req.params);
    const u = target(id);
    if (u.id !== me.id && !mayManage(me, u)) throw forbidden();
    const r = db.delete(sessions).where(and(eq(sessions.id, sid), eq(sessions.userId, id))).run();
    if (!r.changes) throw notFound('That session has already ended.');
    audit(req, 'user.session_ended', id);
    return { ok: true };
  });

  // ── Export: everything one person owns, as JSON. Secrets are named, never included. ──
  const HIDDEN = /^(password_hash|webauthn_id|sealed|wrapped|token_hash|code_hash|public_key|p256dh|auth|endpoint)$/;
  const PERSONAL = ['users', 'sessions', 'passkeys', 'vault_items', 'keyring_entries', 'fuel_readings', 'fuel_alerts', 'ledger', 'bridges', 'exam_results', 'projects', 'project_members', 'work_orders', 'runs', 'playbooks', 'inbox_items', 'dossier_entries', 'push_subscriptions', 'scout_messages', 'audit_log'];
  app.get('/api/admin/users/:id/export', async (req, reply) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const u = target(id);
    if (u.id !== me.id && u.role === 'owner') throw forbidden('Only the owner can export the owner.');
    const c = db.$client;
    const tables: Record<string, unknown[]> = {};
    for (const t of PERSONAL) {
      const cols = (c.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((x) => x.name);
      const by = t === 'users' ? 'id' : t === 'projects' ? 'owner_id' : t === 'audit_log' ? 'actor_id' : 'user_id';
      if (!cols.includes(by)) continue;
      tables[t] = (c.prepare(`select * from ${t} where ${by} = ?`).all(id) as Record<string, unknown>[])
        .map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, HIDDEN.test(k) && v != null ? '[not exported]' : v])));
    }
    audit(req, 'user.exported', id);
    reply.header('content-disposition', `attachment; filename="hive-${u.username}-export.json"`);
    return { exportedAt: new Date().toISOString(), person: { id: u.id, username: u.username, displayName: u.displayName, role: u.role }, note: 'Secrets, password and key material are listed but not included.', tables };
  });

  // ── Deletion: their shared work goes to someone you pick; everything personal goes. ──
  app.delete('/api/admin/users/:id', async (req) => {
    const me = requireRole(req, 'admin');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { handTo } = z.object({ handTo: z.string() }).parse(req.body ?? {});
    const u = target(id);
    if (u.id === me.id) throw badRequest('self', 'You can’t delete your own account.');
    if (!mayManage(me, u)) throw forbidden();
    const heir = target(handTo);
    if (heir.id === id || heir.disabledAt || heir.role === 'viewer') throw badRequest('handTo', 'Pick an active member or admin to take over their projects and runs.');
    // Stop their active runs first: their agents and keys go with them.
    for (const r of app.hive.db.$client.prepare("select id from runs where user_id = ? and state in ('running','waiting','paused') and ended_at is null").all(id) as { id: string }[]) {
      const run = app.hive.engine.get(r.id); if (run) app.hive.engine.cancel(run, me.id, 'Stopped: the person who started it was removed');
    }
    revokeUserSessions(req, id);
    app.hive.bridges.disconnectUser(id, 'This account was deleted.');
    const c = db.$client;
    const moved = c.transaction(() => {
      const n = (sqlText: string, ...a: unknown[]) => c.prepare(sqlText).run(...a).changes;
      const out = {
        projects: n('update projects set owner_id = ? where owner_id = ?', handTo, id),
        workOrders: n('update work_orders set user_id = ? where user_id = ?', handTo, id),
        runs: n('update runs set user_id = ? where user_id = ?', handTo, id),
        // A Playbook was signed by them: it moves, unsigned and off, until the new person signs it.
        playbooks: n('update playbooks set user_id = ?, signed_at = null, enabled = 0, next_run_at = null where user_id = ?', handTo, id),
      };
      n('update work_orders set signed_by = ? where signed_by = ?', handTo, id);
      n('update dossier_entries set user_id = ? where user_id = ?', handTo, id);
      // The new person joins each moved project (as its owner where they took it over).
      for (const p of c.prepare('select project_id, role from project_members where user_id = ?').all(id) as { project_id: string; role: string }[]) {
        n("insert into project_members (project_id, user_id, role, added_at) values (?, ?, ?, ?) on conflict do update set role = case when excluded.role = 'owner' then 'owner' else project_members.role end", p.project_id, handTo, p.role, Date.now());
      }
      n('update invites set used_by = null where used_by = ?', id);
      n('update invites set created_by = ? where created_by = ?', handTo, id);
      n('delete from challenges where user_id = ?', id);
      n('delete from settings where key = ?', `scout.${id}`);
      n('delete from settings where key = ?', `memory.${id}`);
      n('delete from settings where key = ?', `chat.prefs.${id}`);
      n('delete from settings where key in (?, ?)', `box.${id}`, `box.gh.${id}`); // cloud box record and GitHub sign-in (the box itself is in their GitHub account)
      n('delete from users where id = ?', id);
      return out;
    })();
    audit(req, 'user.deleted', id, { username: u.username, handedTo: heir.username, ...moved });
    app.hive.bus.publish('member.deleted', { id }, 'admins');
    return { ok: true, handedTo: heir.username, ...moved };
  });
}
