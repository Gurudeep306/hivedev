import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { users } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { deleteSetting, setSetting } from '../lib/settings.js';
import { eraseUser } from '../lib/erase.js';
import { provider } from '../providers/catalog.js';
import { PLAN_NAMES } from '../chat/chat.js';
import { aiChoices, announcement, limitFor, limitsOf, passkeyOnly, retentionOf, retentionPreview, runRetention, usedToday, weeklyOf, type Limits } from '../lib/policy.js';

/** A name for an AI id as limits use it: a provider, Hive free or a plan program. */
export const aiName = (id: string) => (id === 'house' ? 'Hive free' : id.startsWith('plan:') ? `${PLAN_NAMES[id.slice(5) as keyof typeof PLAN_NAMES] ?? id.slice(5)} plan` : provider(id)?.name ?? id);

const Daily = z.number().int().min(1).max(100_000).nullable();
const Ais = z.array(z.string().max(60)).max(60).nullable();

/** Admin → policies: limits, the announcement, passkey-only admin, retention and the weekly summary. */
export async function adminPolicyRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;

  app.get('/api/admin/policy', async (req) => {
    requireRole(req, 'admin');
    const people = db.select({ id: users.id, username: users.username, displayName: users.displayName, role: users.role, disabledAt: users.disabledAt }).from(users).all()
      .filter((p) => p.role === 'member' || p.role === 'viewer')
      .map((p) => ({ ...p, today: usedToday(hive, p.id) }));
    return {
      limits: limitsOf(hive), choices: aiChoices(hive).map((id) => ({ id, name: aiName(id) })), people,
      announcement: announcement(hive), passkeyOnly: passkeyOnly(hive),
      retention: retentionOf(hive), preview: retentionPreview(hive), weekly: weeklyOf(hive),
      sessionMethod: req.session?.method ?? null,
    };
  });

  app.put('/api/admin/limits', async (req) => {
    requireRole(req, 'admin');
    const b = z.object({
      all: z.object({ daily: Daily, ais: Ais }).strict(),
      people: z.record(z.string().max(40), z.object({ daily: Daily.optional(), ais: Ais.optional() }).strict()).refine((r) => Object.keys(r).length <= 500),
    }).strict().parse(req.body) as Limits;
    const ids = new Set(db.select({ id: users.id }).from(users).all().map((u) => u.id));
    for (const k of Object.keys(b.people)) if (!ids.has(k) || !Object.keys(b.people[k]!).length) delete b.people[k];
    setSetting(db, 'admin.limits', b);
    audit(req, 'admin.limits_changed', null, { daily: b.all.daily, ais: b.all.ais?.length ?? null, people: Object.keys(b.people).length });
    return { ok: true, limits: b };
  });

  // ── Announcement ──
  app.get('/api/announcement', async (req) => { requireUser(req); return { announcement: announcement(hive) }; });
  app.put('/api/admin/announcement', async (req) => {
    requireRole(req, 'admin');
    const b = z.object({ text: z.string().trim().min(1).max(280), tone: z.enum(['info', 'warn']), until: z.number().int().nullable() }).strict().parse(req.body);
    if (b.until && b.until < Date.now()) throw badRequest('until', 'Pick an end time in the future.');
    const a = { id: newId('an_'), ...b, at: Date.now() };
    setSetting(db, 'admin.announce', a);
    audit(req, 'admin.announced', null, { tone: b.tone, until: b.until });
    hive.bus.publish('announcement', { id: a.id }, 'all');
    return { ok: true, announcement: a };
  });
  app.delete('/api/admin/announcement', async (req) => {
    requireRole(req, 'admin');
    deleteSetting(db, 'admin.announce');
    audit(req, 'admin.announcement_removed');
    hive.bus.publish('announcement', { id: null }, 'all');
    return { ok: true };
  });

  // ── Passkey-only admin access (owner) ──
  app.put('/api/admin/passkey-only', async (req) => {
    const me = requireRole(req, 'admin');
    if (me.role !== 'owner') throw forbidden('Only the owner can change this.');
    requireStepUp(req);
    const { on } = z.object({ on: z.boolean() }).strict().parse(req.body);
    if (on && req.session?.method !== 'passkey') throw badRequest('passkey_session', 'Sign in with your passkey first, so turning this on can’t lock you out.');
    setSetting(db, 'admin.passkeyOnly', on);
    audit(req, on ? 'admin.passkey_only_on' : 'admin.passkey_only_off');
    return { ok: true, passkeyOnly: on };
  });

  // ── Retention (owner) ──
  const Days = z.number().int().min(7).max(3650).nullable();
  app.put('/api/admin/retention', async (req) => {
    const me = requireRole(req, 'admin');
    if (me.role !== 'owner') throw forbidden('Only the owner can change how long data is kept.');
    requireStepUp(req);
    const b = z.object({ chatsDays: Days, disabledDays: Days }).strict().parse(req.body);
    const r = { ...retentionOf(hive), ...b };
    setSetting(db, 'admin.retention', r);
    audit(req, 'admin.retention_changed', null, b);
    return { ok: true, retention: r, preview: retentionPreview(hive, r) };
  });
  app.post('/api/admin/retention/run', async (req) => {
    const me = requireRole(req, 'admin');
    if (me.role !== 'owner') throw forbidden('Only the owner can run this.');
    requireStepUp(req);
    const result = runRetention(hive, (id, to) => eraseUser(hive, id, to, me.id), me.id);
    return { ok: true, ...result };
  });

  // ── Weekly summary ──
  app.put('/api/admin/weekly', async (req) => {
    requireRole(req, 'admin');
    const { on } = z.object({ on: z.boolean() }).strict().parse(req.body);
    setSetting(db, 'admin.weekly', { ...weeklyOf(hive), on });
    audit(req, on ? 'admin.weekly_on' : 'admin.weekly_off');
    return { ok: true };
  });

  // ── Your own limit (for the chat screen) ──
  app.get('/api/me/limit', async (req) => {
    const u = requireUser(req);
    const l = limitFor(hive, u.id);
    return { daily: l?.daily ?? null, ais: l?.ais ?? null, today: l?.daily != null ? usedToday(hive, u.id) : null };
  });
}
