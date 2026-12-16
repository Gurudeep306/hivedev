import type { FastifyInstance } from 'fastify';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { bridgePlans, bridges } from '../db/schema.js';
import { requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';

const CLI = z.enum(['claude', 'codex', 'antigravity']);
const ACCOUNT = /^[a-z]+-[0-9a-f]{8}$/;

/**
 * Your plan accounts: real Claude Code, Codex and Antigravity programs on your own Bridge,
 * each signed in by you with your own account. Hive passes on the sign-in page and your pasted code; it never holds a login.
 */
export async function planRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;

  const mine = (userId: string) => db.select().from(bridges).where(and(eq(bridges.userId, userId), isNull(bridges.revokedAt))).all();
  const ownBridge = (userId: string, id: string) => {
    const b = mine(userId).find((x) => x.id === id);
    if (!b) throw notFound();
    return b;
  };

  app.get('/api/plans', async (req) => {
    const u = requireUser(req);
    const bs = mine(u.id);
    const rows = bs.length ? db.select().from(bridgePlans).where(inArray(bridgePlans.bridgeId, bs.map((b) => b.id))).all() : [];
    const name = new Map(bs.map((b) => [b.id, b.name]));
    return {
      bridges: bs.map((b) => ({ id: b.id, name: b.name, online: hive.bridges.isOnline(b.id) })),
      plans: rows.sort((a, b) => a.cli.localeCompare(b.cli) || a.label.localeCompare(b.label)).map((r) => ({ bridgeId: r.bridgeId, bridgeName: name.get(r.bridgeId) ?? 'Bridge', online: hive.bridges.isOnline(r.bridgeId), id: r.accountId, cli: r.cli, label: r.label, installed: r.installed, signedIn: r.signedIn, version: r.version, detail: r.detail, limits: r.limits.filter((l) => l.resetsAt == null || l.resetsAt > Date.now()), limitsAt: r.limitsAt, checkedAt: r.checkedAt })),
    };
  });

  app.post('/api/plans', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const body = z.object({ bridgeId: z.string(), cli: CLI, label: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!body.success) throw badRequest('bad_plan', 'Pick a computer, a plan and a name.');
    ownBridge(u.id, body.data.bridgeId);
    const r = await hive.bridges.send<{ plan: unknown }>(u.id, body.data.bridgeId, 'plan.add', { cli: body.data.cli, label: body.data.label }, 40_000);
    audit(req, 'plan.added', body.data.bridgeId, { cli: body.data.cli });
    return r;
  });

  app.post('/api/plans/check', async (req) => {
    const u = requireUser(req);
    const online = mine(u.id).filter((b) => hive.bridges.isOnline(b.id));
    await Promise.all(online.map((b) => hive.bridges.send(u.id, b.id, 'plan.list', {}, 60_000).catch(() => null)));
    return { checked: online.length };
  });

  app.delete<{ Params: { bridgeId: string; id: string } }>('/api/plans/:bridgeId/:id', async (req) => {
    const u = requireUser(req);
    if (!ACCOUNT.test(req.params.id)) throw notFound();
    ownBridge(u.id, req.params.bridgeId);
    await hive.bridges.send(u.id, req.params.bridgeId, 'plan.remove', { accountId: req.params.id }, 40_000);
    audit(req, 'plan.removed', req.params.bridgeId);
    return {};
  });

  /** Starts the program's own sign-in on your Bridge. Its page link and code arrive as live `bridge.event` login events. */
  app.post<{ Params: { bridgeId: string; id: string } }>('/api/plans/:bridgeId/:id/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    if (!ACCOUNT.test(req.params.id)) throw notFound();
    ownBridge(u.id, req.params.bridgeId);
    return hive.bridges.send<{ loginId: string }>(u.id, req.params.bridgeId, 'plan.login', { accountId: req.params.id }, 20_000);
  });

  /** The code the sign-in page gave you, typed back into the program. Passed straight through; never stored. */
  app.post<{ Params: { bridgeId: string } }>('/api/plans/:bridgeId/paste', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const body = z.object({ loginId: z.string().max(80), code: z.string().trim().min(1).max(2000) }).safeParse(req.body);
    if (!body.success || /[\r\n]/.test(body.data.code)) throw badRequest('bad_code', 'Paste the code from the sign-in page.');
    ownBridge(u.id, req.params.bridgeId);
    return hive.bridges.send(u.id, req.params.bridgeId, 'plan.paste', body.data, 20_000);
  });
}
