import { EventEmitter } from 'node:events';
import { lt } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { events } from '../db/schema.js';

export type HiveEvent = { id: number; at: number; userId: string | null; audience: 'user' | 'admins' | 'all'; type: string; data: unknown };

/** Stores every event (for Last-Event-ID replay) and fans it out to open SSE streams. */
export class EventBus extends EventEmitter {
  constructor(private db: DB) { super(); this.setMaxListeners(0); }
  publish(type: string, data: unknown, to: { userId: string } | 'admins' | 'all'): HiveEvent {
    const audience = typeof to === 'string' ? to : 'user';
    const userId = typeof to === 'string' ? null : to.userId;
    const row = this.db.insert(events).values({ type, data: data as object, audience, userId }).returning().get();
    const ev: HiveEvent = { id: row.id, at: row.at, userId: row.userId, audience: row.audience, type: row.type, data: row.data };
    this.emit('event', ev);
    return ev;
  }
  /** Keep a day of events; streams older than that start fresh. */
  prune(maxAgeMs = 24 * 3600_000) { this.db.delete(events).where(lt(events.at, Date.now() - maxAgeMs)).run(); }
}

export const visibleTo = (ev: Pick<HiveEvent, 'audience' | 'userId'>, user: { id: string; role: string }) =>
  ev.audience === 'all' || (ev.audience === 'admins' && (user.role === 'owner' || user.role === 'admin')) || (ev.audience === 'user' && ev.userId === user.id);
