import type { FastifyInstance } from 'fastify';
import { lockWhere } from '../lib/lock.js';
import { loadavg, cpus, totalmem, freemem } from 'node:os';
import { statfs, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { sql, ne, gte, and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { sessions, users, events, keyringEntries, ledger, runs, challenges, pushSubscriptions } from '../db/schema.js';
import { costsMoney, provider } from '../providers/catalog.js';
import { fxRate, monthStartUtc, paidAllowed } from '../providers/guard.js';
import { requireRole, requireStepUp } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

const ALARM = 0.7;
// Nothing is assumed about where Hive runs: the owner fills this in under Admin panel → Server.
const DEFAULT_HOSTING = { provider: '', endsOn: '', remindFrom: '' };

export async function controlRoutes(app: FastifyInstance) {
  const { db, config } = app.hive;

  const guardSummary = () => {
    const spentUsd = db.select({ s: sql<number>`coalesce(sum(${ledger.costUsd}), 0)` }).from(ledger).where(gte(ledger.at, monthStartUtc())).get()!.s;
    const paidOn = db.select().from(keyringEntries).all().filter((e) => { const d = provider(e.provider); return e.enabled && d && (costsMoney(d) || (d.id === 'openrouter' && e.allowPaidModels)); }).length;
    const allow = paidAllowed(app.hive), fx = fxRate(app.hive);
    return { allowPaid: allow, paidSourcesOn: paidOn, spentMonthUsd: spentUsd, spentMonthInr: Math.round(spentUsd * fx), fx,
      note: !allow ? '₹0 guard is on: paid sources can’t run.' : paidOn ? `${paidOn} paid source${paidOn > 1 ? 's' : ''} on, each with a monthly cap.` : 'Paid sources are allowed, but none is turned on.' };
  };

  app.get('/api/admin/health', async (req) => {
    requireRole(req, 'admin');
    const fs = await statfs(config.dataDir);
    const dbBytes = await stat(join(config.dataDir, 'hive.db')).then((s) => s.size).catch(() => 0);
    const mem = { total: totalmem(), free: freemem(), rss: process.memoryUsage().rss };
    const disk = { total: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize };
    const load = loadavg()[0]! / Math.max(1, cpus().length);
    const memUsed = 1 - mem.free / mem.total, diskUsed = 1 - disk.free / disk.total;
    const hosting = getSetting<typeof DEFAULT_HOSTING>(db, 'hosting') ?? DEFAULT_HOSTING;
    const daysLeft = hosting.endsOn ? Math.ceil((Date.parse(hosting.endsOn) - Date.now()) / 864e5) : null;
    return {
      version: app.hive.version, node: process.version, uptimeS: Math.round((Date.now() - app.hive.startedAt) / 1000),
      cpu: { load, cores: cpus().length, alarm: load > ALARM }, memory: { ...mem, used: memUsed, alarm: memUsed > ALARM }, disk: { ...disk, used: diskUsed, alarm: diskUsed > ALARM },
      db: { bytes: dbBytes, users: db.select({ n: sql<number>`count(*)` }).from(users).get()!.n, sessions: db.select({ n: sql<number>`count(*)` }).from(sessions).get()!.n, events: db.select({ n: sql<number>`count(*)` }).from(events).get()!.n },
      hosting: { ...hosting, daysLeft, showReminder: !!hosting.remindFrom && daysLeft !== null && Date.now() >= Date.parse(hosting.remindFrom) },
      cost: guardSummary(),
    };
  });

  app.get('/api/admin/settings', async (req) => {
    requireRole(req, 'admin');
    return { instanceName: getSetting<string>(db, 'instance.name') ?? config.name, hosting: getSetting(db, 'hosting') ?? DEFAULT_HOSTING, runsPaused: getSetting<boolean>(db, 'runs.paused') ?? false, allowPaid: paidAllowed(app.hive), fxUsdInr: fxRate(app.hive) };
  });
  app.patch('/api/admin/settings', async (req) => {
    requireRole(req, 'owner');
    const body = z.object({
      instanceName: z.string().trim().min(1).max(40).optional(),
      hosting: z.object({ provider: z.string().max(60), endsOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/), remindFrom: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/) }).optional(),
      allowPaid: z.boolean().optional(), fxUsdInr: z.number().min(1).max(1000).optional(),
    }).parse(req.body);
    // Turning on paid sources is a cost decision: fresh passkey check, and it's audited.
    if (body.allowPaid === true && !paidAllowed(app.hive)) requireStepUp(req);
    if (body.allowPaid !== undefined) {
      setSetting(db, 'guard.allowPaid', body.allowPaid);
      if (!body.allowPaid) db.update(keyringEntries).set({ allowPaidModels: false }).run(); // switching off also stops OpenRouter paid models
      app.hive.bus.publish('guard.changed', { allowPaid: body.allowPaid }, 'all');
    }
    if (body.fxUsdInr) setSetting(db, 'fx.usdInr', body.fxUsdInr);
    if (body.instanceName) setSetting(db, 'instance.name', body.instanceName);
    if (body.hosting) setSetting(db, 'hosting', body.hosting);
    audit(req, 'instance.settings', null, { fields: Object.keys(body) });
    return { ok: true };
  });

  /**
   * Which version runs, and the newest on the branch the server follows. The server updates itself every
   * 5 minutes (deploy/setup.sh): it builds the new version next to the running one and goes back if it fails.
   */
  app.get('/api/admin/version', async (req) => {
    requireRole(req, 'admin');
    const running = process.env.HIVE_COMMIT ?? null;
    const repo = process.env.HIVE_REPO ?? null, branch = process.env.HIVE_BRANCH ?? null;
    const slug = repo?.match(/github\.com[/:]([^/]+\/[^/.]+)/)?.[1] ?? null;
    let newest: { sha: string; at: string | null; message: string } | null = null;
    if (slug && branch) {
      try {
        const r = await app.hive.fetch(`https://api.github.com/repos/${slug}/commits/${encodeURIComponent(branch)}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'hive-server' }, signal: AbortSignal.timeout(5000) });
        if (r.ok) { const j = await r.json() as { sha: string; commit: { message: string; committer?: { date?: string } } }; newest = { sha: j.sha, at: j.commit.committer?.date ?? null, message: j.commit.message.split('\n')[0]!.slice(0, 140) }; }
      } catch { /* offline: show what we know */ }
    }
    const failed = newest ? existsSync(join(process.env.HIVE_ROOT ?? '/opt/hive', 'failed', newest.sha)) : false;
    const state = !running ? 'unmanaged' : !newest ? 'unknown' : newest.sha === running ? 'current' : failed ? 'failed' : 'pending';
    return { version: app.hive.version, running, branch, repo: slug, newest, state, startedAt: app.hive.startedAt };
  });

  /**
   * Break-glass: for when you think someone got in. Everyone but you is signed out and their keys locked;
   * every active run stops; nothing new starts and Playbook schedules wait; temporary tokens stop working
   * (Bridge pairing codes, the backup pull token, other people's push subscriptions). Resume lifts the pause.
   */
  app.post('/api/admin/break-glass', async (req) => {
    const me = requireRole(req, 'owner');
    requireStepUp(req);
    const r = db.delete(sessions).where(ne(sessions.userId, me.id)).run();
    lockWhere(app.hive, (userId) => userId !== me.id);
    app.hive.bridges.disconnectOthers(me.id, 'Break-glass: the owner signed everyone out.');
    setSetting(db, 'runs.paused', true);
    const active = db.select().from(runs).where(and(inArray(runs.state, ['running', 'waiting', 'paused']), isNull(runs.endedAt))).all();
    for (const run of active) app.hive.engine.cancel(run, me.id, 'Stopped by break-glass');
    const codes = db.delete(challenges).where(eq(challenges.kind, 'bridge')).run().changes;
    const pull = getSetting(db, 'backup.pullTokenHash') ? 1 : 0;
    deleteSetting(db, 'backup.pullTokenHash');
    const push = db.delete(pushSubscriptions).where(ne(pushSubscriptions.userId, me.id)).run().changes;
    const done = { sessionsEnded: r.changes, runsStopped: active.length, pairingCodes: codes, pullToken: pull, pushSubscriptions: push };
    audit(req, 'instance.break_glass', null, done);
    app.hive.bus.publish('break-glass', { by: me.displayName }, 'all');
    return { ok: true, ...done };
  });
  app.post('/api/admin/resume', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    setSetting(db, 'runs.paused', false);
    audit(req, 'instance.resumed');
    return { ok: true };
  });
}
