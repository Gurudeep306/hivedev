import { and, asc, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, ledger } from '../db/schema.js';
import { HttpError, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { PROVIDER_FOR } from './membership.js';
import type { SessionEvent } from './protocol.js';
import { mcpFor, toolsChanged, type SeenTools } from '../extensions/ext.js';

export type Live = {
  sessionId: string; userId: string; bridgeId: string; agentId: string; purpose: 'try' | 'exam' | 'run';
  startedAt: number; costUsd: number | null; asks: Set<string>; done: boolean;
};

const START_MS = 150_000; // agents fetched with npx can take a while the first time

/**
 * Agent sessions Hive has open on people's Bridges. Hive remembers which person and Bridge each belongs to,
 * so only that person can prompt it, cancel it or answer its questions.
 */
export class Sessions {
  private live = new Map<string, Live>();

  constructor(private hive: Hive) {
    hive.bridges.on('event', ({ bridgeId, userId, event }) => this.onEvent(bridgeId, userId, event));
    hive.bridges.on('offline', ({ bridgeId }) => {
      for (const s of [...this.live.values()]) if (s.bridgeId === bridgeId) this.finish(s, 'error', 'The Bridge went offline.');
    });
  }

  get(userId: string, sessionId: string) {
    const s = this.live.get(sessionId);
    if (!s || s.userId !== userId) throw notFound();
    return s;
  }
  forUser = (userId: string) => [...this.live.values()].filter((s) => s.userId === userId);

  /** Starts an agent in one of the Bridge's folders, in its own worktree, and sends the first prompt. */
  async start(userId: string, bridgeId: string, o: { agentId: string; folderId: string; prompt: string; purpose: Live['purpose'] }) {
    if (this.forUser(userId).filter((s) => !s.done).length >= 3) throw new HttpError(429, 'too_many_sessions', 'You already have 3 sessions running. Stop one first.');
    const worktree = `${o.purpose}-${newId('').slice(-8)}`;
    const r = await this.hive.bridges.send<{ sessionId: string; mcp?: SeenTools }>(userId, bridgeId, 'session.start', { agentId: o.agentId, folderId: o.folderId, worktree, mcp: mcpFor(this.hive, userId) }, START_MS);
    toolsChanged(this.hive, userId, r.mcp);
    const s: Live = { sessionId: r.sessionId, userId, bridgeId, agentId: o.agentId, purpose: o.purpose, startedAt: Date.now(), costUsd: null, asks: new Set(), done: false };
    this.live.set(s.sessionId, s);
    this.hive.bus.publish('bridge.session', { sessionId: s.sessionId, bridgeId, agentId: o.agentId, purpose: o.purpose, state: 'started' }, { userId });
    try {
      await this.hive.bridges.send(userId, bridgeId, 'session.prompt', { sessionId: s.sessionId, text: o.prompt }, 30_000);
    } catch (e) {
      this.finish(s, 'error', (e as Error).message);
      throw e;
    }
    return s;
  }

  async cancel(userId: string, sessionId: string) {
    const s = this.get(userId, sessionId);
    if (s.done) return;
    await this.hive.bridges.send(userId, s.bridgeId, 'session.cancel', { sessionId }, 10_000);
  }

  /** Your answer to an agent's question. `null` is "cancelled": never an approval. */
  async answer(userId: string, sessionId: string, requestId: string, optionId: string | null) {
    const s = this.get(userId, sessionId);
    if (!s.asks.has(requestId)) throw new HttpError(409, 'not_asked', 'That question was already answered or expired.');
    s.asks.delete(requestId);
    await this.hive.bridges.send(userId, s.bridgeId, 'permission.answer', { sessionId, requestId, optionId }, 10_000);
  }

  private onEvent(bridgeId: string, userId: string, e: SessionEvent) {
    const s = this.live.get(e.sessionId);
    if (!s || s.userId !== userId || s.bridgeId !== bridgeId) return;
    if (e.kind === 'permission') s.asks.add(e.requestId);
    else if (e.kind === 'usage' && e.costUsd != null) s.costUsd = e.costUsd;
    else if (e.kind === 'stop') this.finish(s, e.stopReason === 'cancelled' ? 'cancelled' : 'ok', e.stopReason);
    else if (e.kind === 'error') this.finish(s, 'error', e.message);
  }

  /** A Try is one prompt: when it stops, the session closes, its worktree goes, and the ledger gets one line. */
  private finish(s: Live, how: 'ok' | 'error' | 'cancelled', note: string) {
    if (s.done) return;
    s.done = true;
    s.asks.clear();
    if (s.purpose === 'try') this.hive.bridges.post(s.userId, s.bridgeId, 'session.close', { sessionId: s.sessionId, discard: true });
    const p = PROVIDER_FOR[s.agentId] ?? 'acp-other';
    const entry = this.hive.db.select({ id: keyringEntries.id }).from(keyringEntries).where(and(eq(keyringEntries.userId, s.userId), eq(keyringEntries.provider, p))).orderBy(asc(keyringEntries.position)).get();
    // A membership costs nothing extra per prompt. What the agent reports is its API-equivalent figure, kept as a note only.
    const equiv = s.costUsd != null ? ` Agent reported ~$${s.costUsd.toFixed(4)} API-equivalent.` : '';
    this.hive.db.insert(ledger).values({
      userId: s.userId, entryId: entry?.id ?? null, provider: p, model: s.agentId, purpose: s.purpose,
      status: how === 'error' ? 'error' : 'ok', latencyMs: Date.now() - s.startedAt, costUsd: null,
      note: `Bridge · ${how === 'cancelled' ? 'cancelled' : note}.${equiv}`.slice(0, 200),
    }).run();
    this.hive.bus.publish('bridge.session', { sessionId: s.sessionId, bridgeId: s.bridgeId, agentId: s.agentId, purpose: s.purpose, state: how }, { userId: s.userId });
    setTimeout(() => this.live.delete(s.sessionId), 60_000).unref();
  }

  close() { this.live.clear(); }
}
