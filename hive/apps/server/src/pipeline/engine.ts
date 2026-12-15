import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { decisions, evidence, projectMembers, projects, runs, runSteps, workOrders, type RunStage, type RunState, type WorkOrderBody } from '../db/schema.js';
import { newId } from '../lib/ids.js';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';
import { GitHub } from '../github/client.js';
import { handoffNote, pickMaster } from '../bridge/master.js';
import { addDossier } from '../routes/projects.js';
import { Inbox, type Item } from './inbox.js';
import { TurnError, Turns, type TurnCtx, type TurnResult } from './turns.js';
import * as P from './prompts.js';
import { checkOwnership } from './ownership.js';
import { agentName, apiAgent, apiEntryOf, COPILOT_CLOUD } from './names.js';
import { apiTurn } from './api-agent.js';
import { copilotWork } from './copilot.js';
import { secretGate } from './stages-checks.js';

export type Run = typeof runs.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type WO = typeof workOrders.$inferSelect;
export type Changed = { path: string; status: string; added: number; removed: number };
export type GitState = { head: string; base: string; mergeBase: string; files: Changed[]; dirty: string[]; commits: number };

/** What a stage handler decides. */
export type Outcome =
  | { next: RunStage; note?: string }
  | { wait: string; pollMs?: number }
  | { pause: string }
  | { fail: string }
  | { done: string };

export type Ctx = { run: Run; project: Project; wo: WO; body: WorkOrderBody; turn: TurnCtx; memo: Record<string, any>; gh: GitHub };
export type Stage = (e: Engine, c: Ctx) => Promise<Outcome>;

const OFFLINE_PAUSE_MS = 2 * 60_000;
const short = (id: string) => id.slice(-8);
export const worktreeOf = (runId: string, worker?: number) => `run-${short(runId)}${worker ? `-w${worker}` : ''}`;

/**
 * Runs a signed Work Order through its stages. Every step is written to the database first,
 * so after a restart a run picks up at its last checkpoint.
 */
export class Engine {
  readonly turns: Turns;
  readonly inbox: Inbox;
  readonly stages = new Map<RunStage, Stage>();
  private busy = new Set<string>();
  private again = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private offlineTimers = new Map<string, NodeJS.Timeout>();
  private stopped = false;
  /** How often to look again (tests shorten these). */
  timing = { tickMs: 15_000, ciPollMs: 30_000, ciGraceMs: 10 * 60_000, deployEveryMs: 30_000, deployForMs: 10 * 60_000, copilotPollMs: 30_000, copilotQuietMs: 3 * 60_000, copilotTimeoutMs: 90 * 60_000 };

  constructor(readonly hive: Hive) {
    this.inbox = new Inbox(hive);
    this.turns = new Turns(hive, (ctx, sessionId, e) => {
      this.inbox.ask({
        userId: ctx.userId, runId: ctx.runId, projectId: ctx.projectId, kind: 'review', topic: 'permission', title: e.title,
        body: 'The agent is asking before it does this.', options: e.options.map((o) => ({ id: o.optionId, label: o.name, tone: o.kind.startsWith('allow') ? 'primary' as const : undefined })),
        ref: { sessionId, requestId: e.requestId }, expiresInMs: 10 * 60_000,
      });
    });
    this.inbox.on('answered', (it) => this.onAnswered(it));
    hive.bridges.on('online', ({ bridgeId }) => {
      clearTimeout(this.offlineTimers.get(bridgeId)); this.offlineTimers.delete(bridgeId);
      for (const r of this.hive.db.select().from(runs).where(and(eq(runs.bridgeId, bridgeId), inArray(runs.state, ['waiting', 'paused']))).all()) {
        if (r.memo.offline) { this.update(r.id, { memo: { ...r.memo, offline: null } }); this.inbox.cancelFor(r.id, 'offline'); this.setState(r.id, 'running', null); this.kick(r.id); }
      }
    });
    hive.bridges.on('offline', ({ bridgeId }) => {
      // After two minutes offline, runs on that Bridge pause at their checkpoint and ask you.
      const t = setTimeout(() => this.offlineTooLong(bridgeId), OFFLINE_PAUSE_MS); t.unref();
      this.offlineTimers.set(bridgeId, t);
    });
  }

  // ── Lifecycle ──
  start() {
    // Resume what was running when the server stopped.
    for (const r of this.hive.db.select().from(runs).where(eq(runs.state, 'running')).all()) this.kick(r.id);
    this.timer = setInterval(() => this.poll(), this.timing.tickMs);
    this.timer.unref();
  }
  stop() { this.stopped = true; if (this.timer) clearInterval(this.timer); for (const t of this.offlineTimers.values()) clearTimeout(t); this.turns.shutdown(); }

  /** Creates a run from the latest signed version of a Work Order. */
  create(userId: string, wo: WO, member: { bridgeId: string | null; folderId: string | null }, kind: Run['kind'] = 'work', memo: Record<string, unknown> = {}) {
    // After break-glass nothing new starts, from any door (by hand, Scout or a Playbook), until the owner resumes.
    if (runsPaused(this.hive)) throw new HttpError(409, 'runs_paused', 'Runs are paused after break-glass. The owner can resume them in Admin panel → Overview.');
    const id = newId('r_');
    const now = Date.now();
    this.hive.db.insert(runs).values({
      id, workOrderId: wo.id, version: wo.version, projectId: wo.projectId, userId, kind, title: wo.title, stage: 'plan', state: 'running',
      bridgeId: member.bridgeId, folderId: member.folderId, branch: `hive/${worktreeOf(id)}`, memo, startedAt: now, updatedAt: now,
    }).run();
    this.event(id, userId, 'state', { stage: 'plan', state: 'running' });
    this.kick(id);
    return id;
  }

  get(id: string) { return this.hive.db.select().from(runs).where(eq(runs.id, id)).get(); }

  /** Runs one run forward until it waits, pauses or ends. One at a time per run. */
  kick(id: string) {
    if (this.stopped) return;
    if (this.busy.has(id)) { this.again.add(id); return; }
    this.busy.add(id);
    void this.loop(id).catch(() => { /* the server is closing */ }).finally(() => { this.busy.delete(id); if (this.again.delete(id)) this.kick(id); });
  }

  private async loop(id: string) {
    for (let guard = 0; guard < 50; guard++) {
      if (this.stopped) return;
      const run = this.get(id);
      if (!run || run.state !== 'running') return;
      const ctx = this.context(run);
      if (!ctx) { this.finish(run, 'failed', 'Its project or Work Order is gone.'); return; }
      const stage = this.stages.get(run.stage);
      if (!stage) { this.setState(id, 'waiting', `The ${run.stage} stage arrives in a later step.`); return; }
      const step = this.beginStep(run, run.stage);
      let out: Outcome;
      try { out = await stage(this, ctx); }
      catch (e) { out = await this.onError(ctx, e as Error); }
      if (this.stopped) return;
      const fresh = this.get(id);
      if (!fresh || fresh.state !== 'running') { this.endStep(step, 'skipped', { note: 'stopped' }); return; } // cancelled meanwhile
      if ('next' in out) { this.endStep(step, 'ok', out.note ? { note: out.note } : undefined); this.update(id, { stage: out.next, note: null }); this.event(id, run.userId, 'state', { stage: out.next, state: 'running' }); continue; }
      if ('wait' in out) { this.endStep(step, 'waiting', { note: out.wait }); this.setState(id, 'waiting', out.wait, out.pollMs); return; }
      if ('pause' in out) { this.endStep(step, 'waiting', { note: out.pause }); this.setState(id, 'paused', out.pause); return; }
      if ('fail' in out) { this.endStep(step, 'failed', { note: out.fail }); this.finish(fresh, 'failed', out.fail); return; }
      this.endStep(step, 'ok', { note: out.done }); this.finish(fresh, 'done', out.done); return;
    }
  }

  private async onError(c: Ctx, e: Error): Promise<Outcome> {
    if (e instanceof TurnError && e.kind === 'offline') { this.memo(c, { offline: Date.now() }); return { wait: 'Your Bridge is offline. The run continues when it’s back.' }; }
    if (e instanceof TurnError && e.kind === 'limit') return this.handoff(c, e.message);
    return { pause: `${e.message.slice(0, 400)} Fix it, then resume.` };
  }

  /** A membership ran out: write the hand-off note and let the next agent in the master order take over. */
  handoff(c: Ctx, reason: string): Outcome {
    const tried = [...(c.memo.handedOff ?? []), c.run.masterAgent].filter(Boolean) as string[];
    const { choice } = pickMaster(this.hive, c.run.userId, Date.now(), c.body.allowedProviders, { bridgeId: c.run.bridgeId!, exclude: tried, maxPaidInr: c.body.budget.maxPaidInr });
    const from = agentName(this.hive, c.run.masterAgent, c.run.bridgeId) ?? c.run.masterAgent;
    if (choice.kind !== 'bridge' && choice.kind !== 'api') return { pause: `${from} can’t go on (${reason.slice(0, 200)}) and nobody else you allowed can take over. Resume when its limit resets.` };
    const to = choice.kind === 'bridge' ? choice.agentId : apiAgent(choice.entryId);
    const toName = agentName(this.hive, to, c.run.bridgeId) ?? to;
    const note = handoffNote({ from, to: toName, reason: reason.slice(0, 300), at: Date.now(), plan: (c.memo.planEntries ?? []).map((p: { content: string }) => p.content), done: c.memo.doneNotes ?? [], next: [`Continue the ${c.run.stage} stage`], decisions: [], questions: [] });
    this.memo(c, { handedOff: tried, handoffNote: note });
    this.update(c.run.id, { masterAgent: to });
    this.event(c.run.id, c.run.userId, 'handoff', { from, to: toName, reason, note });
    addDossier(this.hive, c.project.id, 'handoff', `Run "${c.run.title}": ${from} → ${toName} (${reason.slice(0, 160)}).`, { runId: c.run.id });
    c.run.masterAgent = to;
    return { next: c.run.stage, note: `Handed off to ${toName}` };
  }

  private offlineTooLong(bridgeId: string) {
    this.offlineTimers.delete(bridgeId);
    if (this.hive.bridges.isOnline(bridgeId)) return;
    for (const r of this.hive.db.select().from(runs).where(and(eq(runs.bridgeId, bridgeId), inArray(runs.state, ['running', 'waiting']))).all()) {
      if (r.stage === 'ci' || r.stage === 'merge' || r.stage === 'deploy' || r.stage === 'pr') continue; // those don't need the Bridge
      if (r.masterAgent === COPILOT_CLOUD) continue; // Copilot works on GitHub, not on your laptop
      this.turns.closeRun(r.id);
      this.update(r.id, { memo: { ...r.memo, offline: r.memo.offline ?? Date.now() } });
      this.setState(r.id, 'paused', 'Your Bridge has been offline for 2 minutes. The run is paused at its last checkpoint.');
      this.inbox.ask({ userId: r.userId, runId: r.id, projectId: r.projectId, kind: 'question', topic: 'offline', title: `“${r.title}” is paused: your Bridge is offline`,
        body: 'It continues by itself when your Bridge comes back. Runs that don’t need your laptop: Work Orders led by Copilot’s cloud agent.',
        options: [{ id: 'wait', label: 'Wait for my Bridge', tone: 'primary' }, { id: 'cancel', label: 'Cancel the run', tone: 'danger' }] });
    }
  }

  private onAnswered(it: Item) {
    if (it.topic === 'permission' && it.ref) { this.turns.answer(String(it.ref.sessionId), String(it.ref.requestId), it.state === 'answered' ? it.answer : null); return; }
    if (!it.runId) return;
    const r = this.get(it.runId);
    if (!r || r.state === 'done' || r.state === 'failed' || r.state === 'cancelled') return;
    if (it.topic === 'offline') { if (it.answer === 'cancel') this.cancel(r, it.userId); return; }
    // Other questions belong to a stage: record the answer where the stage will look, then let it continue.
    const answers = { ...(r.memo.answers ?? {}), [it.topic]: { answer: it.state === 'answered' ? it.answer : null, note: it.note, at: Date.now(), by: it.answeredBy } };
    this.update(r.id, { memo: { ...r.memo, answers } });
    if (r.state === 'paused' || r.state === 'waiting') { this.setState(r.id, 'running', null); this.kick(r.id); }
  }

  /** Takes (and clears) the answer a stage asked for. */
  answer(c: Ctx, topic: string): { answer: string | null; note?: string | null } | undefined {
    const a = c.memo.answers?.[topic];
    if (!a) return undefined;
    const answers = { ...c.memo.answers }; delete answers[topic];
    this.memo(c, { answers });
    return a;
  }

  /** Asks once per topic; returns the wait outcome. */
  ask(c: Ctx, topic: string, q: { kind?: Item['kind']; title: string; body?: string; options: { id: string; label: string; tone?: 'primary' | 'danger' }[]; ref?: Record<string, unknown> }): Outcome {
    if (!c.memo.asked?.[topic]) {
      this.inbox.ask({ userId: c.run.userId, runId: c.run.id, projectId: c.project.id, kind: q.kind ?? 'question', topic, title: q.title, body: q.body, options: q.options, ref: q.ref });
      this.memo(c, { asked: { ...(c.memo.asked ?? {}), [topic]: Date.now() } });
    }
    return { pause: q.title };
  }
  clearAsked(c: Ctx, topic: string) { const asked = { ...(c.memo.asked ?? {}) }; delete asked[topic]; this.memo(c, { asked }); }

  cancel(r: Run, by: string, why?: string) {
    if (r.state === 'done' || r.state === 'failed' || r.state === 'cancelled') return;
    this.turns.closeRun(r.id);
    this.finish(r, 'cancelled', `${why ?? `Cancelled by ${by === r.userId ? 'you' : 'an admin'}`}. Its worktrees stay on your Bridge until you discard them.`);
  }

  resume(r: Run) {
    if (r.state !== 'paused' && r.state !== 'waiting') return;
    this.update(r.id, { memo: { ...r.memo, offline: null, asked: {} } });
    this.setState(r.id, 'running', null);
    this.kick(r.id);
  }

  /** Waiting runs whose poll time came (CI, deploy watch) run again. */
  poll() {
    const now = Date.now();
    this.inbox.expire(now);
    for (const t of this.tickers) { try { t(now); } catch { /* one tick's problem never stops the others */ } }
    for (const r of this.hive.db.select().from(runs).where(eq(runs.state, 'waiting')).all()) {
      if (typeof r.memo.pollAt === "number" && r.memo.pollAt <= now && !r.memo.offline) { this.setState(r.id, 'running', null); this.kick(r.id); }
    }
  }

  /** A GitHub webhook said checks changed for a commit: look at runs waiting on it now rather than at the next poll. */
  nudge(repo: string, sha: string) {
    for (const r of this.hive.db.select().from(runs).where(and(eq(runs.state, 'waiting'), eq(runs.headSha, sha))).all()) {
      const p = this.hive.db.select().from(projects).where(eq(projects.id, r.projectId)).get();
      if (p?.repo.toLowerCase() !== repo.toLowerCase() || r.memo.offline || !['ci', 'pr', 'merge'].includes(r.stage)) continue;
      this.setState(r.id, 'running', null); this.kick(r.id);
    }
  }

  finish(r: Run, state: RunState, note: string) {
    this.turns.closeRun(r.id);
    this.inbox.cancelFor(r.id);
    this.update(r.id, { state, note, endedAt: Date.now() });
    this.event(r.id, r.userId, 'state', { stage: r.stage, state, note });
    this.hive.bus.publish(`run.${state}`, { runId: r.id, title: r.title, note }, { userId: r.userId });
    const fin = this.finishers.slice();
    for (const f of fin) { try { f({ ...r, state, note }); } catch { /* a receipt problem never blocks the run's end */ } }
    if (state !== 'done') addDossier(this.hive, r.projectId, `run.${state}`, `Run "${r.title}" ${state}: ${note}`, { runId: r.id });
  }
  /** Called on every poll (Playbook schedules hook in here). */
  tickers: ((now: number) => void)[] = [];
  /** Called when a run ends (receipts hook in here). */
  finishers: ((r: Run) => void)[] = [];

  // ── Small helpers ──
  context(run: Run): Ctx | null {
    const project = this.hive.db.select().from(projects).where(eq(projects.id, run.projectId)).get();
    const wo = this.hive.db.select().from(workOrders).where(and(eq(workOrders.id, run.workOrderId), eq(workOrders.version, run.version))).get();
    if (!project || !wo) return null;
    return { run, project, wo, body: wo.body, memo: run.memo, gh: new GitHub(this.hive, project.installationId, project.repo),
      turn: { runId: run.id, userId: run.userId, bridgeId: run.bridgeId!, folderId: run.folderId!, projectId: run.projectId } };
  }
  update(id: string, set: Partial<Run>) { this.hive.db.update(runs).set({ ...set, updatedAt: Date.now() }).where(eq(runs.id, id)).run(); }
  memo(c: Ctx, patch: Record<string, unknown>) { c.memo = { ...c.memo, ...patch }; c.run.memo = c.memo; this.update(c.run.id, { memo: c.memo }); }
  setState(id: string, state: RunState, note: string | null, pollMs?: number) {
    const r = this.get(id);
    if (!r) return;
    const memo = { ...r.memo, pollAt: pollMs ? Date.now() + pollMs : null };
    this.update(id, { state, note, memo });
    this.event(id, r.userId, 'state', { stage: r.stage, state, note });
  }
  event(runId: string, userId: string, kind: string, data: Record<string, unknown>) {
    this.turns.record({ runId, userId, bridgeId: '', folderId: '', projectId: '' }, kind, data);
    for (const o of this.observers) { try { o(runId, kind, data); } catch { /* an observer never breaks a run */ } }
  }
  /** Told about every run event (Scout's progress lines hook in here). */
  observers: ((runId: string, kind: string, data: Record<string, unknown>) => void)[] = [];
  evidence(c: Ctx, kind: string, data: Record<string, unknown>) {
    this.hive.db.insert(evidence).values({ runId: c.run.id, kind, data, at: Date.now() }).run();
    this.event(c.run.id, c.run.userId, 'evidence', { kind, ...data });
  }
  private beginStep(run: Run, stage: string) {
    return this.hive.db.insert(runSteps).values({ runId: run.id, stage, status: 'running', title: STAGE_TITLE[stage as RunStage] ?? stage, startedAt: Date.now() }).returning({ id: runSteps.id }).get().id;
  }
  private endStep(id: number, status: 'ok' | 'failed' | 'waiting' | 'skipped', detail?: Record<string, unknown>) {
    this.hive.db.update(runSteps).set({ status, endedAt: Date.now(), detail: detail ?? null }).where(eq(runSteps.id, id)).run();
  }

  // ── Bridge calls for a run ──
  bridge<T>(c: Ctx, cmd: Parameters<Hive['bridges']['send']>[2], args: Record<string, unknown>, ms = 120_000) {
    if (!this.hive.bridges.isOnline(c.turn.bridgeId)) throw new TurnError('Your Bridge is offline.', 'offline');
    return this.hive.bridges.send<T>(c.run.userId, c.turn.bridgeId, cmd, { folderId: c.turn.folderId, ...args }, ms);
  }

  /** One agent turn with the budget checked first. */
  async turn(c: Ctx, o: { agentId: string; worktree: string; readOnly?: boolean; text: string; label: string; tools?: boolean; role?: 'lead' | 'review' }): Promise<TurnResult> {
    const entryId = apiEntryOf(o.agentId);
    const counted = () => {
      this.update(c.run.id, { turns: c.run.turns + 1 });
      c.run.turns += 1;
      this.event(c.run.id, c.run.userId, 'turn', { label: o.label, agentId: o.agentId, agentName: agentName(this.hive, o.agentId, c.run.bridgeId), readOnly: !!o.readOnly });
    };
    // An API source: Hive's own loop, with the Bridge running each tool call in the worktree.
    if (entryId) { counted(); return apiTurn(this, c, { entryId, worktree: o.worktree, readOnly: !!o.readOnly, text: o.text, tools: o.tools ?? true, role: o.role ?? 'lead' }); }
    const sessionId = await this.turns.start(c.turn, { agentId: o.agentId, worktree: o.worktree, readOnly: o.readOnly });
    try {
      counted();
      return await this.turns.prompt(sessionId, o.text);
    } finally { this.turns.close(sessionId); }
  }

  /** Budget: turns and minutes. Asks you before going past either. */
  overBudget(c: Ctx): Outcome | null {
    const extra = c.memo.extraBudget ?? { turns: 0, minutes: 0 };
    const a = this.answer(c, 'budget');
    if (a) {
      this.clearAsked(c, 'budget');
      if (a.answer === 'more') { const e = { turns: extra.turns + 10, minutes: extra.minutes + 30 }; this.memo(c, { extraBudget: e }); return null; }
      return { fail: 'Stopped at its budget, as you chose.' };
    }
    const turns = c.body.budget.maxTurns + extra.turns, minutes = c.body.budget.maxMinutes + extra.minutes;
    const used = Math.round((Date.now() - c.run.startedAt) / 60_000);
    if (c.run.turns < turns && used < minutes) return null;
    return this.ask(c, 'budget', { title: `“${c.run.title}” reached its budget`, body: `It used ${c.run.turns} of ${turns} agent turns and ${used} of ${minutes} minutes.`,
      options: [{ id: 'more', label: 'Allow 10 more turns and 30 minutes', tone: 'primary' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] });
  }

  async state(c: Ctx, worktree = worktreeOf(c.run.id)) {
    return this.bridge<GitState>(c, 'git.state', { name: worktree, base: c.memo.base });
  }
}

export const STAGE_TITLE: Record<RunStage, string> = {
  plan: 'Plan', build: 'Build', integrate: 'Integrate', evidence: 'Evidence', push: 'Push', ci: 'CI', guard: 'Test guard and checks',
  review: 'Review', pr: 'Pull request', merge: 'Merge', deploy: 'Deploy watch', done: 'Done',
};

// ── Stages: plan → build → integrate → evidence → push ──

/** Picks the Master (fixed by the Work Order, or by the master order on the run's own Bridge) and makes the run's worktree. */
async function plan(e: Engine, c: Ctx): Promise<Outcome> {
  if (!c.run.masterAgent) {
    const fixed = c.body.master;
    let agent: string | null = null;
    if (fixed && (apiEntryOf(fixed.agentId) || fixed.agentId === COPILOT_CLOUD)) agent = fixed.agentId;
    else if (fixed && fixed.bridgeId !== c.run.bridgeId) return { fail: 'The Work Order names a Master on another Bridge than your clone of this project.' };
    else if (fixed) agent = fixed.agentId;
    if (!agent) {
      const { choice } = pickMaster(e.hive, c.run.userId, Date.now(), c.body.allowedProviders, { bridgeId: c.run.bridgeId!, maxPaidInr: c.body.budget.maxPaidInr });
      if (choice.kind === 'bridge') agent = choice.agentId;
      else if (choice.kind === 'api') agent = apiAgent(choice.entryId);
      else if (choice.kind === 'wait') return { pause: `Nobody can lead yet: ${choice.reason}` };
      else agent = COPILOT_CLOUD;
    }
    e.update(c.run.id, { masterAgent: agent });
    c.run.masterAgent = agent;
    e.event(c.run.id, c.run.userId, 'master', { agentId: agent, agentName: agentName(e.hive, agent, c.run.bridgeId) });
  }
  // Copilot's cloud agent works on GitHub: this stage waits for it, then CI takes over.
  if (c.run.masterAgent === COPILOT_CLOUD) return copilotWork(e, c);
  const over = e.overBudget(c); if (over) return over;
  if (!c.memo.base) {
    const tok = (await c.gh.token()).token;
    const w = await e.bridge<{ branch: string; base: string }>(c, 'worktree.add', { name: worktreeOf(c.run.id), remote: c.gh.remote(), ref: c.project.defaultBranch, token: tok }, 300_000);
    e.memo(c, { base: w.base });
    e.update(c.run.id, { baseSha: w.base });
  }
  const workers = c.body.workers.map((w, i) => ({ n: i + 1, agentId: w.agentId, task: w.task }));
  const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: worktreeOf(c.run.id), readOnly: true, label: 'Master plans', text: P.planPrompt(c.wo.title, c.body, c.project.rules.ciRequired, workers) });
  e.memo(c, { planText: r.text.slice(0, 20_000), planEntries: r.plan });
  return { next: 'build' };
}

/** The Master builds; workers (if any) build their parts in their own worktrees at the same time. */
async function build(e: Engine, c: Ctx): Promise<Outcome> {
  const over = e.overBudget(c); if (over) return over;
  const workers = c.body.workers.map((w, i) => ({ n: i + 1, agentId: w.agentId, task: w.task }));
  const jobs: Promise<void>[] = [];
  if (!c.memo.masterBuilt) {
    jobs.push((async () => {
      const text = c.memo.handoffNote ? `${P.buildPrompt(c.wo.title, c.body, c.project.rules.ciRequired, c.memo.planText, workers)}\n\nYou are taking over from another agent. Its hand-off note:\n${c.memo.handoffNote}` : P.buildPrompt(c.wo.title, c.body, c.project.rules.ciRequired, c.memo.planText, workers);
      const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: worktreeOf(c.run.id), label: 'Master builds', text });
      e.memo(c, { masterBuilt: true, masterText: r.text.slice(-20_000) });
    })());
  }
  c.body.workers.forEach((w, i) => {
    const n = i + 1;
    if (c.memo.workers?.[n]?.built) return;
    jobs.push((async () => {
      await e.bridge(c, 'worktree.add', { name: worktreeOf(c.run.id, n), base: c.memo.base });
      const r = await e.turn(c, { agentId: w.agentId, worktree: worktreeOf(c.run.id, n), label: `Worker ${n} builds`, text: P.workerPrompt(c.wo.title, w.task, w.ownership) });
      await e.bridge(c, 'git.commit', { name: worktreeOf(c.run.id, n), message: `Hive: worker ${n} (${w.agentId}) uncommitted changes` });
      e.memo(c, { workers: { ...(c.memo.workers ?? {}), [n]: { ...(c.memo.workers?.[n] ?? {}), built: true, text: r.text.slice(-4000) } } });
    })());
  });
  const results = await Promise.allSettled(jobs);
  const bad = results.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
  if (bad) throw bad.reason;
  return { next: 'integrate' };
}

/** Checks each worker's changes against its ownership, then merges the workers' branches into the run's branch. */
async function integrate(e: Engine, c: Ctx): Promise<Outcome> {
  for (const [i, w] of c.body.workers.entries()) {
    const n = i + 1, st = c.memo.workers?.[n] ?? {};
    if (st.merged || st.dropped) continue;
    const s = await e.state(c, worktreeOf(c.run.id, n));
    const check = checkOwnership(w.ownership, s.files.map((f) => f.path));
    e.evidence(c, 'ownership', { worker: n, agentId: w.agentId, files: s.files.length, refused: check.refused, notice: check.notice });
    if (check.refused.length) {
      const tries = (st.reworks ?? 0) + 1;
      if (tries > 2) {
        e.memo(c, { workers: { ...c.memo.workers, [n]: { ...st, dropped: true } } });
        e.inbox.notify(c.run.userId, `Worker ${n}’s work was left out`, { runId: c.run.id, projectId: c.project.id, topic: 'ownership', body: `It kept changing read-only files: ${check.refused.join(', ')}` });
        continue;
      }
      e.memo(c, { workers: { ...c.memo.workers, [n]: { ...st, reworks: tries } } });
      await e.turn(c, { agentId: w.agentId, worktree: worktreeOf(c.run.id, n), label: `Worker ${n} reworks`, text: P.reworkPrompt(`You changed read-only files: ${check.refused.join(', ')}. Put them back exactly as they were (git checkout ${c.memo.base} -- <file>) and keep your change within: ${[...w.ownership.owns, ...w.ownership.mayEdit].join(', ') || 'your task'}.`) });
      await e.bridge(c, 'git.commit', { name: worktreeOf(c.run.id, n), message: `Hive: worker ${n} rework` });
      return { next: 'integrate', note: `Worker ${n} sent back: read-only files changed` };
    }
    if (check.notice.length) e.inbox.notify(c.run.userId, `Worker ${n} changed files outside the ones it owns`, { runId: c.run.id, projectId: c.project.id, topic: 'ownership', body: check.notice.join('\n') });
    if (!s.files.length) { e.memo(c, { workers: { ...c.memo.workers, [n]: { ...st, merged: true, empty: true } } }); continue; }
    await e.bridge(c, 'git.commit', { name: worktreeOf(c.run.id), message: 'Hive: Master uncommitted changes' });
    const m = await e.bridge<{ ok: boolean; conflicts?: string[] }>(c, 'git.merge', { name: worktreeOf(c.run.id), branch: `hive/${worktreeOf(c.run.id, n)}`, message: `Merge worker ${n}: ${w.task.slice(0, 80)}` });
    if (!m.ok) {
      const tries = (st.conflictTries ?? 0) + 1;
      if (tries > 2) return { pause: `Worker ${n}’s branch still conflicts with the Master’s work in ${m.conflicts?.join(', ')}. Resolve it on your Bridge, then resume.` };
      e.memo(c, { workers: { ...c.memo.workers, [n]: { ...st, conflictTries: tries } } });
      await e.turn(c, { agentId: c.run.masterAgent!, worktree: worktreeOf(c.run.id), label: 'Master resolves a conflict', text: P.conflictPrompt(`hive/${worktreeOf(c.run.id, n)}`, m.conflicts ?? []) });
      return { next: 'integrate', note: `Conflict with worker ${n} sent to the Master` };
    }
    e.memo(c, { workers: { ...c.memo.workers, [n]: { ...st, merged: true } } });
  }
  return { next: 'evidence' };
}

/** "Done" needs evidence: commits on the run's branch and a non-empty diff. */
async function evidenceStage(e: Engine, c: Ctx): Promise<Outcome> {
  const committed = await e.bridge<{ head: string | null }>(c, 'git.commit', { name: worktreeOf(c.run.id), message: `Hive: ${c.run.masterAgent} left these uncommitted` });
  const s = await e.state(c);
  e.evidence(c, 'commit', { head: s.head, commits: s.commits, files: s.files.length, added: s.files.reduce((a, f) => a + f.added, 0), removed: s.files.reduce((a, f) => a + f.removed, 0), autoCommitted: !!committed.head });
  if (!s.files.length) {
    if (c.memo.emptyAsked) return { fail: 'The Master made no changes. If the goal was already met, its last message says so.' };
    e.memo(c, { emptyAsked: true, masterBuilt: false });
    return { next: 'build', note: 'No changes yet: sent back to the Master' };
  }
  e.update(c.run.id, { headSha: s.head });
  // Decisions the Master wrote at the end of its last turn.
  if (!c.memo.decisionsSaved) {
    const list = P.readDecisions(c.memo.lastFixText ?? c.memo.masterText ?? ''); // the newest turn's DECISIONS block only
    for (const d of list) {
      const last = e.hive.db.select({ n: decisions.number }).from(decisions).where(eq(decisions.projectId, c.project.id)).orderBy(desc(decisions.number)).get()?.n ?? 0;
      e.hive.db.insert(decisions).values({ projectId: c.project.id, number: last + 1, title: d.title, body: d.body, runId: c.run.id, at: Date.now() }).run();
    }
    if (list.length) addDossier(e.hive, c.project.id, 'decisions', `Run "${c.run.title}" recorded ${list.length} decision${list.length === 1 ? '' : 's'}.`, { runId: c.run.id });
    e.memo(c, { decisionsSaved: true });
  }
  return { next: 'push' };
}

/** Pushes the run's branch with a short-lived token limited to this repository. */
async function push(e: Engine, c: Ctx): Promise<Outcome> {
  const blocked = await secretGate(e, c);
  if (blocked) return blocked;
  const tok = (await c.gh.token()).token;
  const head = (await e.bridge<{ head: string }>(c, 'git.push', { name: worktreeOf(c.run.id), remote: c.gh.remote(), branch: c.run.branch, token: tok }, 300_000)).head;
  e.memo(c, { pushed: (c.memo.pushed ?? 0) + 1, ciSince: Date.now() });
  e.update(c.run.id, { headSha: head });
  e.evidence(c, 'push', { branch: c.run.branch, head });
  return { next: 'ci' };
}

export function registerBuildStages(e: Engine) {
  e.stages.set('plan', plan);
  e.stages.set('build', build);
  e.stages.set('integrate', integrate);
  e.stages.set('evidence', evidenceStage);
  e.stages.set('push', push);
}

/** The member's clone of the project on their own Bridge, required to run. */
export function memberClone(hive: Hive, userId: string, projectId: string) {
  return hive.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))).get();
}
/** True after break-glass, until the owner resumes. */
export const runsPaused = (hive: Hive) => getSetting<boolean>(hive.db, 'runs.paused') === true;
export const activeRuns = (hive: Hive, workOrderId: string) => hive.db.select().from(runs).where(and(eq(runs.workOrderId, workOrderId), inArray(runs.state, ['running', 'waiting', 'paused']), isNull(runs.endedAt))).all();
