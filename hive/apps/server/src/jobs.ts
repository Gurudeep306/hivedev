import type { FastifyInstance } from 'fastify';
import { pruneSessions } from './auth/session.js';
import { challenges } from './db/schema.js';
import { lt } from 'drizzle-orm';

/** In-process jobs: small and few, so no queue service is needed on a 1 GB server. */
export function startJobs(app: FastifyInstance) {
  const { db, bus } = app.hive;
  const hourly = () => {
    try {
      bus.prune();
      pruneSessions({ server: app });
      db.delete(challenges).where(lt(challenges.expiresAt, Date.now())).run();
    } catch (e) { app.log.error(e, 'hourly job failed'); }
  };
  const timers = [setInterval(hourly, 3600_000)];
  for (const t of timers) t.unref();
  return { stop: () => timers.forEach(clearInterval) };
}
