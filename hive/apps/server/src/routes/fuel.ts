import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fuelAlerts, keyringEntries, ledger, users } from '../db/schema.js';
import { requireRole, requireUser } from '../auth/session.js';
import { HttpError, notFound } from '../lib/errors.js';
import { costsMoney, isFreeTier, provider } from '../providers/catalog.js';
import { chat } from '../providers/client.js';
import { blockReason, couldCost, fxRate, monthStartUtc, paidAllowed, spentThisMonth } from '../providers/guard.js';
import { entriesOf, ledgerSince, meters, monthTotals, recordRequest } from '../providers/fuel.js';
import { isLocked, refreshEntry, targetFor } from '../providers/target.js';
import { unlockedKey } from '../lib/lock.js';

const csvCell = (v: unknown) => { const s = v == null ? '' : String(v); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

export async function fuelRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;
  const doRefresh = (e: Parameters<typeof refreshEntry>[1], sessionId?: string) => refreshEntry(hive, e, sessionId);

  /** Order in which a run would use your sources, and why any would be skipped. Free tiers are skipped for private work. */
  const routing = (userId: string, sessionId?: string, privateWork = false) => entriesOf(hive, userId).map((e) => {
    const def = provider(e.provider);
    let reason: string | null = null;
    if (!def) reason = 'Not in the catalog.';
    else if (e.status === 'failing') reason = e.statusDetail ?? 'The key is failing.';
    else if (isLocked(hive, e) && !unlockedKey(hive, sessionId, userId)) reason = 'Locked with your passkey: usable only while you have your keys unlocked.';
    else if (privateWork && isFreeTier(def)) reason = 'Free tier: blocked for private projects.';
    else reason = blockReason(hive, e, def.id === 'openrouter' ? 'openrouter/free' : 'default');
    return { id: e.id, usable: !reason, reason };
  });

  app.get('/api/fuel', async (req) => {
    const u = requireUser(req);
    const entries = entriesOf(hive, u.id);
    const totals = monthTotals(hive, u.id);
    const sources = entries.map((e) => {
      const def = provider(e.provider);
      return { id: e.id, provider: e.provider, name: def?.name ?? e.provider, mono: def?.mono ?? '?', cost: def?.cost, fuel: def?.fuel, label: e.label, plan: e.plan, enabled: e.enabled, status: e.status, statusDetail: e.statusDetail, monthlyCapUsd: e.monthlyCapUsd, spentMonthUsd: spentThisMonth(hive, e.id), meters: meters(hive, e.id) };
    });
    const all = sources.flatMap((s) => s.meters.map((m) => ({ ...m, source: s })));
    const next = all.filter((m) => m.resetsAt && m.resetsAt > Date.now()).sort((a, b) => a.resetsAt! - b.resetsAt!)[0];
    const low = all.filter((m) => m.pct != null).sort((a, b) => b.pct! - a.pct!)[0];
    const alerts = db.select().from(fuelAlerts).where(and(eq(fuelAlerts.userId, u.id), isNull(fuelAlerts.readAt))).orderBy(desc(fuelAlerts.at)).limit(20).all();
    return {
      fx: fxRate(hive), paidAllowed: paidAllowed(hive),
      summary: {
        spentMonthUsd: totals.costUsd, requestsMonth: totals.requests, cacheHitRate: totals.tokensIn ? totals.tokensCached / totals.tokensIn : null,
        nextReset: next ? { at: next.resetsAt, label: `${next.source.name} · ${next.label}` } : null,
        highest: low ? { pct: low.pct, label: `${low.source.name} · ${low.label}` } : null,
      },
      sources, routing: routing(u.id, req.session?.id), alerts,
    };
  });

  app.post('/api/fuel/refresh', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    for (const e of entriesOf(hive, u.id)) await doRefresh(e, req.session?.id);
    return { ok: true };
  });

  app.post('/api/fuel/alerts/read', async (req) => {
    const u = requireUser(req);
    db.update(fuelAlerts).set({ readAt: Date.now() }).where(and(eq(fuelAlerts.userId, u.id), isNull(fuelAlerts.readAt))).run();
    return { ok: true };
  });

  app.get('/api/fuel/ledger', async (req, reply) => {
    const u = requireUser(req);
    const q = z.object({ range: z.enum(['today', 'week', 'month', 'all']).default('month'), before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(500).default(100), format: z.enum(['json', 'csv']).default('json') }).parse(req.query);
    const since = q.range === 'all' ? 0 : q.range === 'month' ? monthStartUtc() : Date.now() - (q.range === 'week' ? 7 : 1) * 864e5;
    const rows = ledgerSince(hive, u.id, since, q.format === 'csv' ? 10_000 : q.limit, q.before);
    const names = new Map(entriesOf(hive, u.id).map((e) => [e.id, `${provider(e.provider)?.name ?? e.provider} · ${e.label}`]));
    const out = rows.map((r) => ({ ...r, source: r.entryId ? names.get(r.entryId) ?? 'Removed source' : provider(r.provider)?.name ?? r.provider }));
    if (q.format === 'csv') {
      const head = 'id,time,source,model,purpose,status,tokens_in,tokens_out,tokens_cached,cost_usd,latency_ms';
      const body = out.map((r) => [r.id, new Date(r.at).toISOString(), r.source, r.model, r.purpose, r.status, r.tokensIn, r.tokensOut, r.tokensCached, r.costUsd, r.latencyMs].map(csvCell).join(','));
      return reply.type('text/csv').header('Content-Disposition', 'attachment; filename="hive-ledger.csv"').send([head, ...body].join('\n') + '\n');
    }
    return { entries: out, next: rows.length === q.limit ? rows.at(-1)!.id : null };
  });

  /** Send one short prompt through a source to see it work. Recorded in the ledger like any request. */
  app.post('/api/keyring/:id/try', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { model, prompt } = z.object({ model: z.string().min(1).max(200), prompt: z.string().trim().min(1).max(2000) }).parse(req.body);
    const e = db.select().from(keyringEntries).where(and(eq(keyringEntries.id, id), eq(keyringEntries.userId, u.id))).get();
    if (!e) throw notFound();
    const blocked = blockReason(hive, e, model);
    if (blocked) { recordRequest(hive, e, model, 'try', { blocked }); throw new HttpError(403, 'blocked', blocked); }
    const r = await chat(hive, targetFor(hive, e, req.session?.id), { model, messages: [{ role: 'user', content: prompt }], maxTokens: 300 });
    recordRequest(hive, e, model, 'try', r);
    await doRefresh(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!, req.session?.id);
    if (!r.ok) throw new HttpError(r.status === 429 ? 429 : 502, r.status === 429 ? 'rate_limited' : 'provider', r.error ?? 'The source failed.');
    return { text: r.text, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, tokensCached: r.tokensCached, costUsd: r.costUsd, latencyMs: r.latencyMs, couldCost: couldCost(provider(e.provider)!, e, model) };
  });

  // ── Admin: team Fuel and the ₹0 guard (names and numbers only, never keys) ──
  app.get('/api/admin/fuel', async (req) => {
    requireRole(req, 'admin');
    const people = db.select({ id: users.id, displayName: users.displayName, username: users.username }).from(users).where(isNull(users.disabledAt)).all();
    return {
      people: people.map((p) => ({
        ...p, spentMonthUsd: monthTotals(hive, p.id).costUsd,
        sources: entriesOf(hive, p.id).map((e) => ({ id: e.id, name: provider(e.provider)?.name ?? e.provider, label: e.label, status: e.status, enabled: e.enabled, meters: meters(hive, e.id).map((m) => ({ label: m.label, pct: m.pct, resetsAt: m.resetsAt, exact: m.exact })) })),
      })),
    };
  });

  app.get('/api/admin/guard', async (req) => {
    requireRole(req, 'admin');
    const rows = db.select({ e: keyringEntries, who: users.displayName }).from(keyringEntries).innerJoin(users, eq(users.id, keyringEntries.userId)).all();
    const costly = rows.filter(({ e }) => { const d = provider(e.provider); return d && (costsMoney(d) || (d.id === 'openrouter' && e.allowPaidModels)); });
    const month = db.select({ s: sql<number>`coalesce(sum(${ledger.costUsd}), 0)` }).from(ledger).where(gte(ledger.at, monthStartUtc())).get()!.s;
    return {
      allowPaid: paidAllowed(hive), fx: fxRate(hive), spentMonthUsd: month,
      sources: costly.map(({ e, who }) => ({ id: e.id, who, name: provider(e.provider)!.name, label: e.label, enabled: e.enabled, monthlyCapUsd: e.monthlyCapUsd, spentMonthUsd: spentThisMonth(hive, e.id) })),
    };
  });
}
