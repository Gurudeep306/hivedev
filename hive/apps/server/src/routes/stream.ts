import type { FastifyInstance } from 'fastify';
import { asc, gt } from 'drizzle-orm';
import { events } from '../db/schema.js';
import { requireUser } from '../auth/session.js';
import { visibleTo, type HiveEvent } from '../lib/events.js';

export const HEARTBEAT_MS = 15_000;
const REPLAY_MAX = 500;

/** One Server-Sent Events stream per browser tab group. Resumes with Last-Event-ID. */
export async function streamRoutes(app: FastifyInstance) {
  const { db, bus } = app.hive;

  app.get('/api/stream', async (req, reply) => {
    const user = requireUser(req);
    const last = Number(req.headers['last-event-id'] ?? (req.query as Record<string, string>).lastEventId ?? 0) || 0;
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const send = (ev: HiveEvent) => res.write(`id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify({ at: ev.at, data: ev.data })}\n\n`);
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ user: user.id, version: app.hive.version })}\n\n`);

    // Replay what was missed (only what this user may see).
    if (last > 0) {
      const missed = db.select().from(events).where(gt(events.id, last)).orderBy(asc(events.id)).limit(REPLAY_MAX + 1).all();
      if (missed.length > REPLAY_MAX) res.write(`event: reset\ndata: {}\n\n`); // too far behind: reload state instead
      else for (const e of missed) if (visibleTo(e, user)) send(e as HiveEvent);
    }

    const onEvent = (ev: HiveEvent) => { if (visibleTo(ev, user)) send(ev); };
    bus.on('event', onEvent);
    const beat = setInterval(() => res.write(`: beat ${Date.now()}\n\n`), HEARTBEAT_MS);
    const close = () => { clearInterval(beat); bus.off('event', onEvent); };
    req.raw.on('close', close);
    res.on('error', close);
  });
}
