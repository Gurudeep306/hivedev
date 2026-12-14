import type { FastifyInstance } from 'fastify';
import { desc, eq, lt } from 'drizzle-orm';
import { pruneSessions } from './auth/session.js';
import { backups, challenges } from './db/schema.js';
import { runBackup, verifyBackup } from './lib/backup.js';

const NIGHTLY_HOUR = 2.5; // 02:30 server time
const RESTORE_TEST_DAYS = 30;

/** In-process jobs: small and few, so no queue service is needed on a 1 GB server. */
export function startJobs(app: FastifyInstance) {
  const { db, bus } = app.hive;
  const safe = (name: string, fn: () => unknown) => async () => { try { await fn(); } catch (e) { app.log.error(e, `${name} job failed`); } };

  const hourly = safe('hourly', () => {
    bus.prune();
    pruneSessions({ server: app });
    db.delete(challenges).where(lt(challenges.expiresAt, Date.now())).run();
  });

  const backupsJob = safe('backup', async () => {
    const now = new Date(), hour = now.getHours() + now.getMinutes() / 60;
    const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
    const lastNightly = db.select().from(backups).where(eq(backups.kind, 'nightly')).orderBy(desc(backups.at)).get();
    if (hour >= NIGHTLY_HOUR && (!lastNightly || lastNightly.at < midnight.getTime())) {
      const b = await runBackup(app.hive, 'nightly');
      bus.publish('backup.done', { id: b.id, bytes: b.bytes }, 'admins');
    }
    // Monthly restore test of the newest backup.
    const newest = db.select().from(backups).orderBy(desc(backups.at)).get();
    const lastVerified = db.select().from(backups).orderBy(desc(backups.verifiedAt)).get()?.verifiedAt ?? 0;
    if (newest && Date.now() - lastVerified > RESTORE_TEST_DAYS * 864e5) {
      const r = verifyBackup(app.hive, newest.id);
      bus.publish(r.ok ? 'backup.verified' : 'backup.verify_failed', { id: newest.id }, 'admins');
    }
  });

  const timers = [setInterval(hourly, 3600_000), setInterval(backupsJob, 10 * 60_000)];
  for (const t of timers) t.unref();
  return { stop: () => timers.forEach(clearInterval) };
}
