import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { bridgeAgents, bridges, keyringEntries, projectMembers, workOrders, type WorkOrderBody } from '../db/schema.js';
import { requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { newId, sha256 } from '../lib/ids.js';
import { apiNotAllowed } from '../pipeline/api-agent.js';
import { agentName, apiEntryOf, COPILOT_CLOUD } from '../pipeline/names.js';
import { pickMaster } from '../bridge/master.js';
import { provider, costsMoney } from '../providers/catalog.js';
import { paidAllowed } from '../providers/guard.js';
import { projectFor } from './projects.js';
import type { Hive } from '../app.js';

const Paths = z.array(z.string().trim().min(1).max(200).refine((p) => !p.startsWith('/') && !p.split('/').includes('..'), 'Use paths inside the repository.')).max(50);
export const Body = z.object({
  goal: z.string().trim().min(10, 'Say what should be built, in a sentence or more.').max(8000),
  acceptance: z.array(z.string().trim().min(1).max(500)).max(30),
  risks: z.array(z.string().trim().min(1).max(500)).max(30),
  master: z.object({ bridgeId: z.string().max(80), agentId: z.string().max(80) }).nullable(),
  workers: z.array(z.object({ agentId: z.string().max(80), task: z.string().trim().min(1).max(2000), ownership: z.object({ owns: Paths, mayEdit: Paths, readOnly: Paths }) })).max(3),
  budget: z.object({ maxTurns: z.number().int().min(1).max(200), maxMinutes: z.number().int().min(5).max(24 * 60), maxPaidInr: z.number().min(0).max(100_000) }),
  allowedProviders: z.array(z.string().max(60)).max(60),
});
const Title = z.string().trim().min(1).max(120);

/** The exact text a signature covers: stable key order, so the same Work Order always gives the same hash. */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}
export const woHash = (projectId: string, title: string, body: WorkOrderBody) => sha256(canonical({ projectId, title, body }));

/** Checks a Work Order against its project and its author's own Bridge. Returns warnings that don't block. */
export function checkBody(hive: Hive, userId: string, rules: { allowedProviders: string[]; maxWorkers: number }, b: WorkOrderBody) {
  const outside = b.allowedProviders.filter((p) => !rules.allowedProviders.includes(p));
  if (outside.length) throw badRequest('providers', `This project doesn’t allow: ${outside.map((p) => provider(p)?.name ?? p).join(', ')}.`);
  if (b.workers.length > rules.maxWorkers) throw badRequest('workers', `This project allows at most ${rules.maxWorkers} worker${rules.maxWorkers === 1 ? '' : 's'}.`);
  const warnings: string[] = [];
  const apiMaster = b.master ? apiEntryOf(b.master.agentId) : null;
  if (b.master && apiMaster) {
    const e = hive.db.select().from(keyringEntries).where(and(eq(keyringEntries.id, apiMaster), eq(keyringEntries.userId, userId))).get();
    if (!e) throw badRequest('master', 'That API source isn’t in your Keyring.');
    if (!b.allowedProviders.includes(e.provider)) throw badRequest('master', 'Allow the Master’s source for this Work Order too.');
    const why = apiNotAllowed(hive, e, 'lead', b.budget.maxPaidInr);
    if (why) warnings.push(`The Master you chose can’t lead right now: ${why}`);
  } else if (b.master && b.master.agentId === COPILOT_CLOUD) {
    if (!b.allowedProviders.includes('copilot')) throw badRequest('master', 'Allow GitHub Copilot for this Work Order to let its cloud agent lead.');
  } else if (b.master) {
    const br = hive.db.select().from(bridges).where(and(eq(bridges.id, b.master.bridgeId), eq(bridges.userId, userId))).get();
    if (!br || br.revokedAt) throw badRequest('master', 'The Master must be an agent on one of your own Bridges.');
    const a = hive.db.select().from(bridgeAgents).where(and(eq(bridgeAgents.bridgeId, br.id), eq(bridgeAgents.agentId, b.master.agentId))).get();
    if (!a) throw badRequest('master', 'That agent isn’t on that Bridge.');
  }
  const paid = b.allowedProviders.map((p) => provider(p)).filter((d) => d && costsMoney(d));
  if (paid.length && b.budget.maxPaidInr === 0) warnings.push('Paid sources are listed but the paid budget is ₹0, so they won’t be used.');
  if (b.budget.maxPaidInr > 0 && !paidAllowed(hive)) warnings.push('The ₹0 guard is on for this Hive: no paid source will be used until an owner allows it.');
  return warnings;
}

function canSee(hive: Hive, userId: string, projectId: string) { projectFor(hive, userId, projectId); }

export function latestVersion(hive: Hive, id: string) {
  return hive.db.select().from(workOrders).where(eq(workOrders.id, id)).orderBy(desc(workOrders.version)).get();
}

export async function workOrderRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db;

  app.get('/api/work-orders', async (req) => {
    const u = requireUser(req);
    const { project } = z.object({ project: z.string().max(80).optional() }).parse(req.query);
    const mine = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, u.id)).all().map((x) => x.id);
    const ids = project ? mine.filter((x) => x === project) : mine;
    if (!ids.length) return { workOrders: [] };
    const rows = db.select().from(workOrders).where(inArray(workOrders.projectId, ids)).orderBy(desc(workOrders.createdAt)).all();
    const latest = new Map<string, typeof rows[number]>();
    for (const r of rows) if (!latest.has(r.id) || latest.get(r.id)!.version < r.version) latest.set(r.id, r);
    return { workOrders: [...latest.values()].map((w) => ({ id: w.id, version: w.version, title: w.title, projectId: w.projectId, userId: w.userId, signedAt: w.signedAt, createdAt: w.createdAt, playbookId: w.playbookId })) };
  });

  /** What would happen: who would lead, and the ₹0 guard's view. Used live while writing. */
  app.post('/api/work-orders/preview', async (req) => {
    const u = requireUser(req);
    const b = z.object({ projectId: z.string().max(80), body: Body }).parse(req.body);
    const { p } = projectFor(hive, u.id, b.projectId, 'member');
    const warnings = checkBody(hive, u.id, p.rules, b.body);
    return { master: pickMaster(hive, u.id, Date.now(), b.body.allowedProviders, { maxPaidInr: b.body.budget.maxPaidInr }), warnings };
  });

  app.post('/api/work-orders', async (req) => {
    const u = requireUser(req);
    const b = z.object({ projectId: z.string().max(80), title: Title, body: Body }).parse(req.body);
    const { p } = projectFor(hive, u.id, b.projectId, 'member');
    const warnings = checkBody(hive, u.id, p.rules, b.body);
    const id = newId('wo_');
    db.insert(workOrders).values({ id, version: 1, projectId: p.id, userId: u.id, title: b.title, body: b.body, hash: woHash(p.id, b.title, b.body) }).run();
    audit(req, 'work_order.created', id, { project: p.id });
    return { id, version: 1, warnings };
  });

  app.get('/api/work-orders/:id', async (req) => {
    const u = requireUser(req);
    const versions = db.select().from(workOrders).where(eq(workOrders.id, (req.params as { id: string }).id)).orderBy(desc(workOrders.version)).all();
    if (!versions.length) throw notFound('No such Work Order.');
    canSee(hive, u.id, versions[0]!.projectId);
    return { versions: versions.map((v) => ({ ...v, masterName: v.body.master ? agentName(hive, v.body.master.agentId, v.body.master.bridgeId || null) : null })), mine: versions[0]!.userId === u.id };
  });

  /** Every edit is a new version. Signatures stay with the version they signed. */
  app.put('/api/work-orders/:id', async (req) => {
    const u = requireUser(req);
    const cur = latestVersion(hive, (req.params as { id: string }).id);
    if (!cur) throw notFound('No such Work Order.');
    if (cur.userId !== u.id) throw forbidden('Only its author can change a Work Order. Its runs use the author’s Bridge and memberships.');
    const { p } = projectFor(hive, u.id, cur.projectId, 'member');
    const b = z.object({ title: Title, body: Body }).parse(req.body);
    const warnings = checkBody(hive, u.id, p.rules, b.body);
    const hash = woHash(p.id, b.title, b.body);
    if (hash === cur.hash) return { id: cur.id, version: cur.version, warnings, unchanged: true };
    db.insert(workOrders).values({ id: cur.id, version: cur.version + 1, projectId: p.id, userId: u.id, title: b.title, body: b.body, hash }).run();
    return { id: cur.id, version: cur.version + 1, warnings };
  });

  /** Signing: the UI holds to confirm; the server needs a fresh check and the latest version. */
  app.post('/api/work-orders/:id/sign', async (req) => {
    const u = requireUser(req);
    const { version, hash } = z.object({ version: z.number().int().positive(), hash: z.string().length(64) }).parse(req.body);
    const cur = latestVersion(hive, (req.params as { id: string }).id);
    if (!cur) throw notFound('No such Work Order.');
    if (cur.userId !== u.id) throw forbidden('Only its author can sign a Work Order.');
    projectFor(hive, u.id, cur.projectId, 'member');
    if (cur.version !== version || cur.hash !== hash) throw badRequest('stale', 'This Work Order changed since you opened it. Read the latest version, then sign.');
    if (cur.signedAt) return { ok: true, signedAt: cur.signedAt };
    requireStepUp(req);
    const at = Date.now();
    db.update(workOrders).set({ signedBy: u.id, signedAt: at }).where(and(eq(workOrders.id, cur.id), eq(workOrders.version, cur.version))).run();
    audit(req, 'work_order.signed', cur.id, { version: cur.version, hash: cur.hash });
    return { ok: true, signedAt: at };
  });
}
