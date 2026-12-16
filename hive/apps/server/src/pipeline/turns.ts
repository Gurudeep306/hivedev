import { and, asc, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, ledger, runEvents } from '../db/schema.js';
import { PROVIDER_FOR } from '../bridge/membership.js';
import type { SessionEvent } from '../bridge/protocol.js';
import { mcpFor, toolsChanged, type SeenTools } from '../extensions/ext.js';

const START_MS = 150_000;
export const TURN_MS = 45 * 60_000;

export type TurnCtx = { runId: string; userId: string; bridgeId: string; folderId: string; projectId: string };
type Open = { ctx: TurnCtx; agentId: string; readOnly: boolean; text: string; plan: { content: string; status: string }[]; blocked: string[]; startedAt: number;
  done?: (r: TurnResult) => void; fail?: (e: Error) => void; timer?: NodeJS.Timeout };
export type TurnResult = { stopReason: string; text: string; plan: { content: string; status: string }[]; blocked: string[] };

export class TurnError extends Error {
  constructor(message: string, public kind: 'offline' | 'agent' | 'timeout' | 'limit') { super(message); }
}
/** Words agents use when a plan's limit runs out. */
const LIMIT = /usage limit|rate limit|quota|limit reached|out of (credits|usage)|5-hour limit|weekly limit|too many requests/i;

/**
 * Agent sessions that belong to runs. Each prompt is one "turn": Hive waits for the agent to stop,
 * keeps what it said, and streams everything to the run's page. Questions go to the Inbox.
 */
export class Turns {
  private open = new Map<string, Open>();

  constructor(private hive: Hive, private onPermission: (ctx: TurnCtx, sessionId: string, e: Extract<SessionEvent, { kind: 'permission' }>) => void) {
    hive.bridges.on('event', ({ bridgeId, userId, event }) => this.onEvent(bridgeId, userId, event));
    hive.bridges.on('offline', ({ bridgeId }) => {
      for (const [sid, o] of this.open) if (o.ctx.bridgeId === bridgeId) { o.fail?.(new TurnError('Your Bridge went offline.', 'offline')); this.open.delete(sid); }
    });
  }

  has = (sessionId: string) => this.open.has(sessionId);
  forRun = (runId: string) => [...this.open.entries()].filter(([, o]) => o.ctx.runId === runId).map(([sid]) => sid);

  async start(ctx: TurnCtx, o: { agentId: string; worktree: string; base?: string; readOnly?: boolean }) {
    if (!this.hive.bridges.isOnline(ctx.bridgeId)) throw new TurnError('Your Bridge is offline.', 'offline');
    const r = await this.hive.bridges.send<{ sessionId: string; mcp?: SeenTools }>(ctx.userId, ctx.bridgeId, 'session.start', { agentId: o.agentId, folderId: ctx.folderId, worktree: o.worktree, base: o.base, mode: o.readOnly ? 'read-only' : 'write', mcp: mcpFor(this.hive, ctx.userId) }, START_MS);
    toolsChanged(this.hive, ctx.userId, r.mcp);
    this.open.set(r.sessionId, { ctx, agentId: o.agentId, readOnly: !!o.readOnly, text: '', plan: [], blocked: [], startedAt: Date.now() });
    this.record(ctx, 'session', { sessionId: r.sessionId, agentId: o.agentId, readOnly: !!o.readOnly, worktree: o.worktree });
    return r.sessionId;
  }

  /** One prompt; resolves when the agent stops. */
  async prompt(sessionId: string, text: string, timeoutMs = TURN_MS): Promise<TurnResult> {
    const o = this.open.get(sessionId);
    if (!o) throw new TurnError('That session has ended.', 'agent');
    o.text = ''; o.plan = []; o.blocked = [];
    const result = new Promise<TurnResult>((resolve, reject) => {
      o.done = resolve; o.fail = reject;
      o.timer = setTimeout(() => { reject(new TurnError(`The agent didn’t finish within ${Math.round(timeoutMs / 60_000)} minutes.`, 'timeout')); void this.cancel(sessionId); }, timeoutMs);
      o.timer.unref();
    });
    this.record(o.ctx, 'prompt', { sessionId, text: text.slice(0, 4000) });
    try { await this.hive.bridges.send(o.ctx.userId, o.ctx.bridgeId, 'session.prompt', { sessionId, text }, 30_000); }
    catch (e) { clearTimeout(o.timer); throw new TurnError((e as Error).message, this.hive.bridges.isOnline(o.ctx.bridgeId) ? 'agent' : 'offline'); }
    try { return await result; } finally { clearTimeout(o.timer); }
  }

  async cancel(sessionId: string) {
    const o = this.open.get(sessionId);
    if (o) await this.hive.bridges.send(o.ctx.userId, o.ctx.bridgeId, 'session.cancel', { sessionId }, 10_000).catch(() => undefined);
  }

  /** Closes the agent; the worktree stays (its work is the run's). */
  close(sessionId: string) {
    const o = this.open.get(sessionId);
    if (!o) return;
    this.open.delete(sessionId);
    this.hive.bridges.post(o.ctx.userId, o.ctx.bridgeId, 'session.close', { sessionId });
    this.ledgerLine(o);
  }

  closeRun(runId: string) { for (const sid of this.forRun(runId)) { void this.cancel(sid); this.close(sid); } }

  answer(sessionId: string, requestId: string, optionId: string | null) {
    const o = this.open.get(sessionId);
    if (!o) return;
    this.hive.bridges.post(o.ctx.userId, o.ctx.bridgeId, 'permission.answer', { sessionId, requestId, optionId });
  }

  record(ctx: TurnCtx, kind: string, data: Record<string, unknown>) {
    if (!ctx.runId.startsWith('r_')) return; // a draft, not a run: nothing to keep
    const row = this.hive.db.insert(runEvents).values({ runId: ctx.runId, kind, data, at: Date.now() }).returning({ id: runEvents.id }).get();
    this.hive.bus.publish('run.event', { runId: ctx.runId, id: row.id, kind, data }, { userId: ctx.userId });
  }

  private onEvent(bridgeId: string, userId: string, e: SessionEvent) {
    const o = this.open.get(e.sessionId);
    if (!o || o.ctx.userId !== userId || o.ctx.bridgeId !== bridgeId) return;
    switch (e.kind) {
      case 'text': if (!e.thought) o.text += e.text; this.record(o.ctx, 'text', { sessionId: e.sessionId, text: e.text, thought: e.thought }); break;
      case 'tool': this.record(o.ctx, 'tool', { sessionId: e.sessionId, title: e.title, status: e.status, toolKind: e.toolKind }); break;
      case 'plan': o.plan = e.entries; this.record(o.ctx, 'plan', { sessionId: e.sessionId, entries: e.entries }); break;
      case 'blocked': o.blocked.push(e.what); this.record(o.ctx, 'blocked', { sessionId: e.sessionId, what: e.what }); break;
      case 'usage': break;
      case 'permission':
        this.record(o.ctx, 'permission', { sessionId: e.sessionId, title: e.title });
        // Planning and review are read-only: nothing to approve there, so the answer is "cancelled".
        if (o.readOnly) this.answer(e.sessionId, e.requestId, null);
        else this.onPermission(o.ctx, e.sessionId, e);
        break;
      case 'stop': this.record(o.ctx, 'stop', { sessionId: e.sessionId, stopReason: e.stopReason }); o.done?.({ stopReason: e.stopReason, text: o.text, plan: o.plan, blocked: o.blocked }); break;
      case 'error':
        this.record(o.ctx, 'error', { sessionId: e.sessionId, message: e.message });
        o.fail?.(new TurnError(e.message, LIMIT.test(e.message) ? 'limit' : 'agent'));
        break;
    }
  }

  private ledgerLine(o: Open) {
    const runId = o.ctx.runId.startsWith('r_') ? o.ctx.runId : null;
    const p = PROVIDER_FOR[o.agentId] ?? 'acp-other';
    const entry = this.hive.db.select({ id: keyringEntries.id }).from(keyringEntries).where(and(eq(keyringEntries.userId, o.ctx.userId), eq(keyringEntries.provider, p))).orderBy(asc(keyringEntries.position)).get();
    this.hive.db.insert(ledger).values({ userId: o.ctx.userId, entryId: entry?.id ?? null, provider: p, model: o.agentId, purpose: runId ? 'run' : o.ctx.runId.startsWith('ask-') ? 'ask' : 'spec', runId, projectId: o.ctx.projectId, status: 'ok', latencyMs: Date.now() - o.startedAt, costUsd: null, note: `Bridge · run ${o.ctx.runId}`.slice(0, 200) }).run();
  }

  shutdown() { for (const o of this.open.values()) { clearTimeout(o.timer); } this.open.clear(); }
}
