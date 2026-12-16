import type { FastifyInstance } from 'fastify';
import { and, gte, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { backups, bridges, catalogs, keyringEntries, ledger, sessions, users } from '../db/schema.js';
import { requireRole } from '../auth/session.js';
import { provider } from '../providers/catalog.js';
import { audit } from '../lib/audit.js';

const DAY = 864e5;
/** Who asked: the person themself, or a teammate using a key shared with them. */
const asker = sql<string>`coalesce(${ledger.byUserId}, ${ledger.userId})`;
const failed = sql<number>`sum(case when ${ledger.status} = 'ok' then 0 else 1 end)`;

/**
 * Admin → People & usage: counts only. Who used Hive, how often, on which AIs, and how often it failed.
 * Never what anyone asked or got back.
 */
export async function usageRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;

  app.get('/api/admin/usage', async (req, reply) => {
    requireRole(req, 'admin');
    const { days, format, by } = z.object({ days: z.coerce.number().int().min(7).max(90).default(30), format: z.enum(['json', 'csv']).default('json'), by: z.enum(['person', 'day', 'ai']).default('person') }).parse(req.query ?? {});
    const now = Date.now();
    const start = Math.floor(now / DAY) * DAY - (days - 1) * DAY; // whole UTC days, today included
    const since = gte(ledger.at, start);

    const perDay = db.select({ d: sql<number>`cast(${ledger.at} / ${DAY} as integer)`, n: sql<number>`count(*)`, e: failed }).from(ledger).where(since).groupBy(sql`1`).all();
    const byDay = new Map(perDay.map((r) => [r.d, r]));
    const daysOut = Array.from({ length: days }, (_, i) => { const d = Math.floor(start / DAY) + i; const r = byDay.get(d); return { day: d * DAY, requests: r?.n ?? 0, errors: r?.e ?? 0 }; });

    const byAi = db.select({ provider: ledger.provider, n: sql<number>`count(*)`, e: failed, cost: sql<number>`coalesce(sum(${ledger.costUsd}), 0)` }).from(ledger).where(since).groupBy(ledger.provider).orderBy(sql`count(*) desc`).limit(12).all()
      .map((r) => ({ id: r.provider, name: r.provider === 'house' ? 'Hive free' : provider(r.provider)?.name ?? r.provider, requests: r.n, errors: r.e, costUsd: Math.round(r.cost * 100) / 100 }));

    const people = db.select({ id: users.id, username: users.username, displayName: users.displayName, role: users.role, createdAt: users.createdAt, disabledAt: users.disabledAt }).from(users).all();
    const use = new Map(db.select({ u: asker, n: sql<number>`count(*)`, e: failed, last: sql<number>`max(${ledger.at})` }).from(ledger).where(since).groupBy(asker).all().map((r) => [r.u, r]));
    const week = new Map(db.select({ u: asker, n: sql<number>`count(*)`, e: failed }).from(ledger).where(gte(ledger.at, now - 7 * DAY)).groupBy(asker).all().map((r) => [r.u, r]));
    const seen = new Map(db.select({ u: sessions.userId, last: sql<number>`max(${sessions.lastSeenAt})` }).from(sessions).groupBy(sessions.userId).all().map((r) => [r.u, r.last]));
    const ais = new Map(db.select({ u: keyringEntries.userId, n: sql<number>`count(*)` }).from(keyringEntries).groupBy(keyringEntries.userId).all().map((r) => [r.u, r.n]));
    const brs = new Map(db.select({ u: bridges.userId, n: sql<number>`count(*)` }).from(bridges).where(isNull(bridges.revokedAt)).groupBy(bridges.userId).all().map((r) => [r.u, r.n]));
    const rows = people.map((p) => {
      const u = use.get(p.id);
      return {
        ...p, lastSeenAt: Math.max(seen.get(p.id) ?? 0, u?.last ?? 0) || null, ais: ais.get(p.id) ?? 0, bridges: brs.get(p.id) ?? 0,
        requests: u?.n ?? 0, errors: u?.e ?? 0,
      };
    }).sort((a, b) => b.requests - a.requests || (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));

    // Things an admin should look at, most urgent first. Each says where to fix it.
    const attention: { level: 'high' | 'mid' | 'low'; title: string; body: string; section: string }[] = [];
    for (const p of rows) {
      const w = week.get(p.id);
      if (!p.disabledAt && w && w.n >= 5 && w.e / w.n >= 0.25) attention.push({ level: 'high', title: `${p.displayName}’s requests are failing`, body: `${w.e} of ${w.n} failed this week. Their keys may have run out or been revoked.`, section: 'usage' });
    }
    for (const a of byAi) if (a.requests >= 10 && a.errors / a.requests >= 0.2) attention.push({ level: 'mid', title: `${a.name} fails often`, body: `${a.errors} of ${a.requests} requests failed in ${days} days.`, section: 'usage' });
    const lastBackup = db.select({ at: sql<number>`max(${backups.at})`, ok: sql<number>`max(${backups.verifiedAt})` }).from(backups).get();
    if (!lastBackup?.at || now - lastBackup.at > 2 * DAY) attention.push({ level: 'high', title: 'No backup in the last 2 days', body: 'Press “Back up now”, then test the restore.', section: 'backups' });
    else if (!lastBackup.ok) attention.push({ level: 'mid', title: 'No backup has passed a restore test', body: 'Test one so you know it can be restored.', section: 'backups' });
    for (const c of db.select({ id: catalogs.id, error: catalogs.error }).from(catalogs).all()) if (c.error) attention.push({ level: 'low', title: `Catalog “${c.id}” couldn’t be read`, body: `${c.error}. It keeps its last copy.`, section: 'catalogs' });
    const soon = db.select({ n: sql<number>`count(*)` }).from(keyringEntries).where(and(gte(keyringEntries.expiresAt, now), sql`${keyringEntries.expiresAt} < ${now + 7 * DAY}`)).get()?.n ?? 0;
    if (soon) attention.push({ level: 'low', title: `${soon} key${soon === 1 ? ' ends' : 's end'} within a week`, body: 'Their owners have an Inbox reminder.', section: 'usage' });
    const idle = rows.filter((p) => !p.disabledAt && p.role !== 'owner' && (p.lastSeenAt ?? p.createdAt) < now - 60 * DAY).length;
    if (idle) attention.push({ level: 'low', title: `${idle} account${idle === 1 ? '' : 's'} unused for 60 days`, body: 'Consider disabling accounts nobody uses.', section: 'people' });
    const order = { high: 0, mid: 1, low: 2 };
    attention.sort((a, b) => order[a.level] - order[b.level]);

    if (format === 'csv') {
      // Counts only, as on screen. Cells that look like formulas are quoted so a spreadsheet won't run them.
      const cell = (v: unknown) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : t; };
      const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : '');
      const table: unknown[][] = by === 'day' ? [['day', 'requests', 'failed'], ...daysOut.map((d) => [iso(d.day).slice(0, 10), d.requests, d.errors])]
        : by === 'ai' ? [['ai', 'requests', 'failed', 'cost_usd'], ...byAi.map((a) => [a.name, a.requests, a.errors, a.costUsd])]
        : [['name', 'username', 'role', 'requests', 'failed', 'last_seen', 'ais', 'bridges', 'disabled'], ...rows.map((p) => [p.displayName, p.username, p.role, p.requests, p.errors, iso(p.lastSeenAt), p.ais, p.bridges, p.disabledAt ? 'yes' : ''])];
      audit(req, 'usage.exported', null, { by, days });
      return reply.type('text/csv').header('Content-Disposition', `attachment; filename="hive-usage-${by}-${days}d.csv"`).send(table.map((r) => r.map(cell).join(',')).join('\n') + '\n');
    }

    const total = daysOut.reduce((n, d) => n + d.requests, 0);
    const errs = daysOut.reduce((n, d) => n + d.errors, 0);
    return {
      days, since: start, total, errors: errs, active: rows.filter((p) => p.requests > 0).length,
      perDay: daysOut, byAi, byPerson: rows.filter((p) => p.requests > 0).slice(0, 12).map((p) => ({ id: p.id, name: p.displayName, requests: p.requests, errors: p.errors })),
      people: rows, attention,
    };
  });
}
