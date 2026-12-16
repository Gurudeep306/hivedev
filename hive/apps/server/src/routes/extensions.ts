import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { extensionApprovals, extensionBlocks, extensionInstalls, users } from '../db/schema.js';
import { atLeast, requireRole, requireUser } from '../auth/session.js';
import { readCatalog, recent, type CatExtension, type CatPlugin, type CatSkill } from '../catalog/sync.js';
import {
  blocked, dropSecrets, installsFor, needed, pluginSpec, plainLine, readSecrets, saveSecrets, skillSpec, specHash, toolSpec, touches, tryAsking, type Kind,
} from '../extensions/ext.js';
import { iconFor, iconFrom } from '../extensions/icon.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

const KIND = z.enum(['tool', 'skill', 'plugin']);
type Entry = { kind: Kind; ref: string; title: string; description: string; version: string; source?: string; icon?: string; openSource: boolean; category?: string; author?: string; new?: boolean; oauth?: boolean; inlineMcp?: boolean; lsp?: boolean; canOpen?: boolean };

export async function extensionRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;

  const entries = (kind: Kind): Entry[] => {
    if (kind === 'tool') {
      const fresh = new Set(recent(hive, 'extensions').map((x) => x.id));
      return (readCatalog<CatExtension[]>(hive, 'extensions') ?? []).map((e) => ({
        kind, ref: e.name, title: e.title, description: e.description, version: e.version, source: e.repo ?? e.website, icon: e.icon,
        openSource: !!e.repo && /github\.com|gitlab\.com|codeberg\.org/.test(e.repo), new: fresh.has(e.name) || undefined, oauth: e.oauth,
      }));
    }
    if (kind === 'skill') {
      const fresh = new Set(recent(hive, 'skills').map((x) => x.id));
      return (readCatalog<CatSkill[]>(hive, 'skills') ?? []).map((s) => ({ kind, ref: s.id, title: s.name, description: s.description, version: 'latest', source: s.url, openSource: true, new: fresh.has(s.id) || undefined }));
    }
    const fresh = new Set(recent(hive, 'plugins').map((x) => x.id));
    return (readCatalog<CatPlugin[]>(hive, 'plugins') ?? []).map((p) => ({
      kind, ref: p.id, title: p.name, description: p.description, version: 'latest', source: p.homepage ?? (p.src ? `https://github.com/${p.src.repo}` : undefined), icon: p.src && /^[\w.-]+\//.test(p.src.repo) ? `https://github.com/${p.src.repo.split('/')[0]}.png?size=96` : undefined,
      openSource: !!p.src, category: p.category, author: p.author, new: fresh.has(p.id) || undefined, inlineMcp: p.inlineMcp, lsp: p.lsp, canOpen: !!p.src,
    }));
  };
  const find = (kind: Kind, ref: string) => entries(kind).find((e) => e.ref === ref);

  /** An install as its owner (or anyone it applies to) sees it. */
  const view = (i: typeof extensionInstalls.$inferSelect, userId: string) => {
    const keys = Object.keys(readSecrets(hive, userId, i.id));
    const aps = db.select().from(extensionApprovals).where(and(eq(extensionApprovals.installId, i.id), eq(extensionApprovals.userId, userId))).all();
    return {
      id: i.id, kind: i.kind, ref: i.ref, title: i.title, version: i.version, everyone: i.userId === null, mine: i.userId === userId, enabled: i.enabled, autoUpdate: i.autoUpdate,
      updateTo: i.updateTo, updatedAt: i.updatedAt, skipped: i.spec.skipped, skills: i.spec.skills.map((s) => ({ name: s.name, description: s.description })),
      needs: needed(i.spec).map((e) => ({ name: e.name, secret: e.secret, required: e.required, description: e.description, set: keys.includes(e.name) })),
      servers: i.spec.servers.map((s) => {
        const ap = aps.find((a) => a.server === s.name);
        return { name: s.name, how: s.stdio ? 'computer' : 'online', command: s.stdio ? `${s.stdio.command} ${s.stdio.args.join(' ')}` : s.remote?.url, status: !ap ? 'unchecked' : ap.approvedAt ? 'approved' : ap.changedAt ? 'changed' : 'checked', tools: ap?.tools ?? [] };
      }),
    };
  };
  const mineOr404 = (req: FastifyRequest, id: string) => {
    const me = requireUser(req);
    const i = db.select().from(extensionInstalls).where(eq(extensionInstalls.id, id)).get();
    if (!i || (i.userId !== null && i.userId !== me.id)) throw notFound();
    return { me, i, manage: i.userId === me.id || (i.userId === null && atLeast(me.role, 'admin')) };
  };

  /** An extension's picture, through Hive (its own icon, else its GitHub owner's avatar). */
  app.get('/api/extensions/icon', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
    requireUser(req);
    const q = z.object({ kind: KIND, ref: z.string().min(1).max(300) }).safeParse(req.query);
    if (!q.success) throw badRequest('bad_query', 'Say which extension.');
    const e = find(q.data.kind, q.data.ref);
    const url = e && iconFrom(e);
    // No picture: an empty answer, so the page shows its own monogram without a console error.
    const got = url ? await iconFor(hive, `${q.data.kind}:${q.data.ref}`, url) : null;
    if (!got) return reply.code(204).header('Cache-Control', 'private, max-age=3600').send();
    return reply.header('Content-Type', got.type).header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox").send(got.body);
  });

  app.get('/api/extensions', async (req) => {
    const me = requireUser(req);
    const q = z.object({ kind: KIND.default('tool'), q: z.string().max(80).optional(), only: z.enum(['all', 'installed', 'new']).default('all'), offset: z.coerce.number().int().min(0).max(100_000).default(0), limit: z.coerce.number().int().min(1).max(100).default(48) }).parse(req.query);
    const mine = installsFor(hive, me.id);
    const all = db.select().from(extensionInstalls).where(eq(extensionInstalls.kind, q.kind)).all();
    const blocks = new Map(db.select().from(extensionBlocks).where(eq(extensionBlocks.kind, q.kind)).all().map((b) => [b.ref, b]));
    const users_ = new Map<string, number>();
    for (const i of all) users_.set(i.ref, (users_.get(i.ref) ?? 0) + 1);
    const term = q.q?.trim().toLowerCase();
    let list = entries(q.kind);
    if (term) list = list.filter((e) => `${e.title} ${e.ref} ${e.description} ${e.category ?? ''}`.toLowerCase().includes(term));
    const inst = new Map(mine.filter((i) => i.kind === q.kind).map((i) => [i.ref, i]));
    if (q.only === 'installed') list = list.filter((e) => inst.has(e.ref));
    if (q.only === 'new') list = list.filter((e) => e.new);
    if (!atLeast(me.role, 'admin')) list = list.filter((e) => !blocks.has(e.ref) || inst.has(e.ref));
    const rank = (e: Entry) => (inst.has(e.ref) ? 0 : 4) + (e.openSource ? 0 : 2) + (e.new ? 0 : 1);
    list.sort((a, b) => rank(a) - rank(b) || (users_.get(b.ref) ?? 0) - (users_.get(a.ref) ?? 0) || a.title.localeCompare(b.title));
    const page = list.slice(q.offset, q.offset + q.limit).map((e) => {
      const i = inst.get(e.ref);
      const spec = e.kind === 'tool' ? toolSpec(readCatalog<CatExtension[]>(hive, 'extensions')!.find((x) => x.name === e.ref)!) : undefined;
      const b = blocks.get(e.ref);
      return {
        ...e, icon: undefined, pic: iconFrom(e) ? `/api/extensions/icon?kind=${e.kind}&ref=${encodeURIComponent(e.ref)}` : null, line: plainLine(e.kind, e.title, e.description), try: tryAsking(e.kind, e.title, e.description),
        touches: touches(e.kind, { servers: spec?.servers, oauth: e.oauth, lsp: e.lsp, inlineMcp: e.inlineMcp }),
        runnable: e.kind !== 'tool' || !!spec?.servers.length, users: users_.get(e.ref) ?? 0,
        blocked: b ? { reason: b.reason } : null, installed: i ? view(i, me.id) : null,
      };
    });
    const count = (k: Kind) => entries(k).filter((e) => atLeast(me.role, 'admin') || !blocks.has(e.ref)).length;
    return { items: page, total: list.length, counts: { tool: count('tool'), skill: count('skill'), plugin: count('plugin') }, installed: mine.length, admin: atLeast(me.role, 'admin') };
  });

  app.get('/api/extensions/installed', async (req) => {
    const me = requireUser(req);
    return { installs: installsFor(hive, me.id).map((i) => view(i, me.id)) };
  });

  app.post('/api/extensions/install', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const me = requireUser(req);
    const b = z.object({ kind: KIND, ref: z.string().max(300), everyone: z.boolean().default(false), secrets: z.record(z.string().max(80), z.string().max(4000)).optional() }).parse(req.body);
    if (b.everyone && !atLeast(me.role, 'admin')) throw forbidden('Only admins install for everyone.');
    if (me.role === 'viewer') throw forbidden('Viewers can’t install extensions.');
    if (blocked(hive, b.kind, b.ref)) throw forbidden('An admin blocked this extension.');
    const e = find(b.kind, b.ref);
    if (!e) throw notFound('That extension isn’t in the catalog any more.');
    const dup = db.select({ id: extensionInstalls.id }).from(extensionInstalls).where(and(eq(extensionInstalls.kind, b.kind), eq(extensionInstalls.ref, b.ref), b.everyone ? isNull(extensionInstalls.userId) : eq(extensionInstalls.userId, me.id))).get()
      ?? (b.everyone ? undefined : db.select({ id: extensionInstalls.id }).from(extensionInstalls).where(and(eq(extensionInstalls.kind, b.kind), eq(extensionInstalls.ref, b.ref), isNull(extensionInstalls.userId))).get());
    if (dup) throw badRequest('installed', 'It’s installed already.');
    const spec = b.kind === 'tool' ? toolSpec(readCatalog<CatExtension[]>(hive, 'extensions')!.find((x) => x.name === b.ref)!)
      : b.kind === 'skill' ? await skillSpec(hive, readCatalog<CatSkill[]>(hive, 'skills')!.find((x) => x.id === b.ref)!)
      : await pluginSpec(hive, readCatalog<CatPlugin[]>(hive, 'plugins')!.find((x) => x.id === b.ref)!);
    if (!spec.servers.length && !spec.skills.length) throw new HttpError(422, 'nothing_to_run', spec.skipped[0] ?? 'Nothing in it that Hive can run.');
    const id = newId('ext_');
    db.insert(extensionInstalls).values({ id, userId: b.everyone ? null : me.id, kind: b.kind, ref: b.ref, title: e.title.slice(0, 120), version: b.kind === 'tool' ? e.version : specHash(spec), spec, createdBy: me.id }).run();
    if (b.secrets) saveSecrets(hive, me.id, id, b.secrets);
    audit(req, 'extension.installed', id, { kind: b.kind, ref: b.ref, everyone: b.everyone });
    if (b.everyone) hive.bus.publish('extensions', { id }, 'admins');
    return { install: view(db.select().from(extensionInstalls).where(eq(extensionInstalls.id, id)).get()!, me.id) };
  });

  app.patch('/api/extensions/:id', async (req) => {
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const { me, i, manage } = mineOr404(req, id);
    const b = z.object({ enabled: z.boolean().optional(), autoUpdate: z.boolean().optional(), secrets: z.record(z.string().max(80), z.string().max(4000)).optional() }).parse(req.body);
    if ((b.enabled !== undefined || b.autoUpdate !== undefined) && !manage) throw forbidden('An admin installed this for everyone; ask them to change it.');
    if (b.enabled !== undefined || b.autoUpdate !== undefined) db.update(extensionInstalls).set({ enabled: b.enabled ?? i.enabled, autoUpdate: b.autoUpdate ?? i.autoUpdate, updatedAt: Date.now() }).where(eq(extensionInstalls.id, id)).run();
    if (b.secrets) {
      const allowed = new Set(needed(i.spec).map((x) => x.name));
      if (Object.keys(b.secrets).some((k) => !allowed.has(k))) throw badRequest('unknown_key', 'That key isn’t one this extension asks for.');
      saveSecrets(hive, me.id, id, b.secrets);
    }
    audit(req, 'extension.changed', id, { enabled: b.enabled, autoUpdate: b.autoUpdate, keys: b.secrets ? Object.keys(b.secrets) : undefined });
    return { install: view(db.select().from(extensionInstalls).where(eq(extensionInstalls.id, id)).get()!, me.id) };
  });

  app.delete('/api/extensions/:id', async (req) => {
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const { i, manage } = mineOr404(req, id);
    if (!manage) throw forbidden('An admin installed this for everyone; ask them to remove it.');
    db.delete(extensionInstalls).where(eq(extensionInstalls.id, id)).run();
    dropSecrets(hive, id);
    audit(req, 'extension.removed', id, { kind: i.kind, ref: i.ref });
    return { ok: true };
  });

  /** Moves to the newest version: tools from the catalog, skills and plugins read again. Tools must be checked again. */
  app.post('/api/extensions/:id/update', async (req) => {
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const { me, i, manage } = mineOr404(req, id);
    if (!manage) throw forbidden();
    const spec = i.kind === 'tool' ? toolSpec((readCatalog<CatExtension[]>(hive, 'extensions') ?? []).find((x) => x.name === i.ref) ?? (() => { throw notFound('It left the catalog.'); })())
      : i.kind === 'skill' ? await skillSpec(hive, (readCatalog<CatSkill[]>(hive, 'skills') ?? []).find((x) => x.id === i.ref) ?? (() => { throw notFound('It left the catalog.'); })())
      : await pluginSpec(hive, (readCatalog<CatPlugin[]>(hive, 'plugins') ?? []).find((x) => x.id === i.ref) ?? (() => { throw notFound('It left the catalog.'); })());
    const version = i.kind === 'tool' ? find('tool', i.ref)!.version : specHash(spec);
    db.update(extensionInstalls).set({ spec, version, updateTo: null, updatedAt: Date.now() }).where(eq(extensionInstalls.id, id)).run();
    db.delete(extensionApprovals).where(eq(extensionApprovals.installId, id)).run();
    audit(req, 'extension.updated', id, { from: i.version, to: version });
    return { install: view(db.select().from(extensionInstalls).where(eq(extensionInstalls.id, id)).get()!, me.id) };
  });

  /** Asks your Bridge to start each server once and list its tools. Nothing runs on this server. */
  app.post('/api/extensions/:id/check', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const { me, i } = mineOr404(req, id);
    if (!i.spec.servers.length) throw badRequest('no_tools', 'This one has no tools to check.');
    const bridgeId = hive.bridges.onlineFor(me.id)[0];
    if (!bridgeId) throw new HttpError(409, 'bridge_offline', 'Open the Hive Bridge on your computer first: tools are checked and run there.');
    const keys = readSecrets(hive, me.id, id);
    const fill = (l: { name: string }[]) => l.filter((e) => keys[e.name]).map((e) => ({ name: e.name, value: keys[e.name]! }));
    const servers = i.spec.servers.map((s) => ({ server: s.name, stdio: s.stdio ? { command: s.stdio.command, args: s.stdio.args, env: fill(s.stdio.env) } : undefined, remote: s.remote ? { type: s.remote.type, url: s.remote.url, headers: fill(s.remote.headers) } : undefined }));
    const r = await hive.bridges.send<{ results: { server: string; ok: boolean; hash?: string; tools?: { name: string; description?: string }[]; error?: string }[] }>(me.id, bridgeId, 'mcp.probe', { servers }, 180_000);
    for (const x of r.results ?? []) {
      if (!x.ok || !x.hash) continue;
      const tools = (x.tools ?? []).slice(0, 200).map((t) => ({ name: String(t.name).slice(0, 120), description: String(t.description ?? '').slice(0, 500) }));
      db.insert(extensionApprovals).values({ installId: id, userId: me.id, server: x.server, hash: x.hash, tools, approvedAt: null })
        .onConflictDoUpdate({ target: [extensionApprovals.installId, extensionApprovals.userId, extensionApprovals.server], set: { hash: x.hash, tools, approvedAt: null } }).run();
    }
    audit(req, 'extension.checked', id, { ok: (r.results ?? []).filter((x) => x.ok).length });
    return { results: (r.results ?? []).map((x) => ({ server: x.server, ok: x.ok, error: x.error?.slice(0, 300), tools: (x.tools ?? []).length })), install: view(i, me.id) };
  });

  app.post('/api/extensions/:id/approve', async (req) => {
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const { me } = mineOr404(req, id);
    const { server } = z.object({ server: z.string().max(60) }).parse(req.body);
    const done = db.update(extensionApprovals).set({ approvedAt: Date.now(), changedAt: null, seenHash: null })
      .where(and(eq(extensionApprovals.installId, id), eq(extensionApprovals.userId, me.id), eq(extensionApprovals.server, server))).run();
    if (!done.changes) throw badRequest('not_checked', 'Check its tools first.');
    audit(req, 'extension.approved', id, { server });
    return { install: view(db.select().from(extensionInstalls).where(eq(extensionInstalls.id, id)).get()!, me.id) };
  });

  // ---- Admin ----
  app.get('/api/admin/extensions', async (req) => {
    requireRole(req, 'admin');
    const blocks = db.select({ b: extensionBlocks, by: users.displayName }).from(extensionBlocks).leftJoin(users, eq(users.id, extensionBlocks.blockedBy)).all();
    const everyone = db.select().from(extensionInstalls).where(isNull(extensionInstalls.userId)).all();
    const popular = db.select({ kind: extensionInstalls.kind, ref: extensionInstalls.ref, title: extensionInstalls.title, n: sql<number>`count(*)` }).from(extensionInstalls).groupBy(extensionInstalls.kind, extensionInstalls.ref).orderBy(sql`count(*) desc`).limit(10).all();
    return { blocks: blocks.map(({ b, by }) => ({ ...b, by })), everyone: everyone.map((i) => ({ id: i.id, kind: i.kind, ref: i.ref, title: i.title, version: i.version, enabled: i.enabled })), popular };
  });
  app.put('/api/admin/extensions/block', async (req) => {
    const me = requireRole(req, 'admin');
    const b = z.object({ kind: KIND, ref: z.string().max(300), reason: z.string().trim().max(200).optional() }).parse(req.body);
    db.insert(extensionBlocks).values({ kind: b.kind, ref: b.ref, reason: b.reason ?? null, blockedBy: me.id }).onConflictDoUpdate({ target: [extensionBlocks.kind, extensionBlocks.ref], set: { reason: b.reason ?? null } }).run();
    audit(req, 'extension.blocked', b.ref, { kind: b.kind, reason: b.reason });
    return { ok: true };
  });
  app.delete('/api/admin/extensions/block', async (req) => {
    requireRole(req, 'admin');
    const b = z.object({ kind: KIND, ref: z.string().max(300) }).parse(req.query);
    db.delete(extensionBlocks).where(and(eq(extensionBlocks.kind, b.kind), eq(extensionBlocks.ref, b.ref))).run();
    audit(req, 'extension.unblocked', b.ref, { kind: b.kind });
    return { ok: true };
  });
}
