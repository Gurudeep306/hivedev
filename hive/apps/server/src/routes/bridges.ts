import type { FastifyInstance, FastifyRequest } from 'fastify';
import { agentLabel } from '../pipeline/names.js';
import { createHash, randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { bridgeAgents, bridgeFolders, bridges, challenges, users } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, HttpError, notFound, unauthorized } from '../lib/errors.js';
import { newId, sha256, token } from '../lib/ids.js';
import { PROTOCOL } from '../bridge/protocol.js';
import { examBoard, pickMaster } from '../bridge/master.js';
import { PROVIDER_FOR } from '../bridge/membership.js';
import { linkBoxBridge } from '../box/box.js';

const REGISTRY = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const RegistryFile = z.object({ agents: z.array(z.object({
  id: z.string().max(80), name: z.string().max(120), version: z.string().max(60), description: z.string().max(1000).optional(), repository: z.string().url().max(300).optional().catch(undefined),
  distribution: z.object({ npx: z.unknown().optional(), binary: z.unknown().optional(), uvx: z.unknown().optional() }).passthrough(),
}).passthrough()).max(500) }).passthrough();
type CatalogAgent = { id: string; name: string; version: string; description: string | null; repository: string | null; install: string; membership: string | null };

const CODE_MS = 10 * 60_000;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const normal = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeId = (code: string) => `bp_${sha256(normal(code))}`;

/** Bridges: pair a machine, see it, rename or remove it. Machine calls live under /api/bridge/ and use the Bridge token. */
export async function bridgeRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;

  const own = (req: FastifyRequest, id: string) => {
    const u = requireUser(req);
    const b = db.select().from(bridges).where(and(eq(bridges.id, id), eq(bridges.userId, u.id), isNull(bridges.revokedAt))).get();
    if (!b) throw notFound();
    return { u, b };
  };
  const view = (b: typeof bridges.$inferSelect) => ({
    id: b.id, name: b.name, os: b.os, version: b.version, online: hive.bridges.isOnline(b.id), lastSeenAt: b.lastSeenAt, createdAt: b.createdAt,
    agents: db.select().from(bridgeAgents).where(eq(bridgeAgents.bridgeId, b.id)).all().map((a) => ({ id: a.agentId, name: agentLabel(a.agentId, a.name), version: a.version, installed: a.installed, signedIn: a.signedIn, detail: a.detail, checkedAt: a.checkedAt })),
    folders: db.select({ id: bridgeFolders.folderId, label: bridgeFolders.label }).from(bridgeFolders).where(eq(bridgeFolders.bridgeId, b.id)).all(),
  });
  const bearer = (req: FastifyRequest) => {
    const h = String(req.headers.authorization ?? '');
    const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    const b = t && db.select().from(bridges).where(and(eq(bridges.tokenHash, sha256(t)), isNull(bridges.revokedAt))).get();
    if (!b) throw unauthorized('This Bridge is not paired.');
    return b;
  };

  // ── Pairing: the browser asks for a code; the Bridge trades it for its token ──
  app.post('/api/bridges/pair-code', async (req) => {
    const u = requireRole(req, 'member');
    requireStepUp(req); // a Bridge can run agents in your name
    const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const expiresAt = Date.now() + CODE_MS;
    db.delete(challenges).where(and(eq(challenges.kind, 'bridge'), eq(challenges.userId, u.id), eq(challenges.challenge, ''))).run(); // one live code per person (a cloud box keeps its own)
    db.insert(challenges).values({ id: codeId(code), kind: 'bridge', userId: u.id, challenge: '', expiresAt }).run();
    audit(req, 'bridge.code', u.id);
    return { code, expiresAt, command: `node hive-bridge.mjs pair ${config.origin} ${code}`, download: `${config.origin}/bridge/hive-bridge.mjs` };
  });

  app.post('/api/bridge/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = z.object({ code: z.string().min(8).max(20), name: z.string().trim().min(1).max(60), os: z.string().max(40), version: z.string().max(40), protocol: z.number().int() }).parse(req.body);
    if (body.protocol !== PROTOCOL) throw badRequest('protocol', `This Bridge speaks protocol ${body.protocol}; this Hive speaks ${PROTOCOL}. Download the Bridge again from your Hive.`);
    const id = codeId(body.code);
    const row = db.select().from(challenges).where(eq(challenges.id, id)).get();
    if (row) db.delete(challenges).where(eq(challenges.id, id)).run(); // single use
    const owner = row?.userId ? db.select({ disabled: users.disabledAt }).from(users).where(eq(users.id, row.userId)).get() : undefined;
    if (!row || row.kind !== 'bridge' || row.expiresAt < Date.now() || !row.userId || !owner || owner.disabled) {
      audit(req, 'bridge.pair_failed', null, {}, null);
      throw badRequest('code', 'That code is wrong or expired. Make a new one on the Bridge page.');
    }
    const t = token(32), bridgeId = newId('br_');
    db.insert(bridges).values({ id: bridgeId, userId: row.userId, name: body.name, os: body.os, version: body.version, tokenHash: sha256(t) }).run();
    audit(req, 'bridge.paired', bridgeId, { name: body.name, os: body.os }, row.userId);
    if (row.challenge === 'box') linkBoxBridge(hive, row.userId, bridgeId);
    hive.bus.publish('bridge.paired', { bridgeId }, { userId: row.userId });
    return { bridgeId, token: t, serverKey: hive.bridges.publicKey, hive: { name: config.name, origin: config.origin }, ws: `${config.origin.replace(/^http/, 'ws')}/api/bridge/ws` };
  });

  /** The Bridge removes itself (`hive-bridge unpair`). */
  app.post('/api/bridge/unpair', async (req) => {
    const b = bearer(req);
    db.update(bridges).set({ revokedAt: Date.now() }).where(eq(bridges.id, b.id)).run();
    hive.bridges.disconnect(b.id, 'Unpaired.');
    audit(req, 'bridge.removed', b.id, { by: 'bridge' }, b.userId);
    hive.bus.publish('bridge.removed', { bridgeId: b.id }, { userId: b.userId });
    return { ok: true };
  });

  /** The Bridge itself, one file, from your own Hive (no npm account or publishing needed). */
  const bridgeFile = config.bridgeFile ?? join(process.cwd(), '../bridge/dist/hive-bridge.mjs');
  let built: { body: Buffer; sha256: string } | null = null;
  app.get('/bridge/hive-bridge.mjs', async (_req, reply) => {
    if (!built && existsSync(bridgeFile)) { const body = readFileSync(bridgeFile); built = { body, sha256: createHash('sha256').update(body).digest('hex') }; }
    if (!built) return reply.status(404).send({ error: 'not_found', message: 'The Bridge isn’t built on this server yet.' });
    return reply.type('text/javascript').header('X-Hive-Sha256', built.sha256).header('Content-Disposition', 'attachment; filename="hive-bridge.mjs"').header('Cache-Control', 'no-cache').send(built.body);
  });

  app.get('/api/bridge/ws', { websocket: true }, (socket) => hive.bridges.attach(socket));

  // ── Your Bridges ──
  app.get('/api/bridges', async (req) => {
    const u = requireUser(req);
    const rows = db.select().from(bridges).where(and(eq(bridges.userId, u.id), isNull(bridges.revokedAt))).orderBy(desc(bridges.createdAt)).all();
    return { bridges: rows.map(view), serverKey: hive.bridges.publicKey, download: `${config.origin}/bridge/hive-bridge.mjs` };
  });

  app.patch('/api/bridges/:id', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { b } = own(req, id);
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
    db.update(bridges).set({ name }).where(eq(bridges.id, b.id)).run();
    audit(req, 'bridge.renamed', b.id, { name });
    return { bridge: view({ ...b, name }) };
  });

  app.delete('/api/bridges/:id', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, b } = own(req, id);
    requireStepUp(req);
    db.update(bridges).set({ revokedAt: Date.now() }).where(eq(bridges.id, b.id)).run();
    hive.bridges.disconnect(b.id, 'Removed from Hive.');
    audit(req, 'bridge.removed', b.id, { name: b.name });
    hive.bus.publish('bridge.removed', { bridgeId: b.id }, { userId: u.id });
    return { ok: true };
  });

  app.post('/api/bridges/:id/ping', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, b } = own(req, id);
    const t0 = Date.now();
    await hive.bridges.send(u.id, b.id, 'ping', {}, 10_000);
    return { ok: true, ms: Date.now() - t0 };
  });

  // ── Agents on your Bridge: check them, try one ──
  app.post('/api/bridges/:id/check', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, b } = own(req, id);
    await hive.bridges.send(u.id, b.id, 'agents.check', {}, 5 * 60_000); // starts each agent once
    return { bridge: view(b) };
  });

  /** One prompt to one agent, streamed to you as `bridge.event`s. It runs in a throwaway worktree of the folder. */
  app.post('/api/bridges/:id/try', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { b } = own(req, id);
    const u = requireRole(req, 'member');
    const body = z.object({ agentId: z.string().min(1).max(80), folderId: z.string().min(1).max(80), prompt: z.string().trim().min(1).max(4000) }).parse(req.body);
    if (!db.select().from(bridgeFolders).where(and(eq(bridgeFolders.bridgeId, b.id), eq(bridgeFolders.folderId, body.folderId))).get()) throw badRequest('folder', 'That folder isn’t shared on this Bridge.');
    const s = await hive.sessions.start(u.id, b.id, { ...body, purpose: 'try' });
    audit(req, 'bridge.try', b.id, { agentId: body.agentId, folderId: body.folderId });
    return { sessionId: s.sessionId };
  });

  app.post('/api/sessions/:sid/cancel', async (req) => {
    const { sid } = z.object({ sid: z.string() }).parse(req.params);
    await hive.sessions.cancel(requireUser(req).id, sid);
    return { ok: true };
  });

  /** Answers an agent's question. `optionId: null` means "no": a cancel is never an approval. */
  app.post('/api/sessions/:sid/answer', async (req) => {
    const u = requireUser(req);
    const { sid } = z.object({ sid: z.string() }).parse(req.params);
    const body = z.object({ requestId: z.string().min(1).max(200), optionId: z.string().min(1).max(200).nullable() }).parse(req.body);
    await hive.sessions.answer(u.id, sid, body.requestId, body.optionId);
    audit(req, 'bridge.answer', sid, { answer: body.optionId ?? 'cancelled' });
    return { ok: true };
  });

  // ── The ACP registry: every agent a Bridge can run. Read at most once a day; the last good copy is kept. ──
  let reg: { at: number; agents: CatalogAgent[] } | null = null;
  const loadRegistry = async () => {
    if (reg && Date.now() - reg.at < 864e5) return { agents: reg.agents, at: reg.at, stale: false };
    try {
      const r = await hive.fetch(REGISTRY, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = RegistryFile.parse(await r.json());
      reg = { at: Date.now(), agents: body.agents.map((a) => ({ id: a.id, name: a.name, version: a.version, description: a.description ?? null, repository: a.repository ?? null, install: a.distribution.npx ? 'npx' : a.distribution.binary ? 'binary' : a.distribution.uvx ? 'uvx' : 'other', membership: PROVIDER_FOR[a.id] ?? null })) };
      return { agents: reg.agents, at: reg.at, stale: false };
    } catch (e) {
      if (reg) return { agents: reg.agents, at: reg.at, stale: true };
      throw new HttpError(502, 'registry', `Couldn’t read the ACP registry (${(e as Error).message}).`);
    }
  };
  app.get('/api/agents/catalog', async (req) => { requireUser(req); return loadRegistry(); });

  // ── Master exam and order ──
  /** Runs the Master exam for one agent on this Bridge. Results arrive as `exam.progress` events and land on the scoreboard. */
  app.post('/api/bridges/:id/exam', { config: { rateLimit: { max: 4, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { b } = own(req, id);
    const u = requireRole(req, 'member');
    const { agentId } = z.object({ agentId: z.string().min(1).max(80) }).parse(req.body);
    await hive.bridges.send(u.id, b.id, 'exam.run', { agentId }, 30_000);
    audit(req, 'bridge.exam', b.id, { agentId });
    return { ok: true };
  });

  app.get('/api/exams', async (req) => {
    const u = requireUser(req);
    return { exams: examBoard(hive, u.id).map((e) => ({ agentId: e.agentId, version: e.version, score: e.score, passed: e.passed, tasks: e.tasks, at: e.at, bridgeId: e.bridgeId })) };
  });

  /** Who would lead your work right now, and why each candidate was or wasn't picked. */
  app.get('/api/master', async (req) => pickMaster(hive, requireUser(req).id));

  /** Admins see who has a Bridge and whether it's online: names and versions only, never folders or agents' details. */
  app.get('/api/admin/bridges', async (req) => {
    requireRole(req, 'admin');
    const rows = db.select({ b: bridges, owner: users.displayName }).from(bridges).innerJoin(users, eq(users.id, bridges.userId)).where(isNull(bridges.revokedAt)).all();
    return { bridges: rows.map((r) => ({ id: r.b.id, owner: r.owner, name: r.b.name, os: r.b.os, version: r.b.version, online: hive.bridges.isOnline(r.b.id), lastSeenAt: r.b.lastSeenAt })) };
  });
}
