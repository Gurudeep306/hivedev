import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { setSetting } from '../lib/settings.js';
import { scoutSettings } from '../scout/scout.js';
import { planFor } from '../scout/helper.js';

/** Scout: your conversation, your message, and Scout's switch and limits. */
export async function scoutRoutes(app: FastifyInstance) {
  const hive = app.hive;

  app.get('/api/scout', async (req) => {
    const u = requireUser(req);
    const active = hive.scout.activeRuns(u.id).map((r) => ({ id: r.id, title: r.title, stage: r.stage, state: r.state, note: r.note }));
    return { settings: scoutSettings(hive, u.id), messages: hive.scout.messages(u.id), active };
  });

  app.post('/api/scout', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    if (u.role === 'viewer') return reply.code(403).send({ error: 'viewer', message: 'Viewers can’t give Scout work.' });
    const b = z.object({ text: z.string().trim().max(4000).default(''), projectId: z.string().max(80).optional(), replyTo: z.string().max(80).optional() })
      .refine((x) => x.text.length >= 2 || (x.replyTo && x.projectId), 'Write a message.').parse(req.body);
    // The answer takes a while (the AI reads the code): it comes over the live stream as Scout messages.
    void hive.scout.handle(u.id, b.text, { projectId: b.projectId, replyTo: b.replyTo });
    return reply.code(202).send({ ok: true });
  });

  app.patch('/api/scout/settings', async (req) => {
    const u = requireUser(req);
    const b = z.object({ on: z.boolean().optional(), autoStart: z.boolean().optional(), maxActive: z.number().int().min(1).max(5).optional(), perDay: z.number().int().min(1).max(50).optional() }).parse(req.body);
    const cur = scoutSettings(hive, u.id);
    // Turning Scout on, or letting it start runs by itself, means it signs Work Orders for you: that needs a fresh check.
    if ((b.on && !cur.on) || (b.autoStart && !cur.autoStart) || (b.maxActive ?? 0) > cur.maxActive || (b.perDay ?? 0) > cur.perDay) requireStepUp(req);
    const next = { ...cur, ...b };
    setSetting(hive.db, `scout.${u.id}`, next);
    audit(req, 'scout.settings', u.id, b);
    return { settings: next };
  });

  app.delete('/api/scout/messages', async (req) => {
    const u = requireUser(req);
    hive.scout.clear(u.id);
    return { ok: true };
  });

  // ── Scout on every page: plan, OK, do, undo ──
  app.post('/api/scout/plan', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    requireUser(req);
    const b = z.object({ text: z.string().trim().min(1).max(4000) }).parse(req.body);
    return { plan: planFor(b.text) };
  });

  app.post('/api/scout/do', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    const b = z.object({ kind: z.enum(['chat', 'teamup', 'build']), text: z.string().trim().min(1).max(8000), name: z.string().trim().max(80).optional() }).parse(req.body);
    const r = hive.helper.run(u.id, b.kind, b.text, { name: b.name, sessionId: req.session?.id });
    audit(req, `scout.did_${b.kind}`, r.entry.id, {});
    return r;
  });

  app.get('/api/scout/log', async (req) => ({ log: hive.helper.log(requireUser(req).id) }));

  app.post<{ Params: { id: string } }>('/api/scout/log/:id/undo', async (req) => {
    const u = requireUser(req);
    const id = z.object({ id: z.string().min(1).max(40) }).parse(req.params).id;
    const entry = hive.helper.undo(u.id, id);
    audit(req, 'scout.undid', id, {});
    return { entry };
  });
}
