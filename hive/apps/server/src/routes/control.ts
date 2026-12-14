import type { FastifyInstance } from 'fastify';
import { loadavg, cpus, totalmem, freemem } from 'node:os';
import { statfs, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { sql, ne } from 'drizzle-orm';
import { z } from 'zod';
import { sessions, users, events } from '../db/schema.js';
import { requireRole, requireStepUp } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { getSetting, setSetting } from '../lib/settings.js';

const ALARM = 0.7;
const DEFAULT_HOSTING = { provider: 'AWS EC2 (Stockholm)', endsOn: '2027-05-14', remindFrom: '2027-03-01' };

export async function controlRoutes(app: FastifyInstance) {
  const { db, config } = app.hive;

  app.get('/api/admin/health', async (req) => {
    requireRole(req, 'admin');
    const fs = await statfs(config.dataDir);
    const dbBytes = await stat(join(config.dataDir, 'hive.db')).then((s) => s.size).catch(() => 0);
    const mem = { total: totalmem(), free: freemem(), rss: process.memoryUsage().rss };
    const disk = { total: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize };
    const load = loadavg()[0]! / Math.max(1, cpus().length);
    const memUsed = 1 - mem.free / mem.total, diskUsed = 1 - disk.free / disk.total;
    const hosting = getSetting<typeof DEFAULT_HOSTING>(db, 'hosting') ?? DEFAULT_HOSTING;
    const daysLeft = Math.ceil((Date.parse(hosting.endsOn) - Date.now()) / 864e5);
    return {
      version: app.hive.version, node: process.version, uptimeS: Math.round((Date.now() - app.hive.startedAt) / 1000),
      cpu: { load, cores: cpus().length, alarm: load > ALARM }, memory: { ...mem, used: memUsed, alarm: memUsed > ALARM }, disk: { ...disk, used: diskUsed, alarm: diskUsed > ALARM },
      db: { bytes: dbBytes, users: db.select({ n: sql<number>`count(*)` }).from(users).get()!.n, sessions: db.select({ n: sql<number>`count(*)` }).from(sessions).get()!.n, events: db.select({ n: sql<number>`count(*)` }).from(events).get()!.n },
      hosting: { ...hosting, daysLeft, showReminder: Date.now() >= Date.parse(hosting.remindFrom) },
      cost: { paidSourcesThisMonth: 0, note: '₹0 guard: no paid sources are connected.' },
    };
  });

  app.get('/api/admin/settings', async (req) => {
    requireRole(req, 'admin');
    return { instanceName: getSetting<string>(db, 'instance.name') ?? config.name, hosting: getSetting(db, 'hosting') ?? DEFAULT_HOSTING, runsPaused: getSetting<boolean>(db, 'runs.paused') ?? false };
  });
  app.patch('/api/admin/settings', async (req) => {
    requireRole(req, 'owner');
    const body = z.object({
      instanceName: z.string().trim().min(1).max(40).optional(),
      hosting: z.object({ provider: z.string().max(60), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), remindFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional(),
    }).parse(req.body);
    if (body.instanceName) setSetting(db, 'instance.name', body.instanceName);
    if (body.hosting) setSetting(db, 'hosting', body.hosting);
    audit(req, 'instance.settings', null, { fields: Object.keys(body) });
    return { ok: true };
  });

  /** Break-glass: everyone else is signed out and runs are paused (runs exist from phase 5). */
  app.post('/api/admin/break-glass', async (req) => {
    const me = requireRole(req, 'owner');
    requireStepUp(req);
    const r = db.delete(sessions).where(ne(sessions.userId, me.id)).run();
    setSetting(db, 'runs.paused', true);
    audit(req, 'instance.break_glass', null, { sessionsEnded: r.changes });
    app.hive.bus.publish('break-glass', { by: me.displayName }, 'all');
    return { ok: true, sessionsEnded: r.changes };
  });
  app.post('/api/admin/resume', async (req) => {
    requireRole(req, 'owner');
    setSetting(db, 'runs.paused', false);
    audit(req, 'instance.resumed');
    return { ok: true };
  });
}
