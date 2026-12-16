import type { FastifyInstance } from 'fastify';
import { pruneUnlocks } from './lib/lock.js';
import { desc, eq, lt } from 'drizzle-orm';
import { pruneSessions } from './auth/session.js';
import { backups, challenges, keyringEntries, users } from './db/schema.js';
import { provider } from './providers/catalog.js';
import { expiryReminders, pruneReadings } from './providers/fuel.js';
import { refreshEntry } from './providers/target.js';
import { runBackup, verifyBackup } from './lib/backup.js';
import { syncAll } from './catalog/sync.js';
import { retiringNote, strongFreeNote, weeklyNote } from './catalog/news.js';
import { updateTools } from './extensions/ext.js';
import { retentionJob, weeklyJob } from './lib/policy.js';
import { eraseUser } from './lib/erase.js';
import { aiName } from './routes/admin-policy.js';
import { scheduleTick } from './chat/schedule.js';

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
    pruneReadings(app.hive);
    pruneUnlocks(app.hive);
    expiryReminders(app.hive);
    weeklyNote(app.hive);
    strongFreeNote(app.hive);
    retiringNote(app.hive);
    retentionJob(app.hive, (id, to) => eraseUser(app.hive, id, to, null));
    weeklyJob(app.hive, aiName);
  });

  /** Fuel: read every source that has a free usage API (OpenRouter) and refresh Hive's own counts. */
  const fuelJob = safe('fuel', async () => {
    for (const e of db.select().from(keyringEntries).all()) {
      const d = provider(e.provider);
      if (!d || d.auth === 'bridge' || !e.enabled) continue;
      await refreshEntry(app.hive, e);
    }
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
      // A failed restore test is a card for the owner, not only a toast that can be missed.
      if (!r.ok) for (const o of db.select({ id: users.id }).from(users).where(eq(users.role, 'owner')).all()) {
        app.hive.engine.inbox.notify(o.id, 'A backup failed its restore test', { topic: 'backup', body: `${'reason' in r && r.reason ? `${r.reason}\n` : ''}Open Admin panel → Backups, press “Back up now”, then test that one.` });
      }
    }
  });

  /** Living catalogs: providers, models, agents and extensions, re-read once a day. */
  const catalogJob = safe('catalogs', async () => { await syncAll(app.hive, { onlyStale: true }); updateTools(app.hive); });
  const first = setTimeout(catalogJob, 20_000); first.unref();

  /** Scheduled asks that are due, once a minute. */
  const scheduleJob = safe('schedule', () => scheduleTick(app.hive));

  const timers = [setInterval(scheduleJob, 60_000), setInterval(catalogJob, 3600_000), setInterval(hourly, 3600_000), setInterval(backupsJob, 10 * 60_000), setInterval(fuelJob, 15 * 60_000)];
  for (const t of timers) t.unref();
  return { stop: () => { clearTimeout(first); timers.forEach(clearInterval); } };
}
