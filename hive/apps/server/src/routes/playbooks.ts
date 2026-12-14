import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { playbooks, projectMembers, type Schedule } from '../db/schema.js';
import { requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { newId, sha256 } from '../lib/ids.js';
import { checkVars, launch, nextRun, schedulePlaybooks, validTz, varsIn, type Template } from '../pipeline/playbooks.js';
import { projectFor } from './projects.js';
import { Body, canonical, checkBody } from './work-orders.js';

const Var = z.object({ name: z.string().regex(/^[a-zA-Z_][\w-]{0,40}$/), pattern: z.string().max(200).optional(), values: z.array(z.string().max(300)).max(50).optional() });
const Sched = z.object({ every: z.enum(['day', 'weekdays', 'week']), at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'), day: z.number().int().min(0).max(6).optional(), tz: z.string().max(60).refine(validTz, 'Unknown time zone.') });
const Input = z.object({
  name: z.string().trim().min(1).max(80),
  template: Body.extend({ title: z.string().trim().min(1).max(120), goal: z.string().trim().min(10).max(8000) }),
  variables: z.array(Var).max(20),
  schedule: Sched.nullable(),
  scheduleVars: z.record(z.string(), z.string().max(300)).nullable(),
});

export const pbHash = (projectId: string, x: z.infer<typeof Input>) => sha256(canonical({ projectId, ...x }));

export async function playbookRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db;
  hive.engine.tickers.push((now) => schedulePlaybooks(hive, now));

  const own = (userId: string, id: string) => {
    const pb = db.select().from(playbooks).where(eq(playbooks.id, id)).get();
    if (!pb) throw notFound('No such Playbook.');
    projectFor(hive, userId, pb.projectId);
    return pb;
  };
  const view = (pb: typeof playbooks.$inferSelect, userId: string) => ({ ...pb, uses: varsIn(pb.template), mine: pb.userId === userId });
  const validate = (userId: string, projectId: string, b: z.infer<typeof Input>) => {
    const { p } = projectFor(hive, userId, projectId, 'member');
    const { title: _t, ...body } = b.template;
    const warnings = checkBody(hive, userId, p.rules, body);
    const used = varsIn(b.template);
    const unknown = b.variables.filter((v) => !used.includes(v.name)).map((v) => v.name);
    if (unknown.length) warnings.push(`Not used in the template: ${unknown.join(', ')}.`);
    if (b.schedule) {
      const err = checkVars(b.variables, b.template as Template, b.scheduleVars ?? {});
      if (err) throw badRequest('scheduleVars', `For the schedule: ${err}`);
    }
    return warnings;
  };

  app.get('/api/playbooks', async (req) => {
    const u = requireUser(req);
    const { project } = z.object({ project: z.string().max(80).optional() }).parse(req.query);
    const mine = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, u.id)).all().map((x) => x.id);
    const ids = project ? mine.filter((x) => x === project) : mine;
    if (!ids.length) return { playbooks: [] };
    return { playbooks: db.select().from(playbooks).where(inArray(playbooks.projectId, ids)).orderBy(desc(playbooks.createdAt)).all().map((pb) => view(pb, u.id)) };
  });

  app.post('/api/playbooks', async (req) => {
    const u = requireUser(req);
    const b = Input.extend({ projectId: z.string().max(80) }).parse(req.body);
    const { projectId, ...x } = b;
    const warnings = validate(u.id, projectId, x);
    const id = newId('pb_');
    db.insert(playbooks).values({ id, projectId, userId: u.id, ...x, hash: pbHash(projectId, x) }).run();
    audit(req, 'playbook.created', id, { project: projectId });
    return { id, warnings };
  });

  app.get('/api/playbooks/:id', async (req) => {
    const u = requireUser(req);
    return { playbook: view(own(u.id, (req.params as { id: string }).id), u.id) };
  });

  /** Any change clears the signature and the schedule: sign again to run it. */
  app.put('/api/playbooks/:id', async (req) => {
    const u = requireUser(req);
    const pb = own(u.id, (req.params as { id: string }).id);
    if (pb.userId !== u.id) throw forbidden('Only its author can change a Playbook.');
    const x = Input.parse(req.body);
    const warnings = validate(u.id, pb.projectId, x);
    const hash = pbHash(pb.projectId, x);
    if (hash === pb.hash) return { ok: true, unchanged: true, warnings };
    db.update(playbooks).set({ ...x, hash, signedAt: null, nextRunAt: null }).where(eq(playbooks.id, pb.id)).run();
    return { ok: true, warnings };
  });

  app.post('/api/playbooks/:id/sign', async (req) => {
    const u = requireUser(req);
    const pb = own(u.id, (req.params as { id: string }).id);
    if (pb.userId !== u.id) throw forbidden('Only its author can sign a Playbook.');
    const { hash } = z.object({ hash: z.string().length(64) }).parse(req.body);
    if (hash !== pb.hash) throw badRequest('stale', 'This Playbook changed since you opened it. Read it again, then sign.');
    requireStepUp(req);
    const at = Date.now();
    const next = pb.schedule && pb.enabled ? nextRun(pb.schedule as Schedule, at) : null;
    db.update(playbooks).set({ signedAt: at, nextRunAt: next }).where(eq(playbooks.id, pb.id)).run();
    audit(req, 'playbook.signed', pb.id, { hash: pb.hash });
    return { ok: true, signedAt: at, nextRunAt: next };
  });

  app.post('/api/playbooks/:id/run', async (req) => {
    const u = requireUser(req);
    const pb = own(u.id, (req.params as { id: string }).id);
    if (pb.userId !== u.id) throw forbidden('Only its author can run a Playbook. Its runs use the author’s Bridge and memberships.');
    projectFor(hive, u.id, pb.projectId, 'member');
    if (!pb.signedAt) throw badRequest('unsigned', 'Sign this Playbook first.');
    const { values } = z.object({ values: z.record(z.string(), z.string().max(300)) }).parse(req.body);
    try {
      const r = launch(hive, pb, values, 'now');
      audit(req, 'playbook.run', pb.id, r);
      return r;
    } catch (e) { throw badRequest('values', (e as Error).message); }
  });

  app.patch('/api/playbooks/:id', async (req) => {
    const u = requireUser(req);
    const pb = own(u.id, (req.params as { id: string }).id);
    if (pb.userId !== u.id) throw forbidden('Only its author can change a Playbook.');
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    db.update(playbooks).set({ enabled, nextRunAt: enabled && pb.signedAt && pb.schedule ? nextRun(pb.schedule as Schedule) : null }).where(eq(playbooks.id, pb.id)).run();
    return { ok: true };
  });

  app.delete('/api/playbooks/:id', async (req) => {
    const u = requireUser(req);
    const pb = own(u.id, (req.params as { id: string }).id);
    if (pb.userId !== u.id) throw forbidden('Only its author can delete a Playbook.');
    db.delete(playbooks).where(and(eq(playbooks.id, pb.id))).run();
    audit(req, 'playbook.deleted', pb.id, {});
    return { ok: true };
  });
}
