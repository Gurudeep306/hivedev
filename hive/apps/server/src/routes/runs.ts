import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { bridges, decisions, evidence, inboxItems, projectMembers, projects, receipts, runEvents, runs, runSteps } from '../db/schema.js';
import { requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { activeRuns, memberClone, worktreeOf } from '../pipeline/engine.js';
import { latestVersion } from './work-orders.js';
import { projectFor } from './projects.js';
import { pickMaster } from '../bridge/master.js';
import { specPrompt, readJson } from '../pipeline/prompts.js';
import { agentName, COPILOT_CLOUD } from '../pipeline/names.js';
import { appRecord } from '../github/client.js';
import { scoutSettings } from '../scout/scout.js';
import { isNull } from 'drizzle-orm';

export async function runRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db, engine = hive.engine;

  /** A run is visible to its project's members; only the person who started it acts on it. */
  const runFor = (userId: string, id: string, act = false) => {
    const r = engine.get(id);
    if (!r) throw notFound('No such run.');
    projectFor(hive, userId, r.projectId);
    if (act && r.userId !== userId) throw forbidden('Only the person who started this run can do that. It uses their Bridge and memberships.');
    return r;
  };

  app.post('/api/runs', async (req) => {
    const u = requireUser(req);
    const { workOrderId } = z.object({ workOrderId: z.string().max(80) }).parse(req.body);
    const wo = latestVersion(hive, workOrderId);
    if (!wo) throw notFound('No such Work Order.');
    if (wo.userId !== u.id) throw forbidden('Only its author can run a Work Order.');
    projectFor(hive, u.id, wo.projectId, 'member');
    if (!wo.signedAt) throw badRequest('unsigned', `Version ${wo.version} isn’t signed. Sign it first.`);
    const m = memberClone(hive, u.id, wo.projectId);
    // Copilot's cloud agent works on GitHub, so its runs don't need your clone.
    const cloud = wo.body.master?.agentId === COPILOT_CLOUD;
    if (!cloud && (!m?.bridgeId || !m.folderId)) throw badRequest('no_clone', 'Set your clone of this project first (Project → Overview).');
    if (activeRuns(hive, wo.id).length) throw new HttpError(409, 'running', 'This Work Order already has a run going.');
    const id = engine.create(u.id, wo, { bridgeId: m?.bridgeId ?? null, folderId: m?.folderId ?? null });
    audit(req, 'run.started', id, { workOrder: wo.id, version: wo.version });
    return { id };
  });

  app.get('/api/runs', async (req) => {
    const u = requireUser(req);
    const q = z.object({ project: z.string().max(80).optional(), active: z.enum(['1', '0']).optional() }).parse(req.query);
    const mine = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, u.id)).all().map((x) => x.id);
    const ids = q.project ? mine.filter((x) => x === q.project) : mine;
    if (!ids.length) return { runs: [] };
    const where = q.active === '1' ? and(inArray(runs.projectId, ids), inArray(runs.state, ['running', 'waiting', 'paused'])) : inArray(runs.projectId, ids);
    return { runs: db.select({ id: runs.id, title: runs.title, projectId: runs.projectId, userId: runs.userId, kind: runs.kind, stage: runs.stage, state: runs.state, note: runs.note, masterAgent: runs.masterAgent, bridgeId: runs.bridgeId, prNumber: runs.prNumber, startedAt: runs.startedAt, endedAt: runs.endedAt, turns: runs.turns })
      .from(runs).where(where).orderBy(desc(runs.startedAt)).limit(200).all().map(({ bridgeId, ...x }) => ({ ...x, masterName: agentName(hive, x.masterAgent, bridgeId) })) };
  });

  app.get('/api/runs/:id', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id);
    const { memo, ...run } = r;
    return {
      run: { ...run, masterName: agentName(hive, run.masterAgent, run.bridgeId), plan: memo.planEntries ?? [], planText: memo.planText ?? null, base: memo.base ?? null, review: memo.review ?? null, guard: memo.guard ?? null, ci: memo.ci ?? null, readiness: memo.readiness ?? null },
      mine: r.userId === u.id,
      steps: db.select().from(runSteps).where(eq(runSteps.runId, r.id)).orderBy(asc(runSteps.id)).all(),
      evidence: db.select().from(evidence).where(eq(evidence.runId, r.id)).orderBy(asc(evidence.id)).all(),
      receipt: db.select().from(receipts).where(eq(receipts.runId, r.id)).get()?.body ?? null,
      inbox: r.userId === u.id ? db.select().from(inboxItems).where(and(eq(inboxItems.runId, r.id), eq(inboxItems.state, 'open'))).orderBy(desc(inboxItems.at)).all() : [],
    };
  });

  /** The Review Deck's diff: from the run's worktree on its Bridge, or from the pull request when the Bridge is away. */
  app.get('/api/runs/:id/diff', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id);
    const c = engine.context(r);
    // No base commit yet is a normal state (nothing pushed), not an error.
    if (!c || !r.memo.base) return { source: 'none', truncated: false, files: [] };
    try {
      const d = await engine.bridge<{ diff: string; truncated: boolean }>(c, 'git.diff', { name: worktreeOf(r.id), base: r.memo.base });
      return { source: 'bridge', truncated: d.truncated, files: splitDiff(d.diff) };
    } catch (e) {
      if (!r.prNumber) throw new HttpError(409, 'offline', `Couldn’t read the change: ${(e as Error).message}`);
      const files = await c.gh.pullFiles(r.prNumber);
      return { source: 'github', truncated: files.length >= 100, files: files.map((f) => ({ path: f.path, status: f.status, added: f.added, removed: f.removed, patch: f.patch ?? '' })) };
    }
  });

  /** Home's morning edition: what needs you, what's running, and what finished since yesterday. */
  app.get('/api/home', async (req) => {
    const u = requireUser(req);
    const since = Date.now() - 24 * 3600_000;
    const mine = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, u.id)).all().map((x) => x.id);
    const cols = { id: runs.id, title: runs.title, projectId: runs.projectId, stage: runs.stage, state: runs.state, note: runs.note, prNumber: runs.prNumber, startedAt: runs.startedAt, endedAt: runs.endedAt, turns: runs.turns };
    const live = mine.length ? db.select(cols).from(runs).where(and(inArray(runs.projectId, mine), inArray(runs.state, ['running', 'waiting', 'paused']))).orderBy(desc(runs.startedAt)).limit(20).all() : [];
    const ended = mine.length ? db.select(cols).from(runs).where(and(inArray(runs.projectId, mine), gt(runs.endedAt, since))).orderBy(desc(runs.endedAt)).limit(20).all() : [];
    const needs = db.select().from(inboxItems).where(and(eq(inboxItems.userId, u.id), eq(inboxItems.state, 'open'), inArray(inboxItems.kind, ['question', 'review']))).orderBy(desc(inboxItems.at)).limit(5).all();
    const notes = db.select({ id: inboxItems.id }).from(inboxItems).where(and(eq(inboxItems.userId, u.id), eq(inboxItems.state, 'open'), eq(inboxItems.kind, 'notify'))).all().length;
    const decs = mine.length ? db.select().from(decisions).where(and(inArray(decisions.projectId, mine), gt(decisions.at, since))).orderBy(desc(decisions.at)).limit(10).all() : [];
    const projs = mine.length ? db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, mine)).all() : [];
    // What is still missing before Hive can work for you (Home's "Get Hive working").
    const mineBridges = db.select({ id: bridges.id }).from(bridges).where(and(eq(bridges.userId, u.id), isNull(bridges.revokedAt))).all();
    const setup = { github: !!appRecord(app.hive), bridge: mineBridges.length > 0, bridgeOnline: mineBridges.some((b) => app.hive.bridges.isOnline(b.id)), projects: projs.length, scout: scoutSettings(app.hive, u.id).on };
    return { needs, notes, live, ended, decisions: decs, projects: projs, setup };
  });

  app.get('/api/runs/:id/events', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id);
    const q = z.object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(1000).default(500) }).parse(req.query);
    return { events: db.select().from(runEvents).where(and(eq(runEvents.runId, r.id), gt(runEvents.id, q.after))).orderBy(asc(runEvents.id)).limit(q.limit).all() };
  });

  app.post('/api/runs/:id/cancel', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id, true);
    engine.cancel(r, u.id);
    audit(req, 'run.cancelled', r.id);
    return { ok: true };
  });

  app.post('/api/runs/:id/resume', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id, true);
    if (r.state !== 'paused' && r.state !== 'waiting') throw badRequest('state', 'Only a paused or waiting run can be resumed.');
    engine.resume(r);
    return { ok: true };
  });

  /** Removes the run's worktrees and local branches from your Bridge. The pushed branch on GitHub stays. */
  app.post('/api/runs/:id/discard', async (req) => {
    const u = requireUser(req);
    const r = runFor(u.id, (req.params as { id: string }).id, true);
    if (r.state === 'running' || r.state === 'waiting' || r.state === 'paused') throw badRequest('state', 'Cancel the run first.');
    if (!r.bridgeId || !hive.bridges.isOnline(r.bridgeId)) throw badRequest('offline', 'Your Bridge is offline.');
    const wo = latestVersion(hive, r.workOrderId);
    const n = wo?.body.workers.length ?? 0;
    for (let i = 0; i <= n; i++) await hive.bridges.send(u.id, r.bridgeId, 'worktree.remove', { folderId: r.folderId, name: worktreeOf(r.id, i || undefined), dropBranch: true }, 60_000);
    engine.update(r.id, { memo: { ...r.memo, discarded: Date.now() } });
    return { ok: true };
  });

  // ── Inbox ──
  app.get('/api/inbox', async (req) => {
    const u = requireUser(req);
    const { state } = z.object({ state: z.enum(['open', 'all']).default('open') }).parse(req.query);
    const where = state === 'open' ? and(eq(inboxItems.userId, u.id), eq(inboxItems.state, 'open')) : eq(inboxItems.userId, u.id);
    const items = db.select().from(inboxItems).where(where).orderBy(desc(inboxItems.at)).limit(300).all();
    const open = db.select({ id: inboxItems.id, kind: inboxItems.kind }).from(inboxItems).where(and(eq(inboxItems.userId, u.id), eq(inboxItems.state, 'open'))).all();
    return { items, counts: { open: open.length, needsYou: open.filter((x) => x.kind !== 'notify').length } };
  });

  app.post('/api/inbox/:id/answer', async (req) => {
    const u = requireUser(req);
    const b = z.object({ optionId: z.string().max(80).nullable(), note: z.string().max(2000).optional() }).parse(req.body);
    const id = (req.params as { id: string }).id;
    // Merging is the one answer that changes the main branch: it needs a fresh check, like signing.
    const before = engine.inbox.get(u.id, id);
    if (before && before.topic === 'merge' && b.optionId === 'merge') requireStepUp(req);
    const it = engine.inbox.answer(u.id, id, b.optionId, b.note);
    audit(req, 'inbox.answered', it.id, { topic: it.topic, answer: it.answer, state: it.state });
    return { ok: true, state: it.state };
  });

  app.post('/api/inbox/read-all', async (req) => {
    const u = requireUser(req);
    db.update(inboxItems).set({ state: 'read', answeredAt: Date.now() }).where(and(eq(inboxItems.userId, u.id), eq(inboxItems.state, 'open'), eq(inboxItems.kind, 'notify'))).run();
    return { ok: true };
  });

  // ── Idea → Spec: the Master reads the repo in a read-only session and drafts the Work Order ──
  app.post('/api/work-orders/spec', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const b = z.object({ projectId: z.string().max(80), idea: z.string().trim().min(5).max(2000) }).parse(req.body);
    const { p, m } = projectFor(hive, u.id, b.projectId, 'member');
    if (!m.bridgeId || !m.folderId) throw badRequest('no_clone', 'Set your clone of this project first (Project → Overview).');
    const { choice } = pickMaster(hive, u.id, Date.now(), p.rules.allowedProviders, { bridgeId: m.bridgeId });
    if (choice.kind !== 'bridge') throw badRequest('no_master', choice.kind === 'wait' ? `Nobody can draft yet: ${choice.reason}` : 'Drafting needs an agent on your Bridge that passed the Master exam.');
    const ctx = { runId: `spec-${u.id}`, userId: u.id, bridgeId: m.bridgeId, folderId: m.folderId, projectId: p.id };
    const sid = await engine.turns.start(ctx, { agentId: choice.agentId, worktree: '', readOnly: true });
    try {
      const r = await engine.turns.prompt(sid, specPrompt(p.repo, b.idea), 5 * 60_000);
      const j = readJson<{ title?: string; goal?: string; acceptance?: string[]; risks?: string[] }>(r.text);
      if (!j?.goal) throw badRequest('draft', 'The Master didn’t return a usable draft. Try again or write it yourself.');
      const strs = (x: unknown) => (Array.isArray(x) ? x : []).map(String).map((s) => s.slice(0, 500)).slice(0, 20);
      return { title: String(j.title ?? b.idea).slice(0, 120), goal: String(j.goal).slice(0, 8000), acceptance: strs(j.acceptance), risks: strs(j.risks), by: choice.agentId };
    } finally { engine.turns.close(sid); }
  });
}

/** Splits a unified diff into one patch per file. */
export function splitDiff(diff: string) {
  const out: { path: string; status: string; added: number; removed: number; patch: string }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      cur = { path: / b\/(.+)$/.exec(line)?.[1] ?? '', status: 'modified', added: 0, removed: 0, patch: '' };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('new file mode')) cur.status = 'added';
    else if (line.startsWith('deleted file mode')) cur.status = 'removed';
    else if (line.startsWith('@@') || cur.patch) {
      if (line.startsWith('+') && !line.startsWith('+++')) cur.added++;
      else if (line.startsWith('-') && !line.startsWith('---')) cur.removed++;
      cur.patch += `${line}\n`;
    }
  }
  return out;
}
