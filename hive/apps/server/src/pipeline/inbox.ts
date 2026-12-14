import { EventEmitter } from 'node:events';
import { and, eq, lt } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { inboxItems, type InboxOption } from '../db/schema.js';
import { HttpError, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

export type Item = typeof inboxItems.$inferSelect;
export type Ask = {
  userId: string; runId?: string; projectId?: string; kind: Item['kind']; topic: string; title: string; body?: string;
  options?: InboxOption[]; ref?: Record<string, unknown>; expiresInMs?: number;
};

/**
 * What needs you. Each card is answered once. A card that expires or is cancelled answers `cancelled`,
 * and an error is never an approval: whoever waits on a card treats anything but a chosen option as "no".
 */
export class Inbox extends EventEmitter<{ answered: [Item]; created: [Item] }> {
  constructor(private hive: Hive) { super(); }

  ask(a: Ask): Item {
    const row = this.hive.db.insert(inboxItems).values({
      id: newId('ib_'), userId: a.userId, runId: a.runId ?? null, projectId: a.projectId ?? null, kind: a.kind, topic: a.topic,
      title: a.title.slice(0, 300), body: a.body?.slice(0, 8000) ?? null, options: a.options ?? [], ref: a.ref ?? null,
      state: a.kind === 'notify' ? 'open' : 'open', expiresAt: a.expiresInMs ? Date.now() + a.expiresInMs : null, at: Date.now(),
    }).returning().get();
    this.hive.bus.publish('inbox.new', { id: row.id, kind: row.kind, topic: row.topic, title: row.title, runId: row.runId }, { userId: a.userId });
    this.emit('created', row);
    return row;
  }

  notify(userId: string, title: string, extra: Omit<Ask, 'userId' | 'title' | 'kind' | 'topic'> & { topic?: string } = {}) {
    return this.ask({ ...extra, userId, title, kind: 'notify', topic: extra.topic ?? 'notice' });
  }

  get(userId: string, id: string) {
    const it = this.hive.db.select().from(inboxItems).where(and(eq(inboxItems.id, id), eq(inboxItems.userId, userId))).get();
    if (!it) throw notFound('No such card.');
    return it;
  }

  /** Your answer. Only an option the card offered counts; a notify card is just marked read. */
  answer(userId: string, id: string, optionId: string | null, note?: string) {
    const it = this.get(userId, id);
    if (it.state !== 'open') throw new HttpError(409, 'answered', 'This card was already answered or has expired.');
    if (it.kind === 'notify') { this.hive.db.update(inboxItems).set({ state: 'read', answeredAt: Date.now() }).where(eq(inboxItems.id, id)).run(); return { ...it, state: 'read' as const }; }
    const chosen = optionId && it.options.some((o) => o.id === optionId) ? optionId : null;
    if (optionId && !chosen) throw new HttpError(400, 'option', 'That isn’t one of the choices.');
    return this.settle(it, chosen ? 'answered' : 'cancelled', chosen, userId, note);
  }

  /** Closes cards nobody needs any more (the run ended, the question went away). They answer `cancelled`. */
  cancelFor(runId: string, topic?: string) {
    const open = this.hive.db.select().from(inboxItems).where(and(eq(inboxItems.runId, runId), eq(inboxItems.state, 'open'))).all();
    for (const it of open) if (!topic || it.topic === topic) this.settle(it, it.kind === 'notify' ? 'read' : 'cancelled', null, null);
  }

  expire(now = Date.now()) {
    for (const it of this.hive.db.select().from(inboxItems).where(and(eq(inboxItems.state, 'open'), lt(inboxItems.expiresAt, now))).all()) this.settle(it, 'cancelled', null, null, 'Expired');
  }

  private settle(it: Item, state: Item['state'], answer: string | null, by: string | null, note?: string) {
    const upd = { state, answer, answeredBy: by, answeredAt: Date.now(), note: note?.slice(0, 2000) ?? null };
    this.hive.db.update(inboxItems).set(upd).where(and(eq(inboxItems.id, it.id), eq(inboxItems.state, 'open'))).run();
    const done = { ...it, ...upd };
    this.hive.bus.publish('inbox.answered', { id: it.id, state, runId: it.runId }, { userId: it.userId });
    this.emit('answered', done);
    return done;
  }
}
