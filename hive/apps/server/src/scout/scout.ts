// Scout: the agent that runs the hive for you. You write in plain words; Scout picks the project, asks the AI that
// leads to read the code and choose one action, and Hive carries the action out. The AI never calls Hive itself, and
// what Scout may do is fixed here: start a run, schedule one, stop one of yours, or answer. Merging stays yours.
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { playbooks, projectMembers, projects, runs, scoutMessages, users, workOrders, type Schedule, type ScoutRef } from '../db/schema.js';
import { auditAs } from '../lib/audit.js';
import { newId } from '../lib/ids.js';
import { getSetting } from '../lib/settings.js';
import { pickMaster } from '../bridge/master.js';
import { memberClone } from '../pipeline/engine.js';
import { nextRun, validTz } from '../pipeline/playbooks.js';
import { readJson, scoutPrompt } from '../pipeline/prompts.js';
import { agentName } from '../pipeline/names.js';
import { Body, checkBody, woHash } from '../routes/work-orders.js';
import { pbHash } from '../routes/playbooks.js';

export type ScoutSettings = { on: boolean; autoStart: boolean; maxActive: number; perDay: number };
export const SCOUT_DEFAULTS: ScoutSettings = { on: false, autoStart: true, maxActive: 2, perDay: 10 };
export const scoutSettings = (hive: Hive, userId: string): ScoutSettings => ({ ...SCOUT_DEFAULTS, ...(getSetting<Partial<ScoutSettings>>(hive.db, `scout.${userId}`) ?? {}) });

type Decision = {
  action?: string; reply?: string; title?: string; goal?: string; acceptance?: unknown; risks?: unknown; runId?: string;
  every?: string; at?: string; day?: number;
};
const ACTIVE = ['running', 'waiting', 'paused'] as const;
const strs = (x: unknown) => (Array.isArray(x) ? x : []).map(String).map((s) => s.slice(0, 500)).slice(0, 20);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);

export class Scout {
  /** One message at a time per person: an AI turn takes a while. */
  private busy = new Set<string>();
  constructor(private hive: Hive) {}

  say(userId: string, role: 'you' | 'scout' | 'step', text: string, ref?: ScoutRef) {
    const row = this.hive.db.insert(scoutMessages).values({ id: newId('sm_'), userId, role, text: text.slice(0, 20_000), ref: ref ?? null, at: Date.now() }).returning().get();
    this.hive.bus.publish('scout.message', row, { userId });
    return row;
  }

  messages(userId: string, limit = 100) {
    return this.hive.db.select().from(scoutMessages).where(eq(scoutMessages.userId, userId)).orderBy(desc(scoutMessages.at)).limit(limit).all().reverse();
  }

  /** Runs Scout started for this person that are still going. */
  activeRuns(userId: string) {
    return this.hive.db.select().from(runs).where(and(eq(runs.userId, userId), inArray(runs.state, [...ACTIVE]))).all().filter((r) => r.memo.scout);
  }

  /** Projects you can start work in (member or more), with your clone. */
  private projectsOf(userId: string) {
    return this.hive.db.select({ p: projects, role: projectMembers.role }).from(projects)
      .innerJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId))).all()
      .filter((x) => x.role !== 'viewer').map((x) => x.p);
  }

  /** The project a message is about: named in it, or the only one. Null when it isn't clear. */
  pickProject(userId: string, text: string) {
    const ps = this.projectsOf(userId);
    if (ps.length <= 1) return { project: ps[0] ?? null, all: ps };
    const w = new Set(words(text));
    const scored = ps.map((p) => {
      const names = new Set([...words(p.name), ...words(p.repo.split('/')[1] ?? ''), p.repo.toLowerCase().split('/')[1] ?? '']);
      return { p, score: [...names].filter((n) => w.has(n) || text.toLowerCase().includes(n) && n.length > 3).length };
    }).sort((a, b) => b.score - a.score);
    const best = scored[0]!, second = scored[1]!;
    return { project: best.score > 0 && best.score > second.score ? best.p : null, all: ps };
  }

  /** Your message. Answers come as Scout messages (live, over the stream). */
  async handle(userId: string, text: string, opts: { projectId?: string; replyTo?: string } = {}) {
    const s = scoutSettings(this.hive, userId);
    let request = text.trim();
    if (opts.replyTo) {
      const q = this.hive.db.select().from(scoutMessages).where(and(eq(scoutMessages.id, opts.replyTo), eq(scoutMessages.userId, userId))).get();
      if (!q?.ref?.pending || !q.ref.choices?.some((c) => c.id === opts.projectId)) { this.say(userId, 'scout', 'That question has expired. Ask me again.'); return; }
      request = q.ref.pending;
    }
    if (!request) return;
    this.say(userId, 'you', opts.replyTo ? (this.projectsOf(userId).find((p) => p.id === opts.projectId)?.name ?? text) : request);
    if (!s.on) { this.say(userId, 'scout', 'I’m switched off. Turn me on in Settings → Scout, and I’ll take it from there.', { tone: 'need' }); return; }
    if (this.busy.has(userId)) { this.say(userId, 'scout', 'I’m still on your last message. Give me a moment.'); return; }
    this.busy.add(userId);
    try { await this.think(userId, request, s, opts.projectId); }
    catch (e) {
      if ((e as { code?: string }).code === 'runs_paused') this.say(userId, 'scout', (e as Error).message, { tone: 'need' });
      else this.say(userId, 'scout', `Something went wrong on my side: ${(e as Error).message.slice(0, 300)}`, { tone: 'fail' });
    }
    finally { this.busy.delete(userId); }
  }

  private async think(userId: string, request: string, s: ScoutSettings, projectId?: string) {
    const { db } = this.hive;
    const { project, all } = projectId ? { project: this.projectsOf(userId).find((p) => p.id === projectId) ?? null, all: this.projectsOf(userId) } : this.pickProject(userId, request);
    if (!all.length) { this.say(userId, 'scout', 'You don’t have a project yet. Add one first (Settings → Advanced → Projects): pick a GitHub repository and your clone of it.', { tone: 'need' }); return; }
    if (!project) {
      this.say(userId, 'scout', 'Which project is this for?', { choices: all.map((p) => ({ id: p.id, label: p.name })), pending: request });
      return;
    }
    const m = memberClone(this.hive, userId, project.id);
    if (!m?.bridgeId || !m.folderId) { this.say(userId, 'scout', `I need your clone of ${project.name} to read its code. Set it in the project (Settings → Advanced → Projects → ${project.name}).`, { projectId: project.id, tone: 'need' }); return; }
    const { choice } = pickMaster(this.hive, userId, Date.now(), project.rules.allowedProviders, { bridgeId: m.bridgeId });
    if (choice.kind !== 'bridge') {
      this.say(userId, 'scout', choice.kind === 'wait' ? `Nobody can read the code right now: ${choice.reason}` : 'I read code through an agent on your laptop. Start your Bridge with Claude Code or Codex signed in, and let it take the Master exam (Settings → Advanced → Agents).', { projectId: project.id, tone: 'need' });
      return;
    }
    const who = agentName(this.hive, choice.agentId, m.bridgeId) ?? choice.agentId;
    this.say(userId, 'step', `Reading ${project.name} with ${who}…`, { projectId: project.id, tone: 'work' });

    const tz = db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId)).get()?.tz ?? 'UTC';
    const recent = db.select().from(runs).where(and(eq(runs.projectId, project.id), eq(runs.userId, userId))).orderBy(desc(runs.startedAt)).limit(10).all();
    const ctx = { runId: `scout-${userId}`, userId, bridgeId: m.bridgeId, folderId: m.folderId, projectId: project.id };
    const sid = await this.hive.engine.turns.start(ctx, { agentId: choice.agentId, worktree: '', readOnly: true });
    let d: Decision | null;
    try {
      const r = await this.hive.engine.turns.prompt(sid, scoutPrompt(project.repo, request, {
        timeZone: tz,
        runs: recent.map((x) => ({ id: x.id, title: x.title, state: x.state, stage: x.stage, note: x.note, when: new Date(x.startedAt).toISOString().slice(0, 16).replace('T', ' ') })),
      }), 5 * 60_000);
      d = readJson<Decision>(r.text);
      if (!d && r.text.trim()) d = { action: 'answer', reply: r.text.trim() };
    } finally { this.hive.engine.turns.close(sid); }
    if (!d?.action) { this.say(userId, 'scout', 'I couldn’t work out what to do. Could you say it another way?'); return; }
    await this.act(userId, project, m, d, s, tz, recent.map((x) => x.id));
  }

  private async act(userId: string, project: typeof projects.$inferSelect, m: { bridgeId: string | null; folderId: string | null }, d: Decision, s: ScoutSettings, tz: string, known: string[]) {
    const { db, engine } = this.hive;
    const reply = (d.reply ?? '').trim().slice(0, 4000);
    if (d.action === 'answer') { this.say(userId, 'scout', reply || 'I don’t have an answer to that.', { projectId: project.id }); return; }

    if (d.action === 'stop') {
      const r = d.runId && known.includes(d.runId) ? engine.get(d.runId) : undefined;
      if (!r || r.userId !== userId || !(ACTIVE as readonly string[]).includes(r.state)) { this.say(userId, 'scout', 'I couldn’t find a run of yours that’s still going by that description.'); return; }
      this.say(userId, 'scout', reply || `Stopping “${r.title}”.`, { runId: r.id, projectId: project.id, tone: 'done' });
      engine.cancel(r, userId);
      auditAs(this.hive, userId, 'scout.stopped_run', r.id, { by: 'scout' });
      return;
    }

    if (d.action !== 'build' && d.action !== 'schedule') { this.say(userId, 'scout', reply || 'I couldn’t work out what to do. Could you say it another way?'); return; }
    const title = String(d.title ?? '').trim().slice(0, 120);
    const parsed = Body.safeParse({ goal: String(d.goal ?? '').trim().slice(0, 8000), acceptance: strs(d.acceptance), risks: strs(d.risks), master: null, workers: [], budget: { maxTurns: 30, maxMinutes: 60, maxPaidInr: 0 }, allowedProviders: project.rules.allowedProviders });
    if (!title || !parsed.success) { this.say(userId, 'scout', 'The draft I got back wasn’t complete. Try again, perhaps with a little more detail.'); return; }
    const body = parsed.data;
    checkBody(this.hive, userId, project.rules, body);

    if (d.action === 'schedule') {
      const every = d.every === 'day' || d.every === 'weekdays' || d.every === 'week' ? d.every : null;
      const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(d.at ?? '')) ? String(d.at) : null;
      if (!every || !at) { this.say(userId, 'scout', 'When should it run? For example: “every weekday at 09:00”.'); return; }
      const schedule: Schedule = { every, at, ...(every === 'week' ? { day: Math.max(0, Math.min(6, Number(d.day ?? 1))) } : {}), tz: validTz(tz) ? tz : 'UTC' };
      const x = { name: title, template: { ...body, title }, variables: [], schedule, scheduleVars: null };
      const id = newId('pb_'), now = Date.now();
      // You turned Scout on with a fresh passkey check: that is your signature for what it writes.
      db.insert(playbooks).values({ id, projectId: project.id, userId, ...x, hash: pbHash(project.id, x as never), signedAt: s.autoStart ? now : null, nextRunAt: s.autoStart ? nextRun(schedule, now) : null }).run();
      auditAs(this.hive, userId, 'scout.scheduled', id, { project: project.id, every, at });
      const when = s.autoStart ? new Date(nextRun(schedule, now)).toLocaleString('en-GB', { timeZone: schedule.tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
      this.say(userId, 'scout', `${reply ? `${reply} ` : ''}${when ? `I’ll run “${title}” ${every === 'day' ? 'every day' : every === 'weekdays' ? 'every weekday' : 'every week'} at ${at}. First run: ${when}.` : `I wrote the Playbook “${title}”. Sign it to start the schedule.`}`, { playbookId: id, projectId: project.id, tone: 'done' });
      return;
    }

    // A build: within your limits, write the Work Order and start it.
    const mine = this.activeRuns(userId);
    if (mine.length >= s.maxActive) { this.say(userId, 'scout', `I already have ${mine.length} run${mine.length === 1 ? '' : 's'} going for you (your limit is ${s.maxActive}). I’ll take new work when one finishes, or raise the limit in Settings → Scout.`, { tone: 'need' }); return; }
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const today = db.select({ id: runs.id, memo: runs.memo }).from(runs).where(and(eq(runs.userId, userId), gte(runs.startedAt, dayStart.getTime()))).all().filter((r) => r.memo.scout).length;
    if (today >= s.perDay) { this.say(userId, 'scout', `I’ve started ${today} runs for you today, which is your daily limit. Raise it in Settings → Scout, or ask me tomorrow.`, { tone: 'need' }); return; }

    const id = newId('wo_'), now = Date.now();
    db.insert(workOrders).values({ id, version: 1, projectId: project.id, userId, title, body, hash: woHash(project.id, title, body), ...(s.autoStart ? { signedBy: userId, signedAt: now } : {}) }).run();
    auditAs(this.hive, userId, 'scout.wrote_work_order', id, { project: project.id, signed: s.autoStart });
    if (!s.autoStart) { this.say(userId, 'scout', `${reply ? `${reply} ` : ''}I wrote “${title}”. Read it and start it when you’re happy.`, { workOrderId: id, projectId: project.id, tone: 'need' }); return; }
    const wo = db.select().from(workOrders).where(and(eq(workOrders.id, id), eq(workOrders.version, 1))).get()!;
    const runId = engine.create(userId, wo, { bridgeId: m.bridgeId, folderId: m.folderId }, 'work', { scout: true });
    auditAs(this.hive, userId, 'scout.started_run', runId, { workOrder: id });
    this.say(userId, 'scout', `${reply ? `${reply} ` : ''}I started “${title}”. I’ll tell you how it goes, and ask you before anything is merged.`, { runId, projectId: project.id, tone: 'work' });
  }

  /** Forget the conversation (runs and Work Orders stay). */
  clear(userId: string) { this.hive.db.delete(scoutMessages).where(eq(scoutMessages.userId, userId)).run(); }
  /** Older than 90 days: gone. */
  prune(now = Date.now()) { this.hive.db.delete(scoutMessages).where(lt(scoutMessages.at, now - 90 * 864e5)).run(); }
}
