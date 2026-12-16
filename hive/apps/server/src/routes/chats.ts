import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { and, desc, eq, gte, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { makePreview, readPreview, withShim } from '../lib/previews.js';
import { audit } from '../lib/audit.js';
import { dailyBlock } from '../lib/policy.js';
import { requireUser } from '../auth/session.js';
import { chatFiles, chatMessages, chats, ledger } from '../db/schema.js';
import { meters } from '../providers/fuel.js';
import { newId } from '../lib/ids.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
const BLOCK = () => /^```(slides|doc|chart|image|html|canvas)[^\n]*\n([\s\S]*?)^```\s*$/gm;
import { canSee, keyModels, makerOf, MODEL_SEP, memoryOf, PLAN_NAMES, prefsOf, saveMemory, savePrefs, saveStudy, sourceId, sourcesFor, strengthsOf, studyOf, TOOLS } from '../chat/chat.js';
import { catalogModels } from '../catalog/sync.js';
import { provider } from '../providers/catalog.js';
import { blockReason, couldCost } from '../providers/guard.js';

/** Chat: your conversations, the AIs you can pick, and sending a message (the answer streams back as NDJSON). */
export async function chatRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const own = (userId: string, id: string) => { const c = hive.chat.get(userId, id); if (!c) throw notFound('This chat doesn’t exist.'); return c; };

  const pub = (c: typeof chats.$inferSelect) => ({ ...c, shareToken: undefined, shared: !!c.shareToken, shareUrl: c.shareToken ? `/s/${c.shareToken}` : null });

  app.get<{ Querystring: { q?: string } }>('/api/chats', async (req) => {
    const u = requireUser(req);
    const q = (req.query.q ?? '').trim().slice(0, 100);
    if (q.length < 2) return { chats: hive.chat.list(u.id).map(pub) };
    // Titles and every message: newest first, with a short snippet around the match.
    const pat = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const rows = hive.db.select({ c: chats, text: chatMessages.text }).from(chats).leftJoin(chatMessages, eq(chatMessages.chatId, chats.id))
      .where(and(eq(chats.userId, u.id), or(sql`${chats.title} like ${pat} escape '\\'`, sql`${chatMessages.text} like ${pat} escape '\\'`)))
      .orderBy(desc(chats.updatedAt)).limit(400).all();
    const seen = new Map<string, ReturnType<typeof pub> & { snippet: string | null }>();
    for (const r of rows) {
      if (seen.has(r.c.id)) continue;
      const i = r.text ? r.text.toLowerCase().indexOf(q.toLowerCase()) : -1;
      seen.set(r.c.id, { ...pub(r.c), snippet: i >= 0 ? `${i > 40 ? '…' : ''}${r.text!.slice(Math.max(0, i - 40), i + q.length + 60).replace(/\s+/g, ' ')}…` : null });
    }
    return { chats: [...seen.values()].slice(0, 50) };
  });

  app.post('/api/chats', async (req) => {
    const u = requireUser(req);
    const b = z.object({ title: z.string().trim().max(120).optional() }).parse(req.body ?? {});
    return { chat: pub(hive.chat.create(u.id, b.title || undefined)) };
  });

  app.get<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    return { chat: pub(c), messages: hive.chat.messages(c.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    const b = z.object({ title: z.string().trim().min(1).max(120).optional(), pinned: z.boolean().optional(), folder: z.string().trim().max(60).nullable().optional() }).parse(req.body);
    if (b.folder === '') b.folder = null;
    return { chat: pub(hive.db.update(chats).set(b).where(eq(chats.id, c.id)).returning().get()) };
  });

  // Share links: read-only, anyone with the link, until you stop sharing.
  app.post<{ Params: { id: string } }>('/api/chats/:id/share', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    const token = c.shareToken ?? randomBytes(15).toString('base64url');
    return { chat: pub(hive.db.update(chats).set({ shareToken: token }).where(eq(chats.id, c.id)).returning().get()) };
  });
  app.delete<{ Params: { id: string } }>('/api/chats/:id/share', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    return { chat: pub(hive.db.update(chats).set({ shareToken: null }).where(eq(chats.id, c.id)).returning().get()) };
  });
  app.get<{ Params: { token: string } }>('/api/shared/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const c = /^[\w-]{10,40}$/.test(req.params.token) ? hive.db.select().from(chats).where(eq(chats.shareToken, req.params.token)).get() : undefined;
    if (!c) throw notFound('This link was turned off, or it never existed.');
    const msgs = hive.chat.messages(c.id).map((m) => ({ id: m.id, role: m.role, at: m.at, text: m.role === 'user' ? m.text.replace(/\n\n<file name="[^"]*">[\s\S]*?<\/file>/g, '') : m.text, meta: m.role === 'assistant' ? { source: m.meta?.source, sources: m.meta?.sources } : { files: m.meta?.files, tool: m.meta?.tool } }));
    return { chat: { title: c.title, updatedAt: c.updatedAt }, messages: msgs };
  });

  // Library: everything Scout made, across your chats, newest first.
  app.get('/api/library', async (req) => {
    const u = requireUser(req);
    const rows = hive.db.select({ m: chatMessages, title: chats.title }).from(chatMessages).innerJoin(chats, eq(chats.id, chatMessages.chatId))
      .where(and(eq(chats.userId, u.id), eq(chatMessages.role, 'assistant'), like(chatMessages.text, '%```%'))).orderBy(desc(chatMessages.at)).limit(500).all();
    const items: { key: string; chatId: string; chatTitle: string; messageId: string; index: number; kind: string; body: string; at: number }[] = [];
    for (const r of rows) {
      let i = 0;
      for (const m of r.m.text.matchAll(BLOCK())) {
        items.push({ key: `${r.m.id}:${i}`, chatId: r.m.chatId, chatTitle: r.title, messageId: r.m.id, index: i, kind: m[1]!, body: m[2]!.slice(0, m[1] === 'html' ? 200_000 : 20_000), at: r.m.at });
        i++;
      }
    }
    return { items };
  });

  // Memory: see, add, delete, or switch off what Scout remembers about you.
  // How you like answers: default AI, answer length, language, your own instructions, web search and the send key.
  app.get('/api/chat/prefs', async (req) => prefsOf(hive, requireUser(req).id));
  app.put('/api/chat/prefs', async (req) => {
    const u = requireUser(req);
    const b = z.object({
      source: z.string().min(1).max(200).optional(), instructions: z.string().max(3000).optional(),
      length: z.enum(['short', 'normal', 'detailed']).optional(), language: z.string().max(40).regex(/^[\p{L} ()-]*$/u, 'Type a language name, like Hindi or Tamil.').optional(),
      web: z.boolean().optional(), send: z.enum(['enter', 'ctrl']).optional(), auto: z.enum(['best', 'picks']).optional(),
    }).strict().parse(req.body);
    const p = { ...prefsOf(hive, u.id), ...b };
    savePrefs(hive, u.id, p);
    audit(req, 'user.chat_prefs', u.id, { fields: Object.keys(b) });
    return p;
  });
  app.get('/api/memory', async (req) => memoryOf(hive, requireUser(req).id));
  app.patch('/api/memory', async (req) => {
    const u = requireUser(req);
    const b = z.object({ on: z.boolean() }).parse(req.body);
    const m = { ...memoryOf(hive, u.id), on: b.on };
    saveMemory(hive, u.id, m);
    return m;
  });
  app.post('/api/memory', async (req) => {
    const u = requireUser(req);
    const b = z.object({ text: z.string().trim().min(2).max(300) }).parse(req.body);
    const m = memoryOf(hive, u.id);
    m.items.push({ id: newId('mem_'), text: b.text, at: Date.now() });
    saveMemory(hive, u.id, m);
    return m;
  });
  app.delete<{ Params: { id: string } }>('/api/memory/:id', async (req) => {
    const u = requireUser(req);
    const m = memoryOf(hive, u.id);
    if (req.params.id !== 'all' && !m.items.some((i) => i.id === req.params.id)) throw notFound('That memory is already gone.');
    const next = { ...m, items: req.params.id === 'all' ? [] : m.items.filter((i) => i.id !== req.params.id) };
    saveMemory(hive, u.id, next);
    return next;
  });

  // Study: how far you got with each topic. Topics whose chat was deleted drop off.
  const topics = (userId: string) => {
    const list = studyOf(hive, userId);
    const live = new Map(hive.chat.list(userId).map((c) => [c.id, c.title]));
    const kept = list.filter((t) => live.has(t.chatId));
    if (kept.length !== list.length) saveStudy(hive, userId, kept);
    return { topics: kept.map((t) => ({ ...t, chatTitle: live.get(t.chatId)! })).sort((a, b) => b.at - a.at) };
  };
  app.get('/api/study', async (req) => topics(requireUser(req).id));
  app.patch<{ Params: { id: string } }>('/api/study/:id', async (req) => {
    const u = requireUser(req);
    const b = z.object({ done: z.boolean() }).parse(req.body);
    const list = studyOf(hive, u.id);
    const t = list.find((x) => x.id === req.params.id);
    if (!t) throw notFound('That topic is already gone.');
    t.done = b.done || undefined;
    if (b.done) t.step = t.of;
    saveStudy(hive, u.id, list);
    return topics(u.id);
  });
  app.delete<{ Params: { id: string } }>('/api/study/:id', async (req) => {
    const u = requireUser(req);
    const list = studyOf(hive, u.id);
    if (!list.some((x) => x.id === req.params.id)) throw notFound('That topic is already gone.');
    saveStudy(hive, u.id, list.filter((x) => x.id !== req.params.id));
    return topics(u.id);
  });

  app.delete<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    hive.db.delete(chats).where(eq(chats.id, c.id)).run();
    return { ok: true };
  });

  app.post('/api/previews', async (req) => {
    const u = requireUser(req);
    const b = z.object({ html: z.string().min(1).max(1_000_000) }).parse(req.body);
    return { url: makePreview(u.id, b.html) };
  });
  app.get<{ Params: { token: string } }>('/preview/:token', async (req, reply) => {
    const u = requireUser(req);
    const html = readPreview(u.id, req.params.token);
    if (html === null) return reply.code(404).type('text/html').send('<p style="font:14px sans-serif;color:#888">This preview has expired. Open it again.</p>');
    return reply.type('text/html; charset=utf-8').send(withShim(html));
  });

  // Ask-all: you pick the winning vote card; its answer becomes the reply the chat continues from.
  app.post<{ Params: { id: string; mid: string } }>('/api/chats/:id/messages/:mid/pick', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    const { index } = z.object({ index: z.number().int().min(0).max(9) }).parse(req.body);
    const m = hive.db.select().from(chatMessages).where(and(eq(chatMessages.id, req.params.mid), eq(chatMessages.chatId, c.id))).get();
    const cand = m?.meta?.candidates?.[index];
    if (!m || !cand) throw notFound('That answer isn’t there any more.');
    if (!cand.ok) throw badRequest('no_answer', 'That AI didn’t answer, so it can’t win.');
    const message = hive.db.update(chatMessages).set({ text: cand.text, meta: { ...m.meta, picked: index, source: cand.source, model: cand.model } }).where(eq(chatMessages.id, m.id)).returning().get();
    return { message };
  });

  // Your edits to something Scout made (a document, a canvas…) are saved into the answer, so they stay.
  app.patch<{ Params: { id: string; mid: string } }>('/api/chats/:id/messages/:mid/artifact', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    const b = z.object({ index: z.number().int().min(0).max(50), body: z.string().min(1).max(400_000) }).parse(req.body);
    const m = hive.db.select().from(chatMessages).where(and(eq(chatMessages.id, req.params.mid), eq(chatMessages.chatId, c.id))).get();
    if (!m || m.role !== 'assistant') throw notFound('That answer isn’t there any more.');
    let i = 0, hit = false;
    const body = b.body.replace(/^```\s*$/gm, '\u200b```'); // a fence inside would end the block early
    const text = m.text.replace(BLOCK(), (all, kind: string) => (i++ === b.index ? ((hit = true), `\`\`\`${kind}\n${body.replace(/\s+$/, '')}\n\`\`\``) : all));
    if (!hit) throw notFound('That part of the answer isn’t there any more.');
    const message = hive.db.update(chatMessages).set({ text, meta: { ...m.meta, edited: true } }).where(eq(chatMessages.id, m.id)).returning().get();
    hive.db.update(chats).set({ updatedAt: Date.now() }).where(eq(chats.id, c.id)).run();
    return { message };
  });

  // Free-limit radar: every AI Auto can use, in the order it tries them, with how much is left and when it refills.
  /** Free-limit readings for your sources: % left on the tightest meter, and today's requests. */
  const readings = (userId: string, all: Awaited<ReturnType<typeof sourcesFor>>) => {
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const today = new Map(hive.db.select({ entryId: ledger.entryId, n: sql<number>`count(*)`, bad: sql<number>`sum(case when ${ledger.status} = 'ok' then 0 else 1 end)` })
      .from(ledger).where(and(eq(ledger.userId, userId), gte(ledger.at, dayStart.getTime()))).groupBy(ledger.entryId).all().map((r) => [r.entryId, r]));
    return all.map((s, order) => {
      if (s.kind !== 'entry') return { id: sourceId(s), name: s.name, model: s.model, free: s.free, house: s.kind === 'house', order, left: null, meter: null, today: null };
      const ms = meters(hive, s.entry.id).filter((m) => m.pct != null);
      const tight = ms.sort((a, b) => b.pct! - a.pct!)[0];
      const t = today.get(s.entry.id);
      return {
        id: s.entry.id, name: s.name, model: s.model, free: s.free, house: false, order,
        left: tight ? Math.max(0, Math.round(100 - tight.pct!)) : null,
        meter: tight ? { label: tight.label, used: tight.used, limit: tight.limit, unit: tight.unit, resetsAt: tight.resetsAt, exact: tight.exact, runsOutAt: tight.runsOutAt } : null,
        today: t ? { requests: t.n, failed: t.bad } : { requests: 0, failed: 0 },
      };
    });
  };

  app.get('/api/chat/radar', async (req) => {
    const u = requireUser(req);
    const list = readings(u.id, (await sourcesFor(hive, u.id, req.session?.id)).filter((s) => s.kind !== 'plan'));
    // The one Auto uses next: the first with something left.
    const next = list.find((x) => x.left === null || x.left > 0);
    return { sources: list, next: next?.id ?? null };
  });

  /** Everything the model picker and the side bar show: access, maker, what each model can do, limit left and today's use. */
  app.get('/api/chat/models', async (req) => {
    const u = requireUser(req);
    const all = await sourcesFor(hive, u.id, req.session?.id);
    const read = readings(u.id, all);
    const stars = getSetting<string[]>(hive.db, `chat.stars.${u.id}`) ?? [];
    const cats = new Map<string, ReturnType<typeof catalogModels>>();
    const cat = (prov: string, model: string) => { if (!cats.has(prov)) cats.set(prov, catalogModels(hive, prov)); return cats.get(prov)?.find((m) => m.id === model || model.endsWith(`/${m.id}`)); };
    const models = all.map((s, i) => {
      const r = read[i]!;
      const prov = s.kind === 'entry' ? s.entry.provider : s.kind === 'house' ? 'house' : `plan:${s.cli}`;
      const c = s.kind === 'entry' ? cat(prov, s.model) : undefined;
      const sees = canSee(s) || !!c?.vision;
      const id = sourceId(s);
      const today = r.today ?? { requests: 0, failed: 0 };
      const status = r.left === 0 ? 'out' : today.requests >= 2 && today.failed * 2 >= today.requests ? 'trouble' : r.left != null && r.left <= 15 ? 'low' : 'ok';
      return {
        id, name: s.name, model: s.model, free: s.free, provider: prov,
        providerName: s.kind === 'entry' ? (provider(prov)?.name ?? prov) : s.kind === 'house' ? 'Hive free' : PLAN_NAMES[s.cli],
        access: s.kind === 'house' ? 'house' : s.kind === 'plan' ? 'plan' : s.sharedBy ? 'shared' : 'key',
        maker: makerOf(s.model, prov), strengths: strengthsOf(s.model, sees, !!c?.reasoning),
        sees, tools: !!c?.tools, ctx: c?.ctx ?? null, left: r.left, resetsAt: r.meter?.resetsAt ?? null, exact: r.meter?.exact ?? false,
        today, status, star: stars.includes(id),
      };
    });
    // Every other model on each key, under the same limit as the key: what it can do, Free or Paid, and why a paid one is locked.
    const more = (await Promise.all(all.map(async (s, i) => {
      if (s.kind !== 'entry') return [];
      const parent = models[i]!;
      const def = provider(s.entry.provider)!;
      return (await keyModels(hive, s.entry, req.session?.id)).filter((m) => m.id !== s.model).map((m) => {
        const c = cat(parent.provider, m.id);
        const free = !couldCost(def, s.entry, m.id);
        const sees = canSee({ ...s, model: m.id }) || !!c?.vision;
        return {
          ...parent, id: `${parent.id}${MODEL_SEP}${m.id}`, model: m.id, free, of: parent.id, star: stars.includes(`${parent.id}${MODEL_SEP}${m.id}`),
          maker: makerOf(m.id, parent.provider), strengths: strengthsOf(m.id, sees, !!c?.reasoning), sees, tools: !!c?.tools, thinks: !!c?.reasoning,
          ctx: c?.ctx ?? m.context ?? null, locked: free ? null : blockReason(hive, s.entry, m.id),
        };
      });
    }))).flat();
    const next = models.find((m) => m.access !== 'plan' && m.status !== 'out');
    return { models: [...models.map((m, i) => ({ ...m, thinks: all[i]!.kind === 'entry' ? !!cat(m.provider, m.model)?.reasoning : false })), ...more], next: next?.id ?? null, stars, auto: prefsOf(hive, u.id).auto };
  });

  app.put('/api/chat/stars', async (req) => {
    const u = requireUser(req);
    const { ids } = z.object({ ids: z.array(z.string().max(300)).max(50) }).strict().parse(req.body);
    setSetting(hive.db, `chat.stars.${u.id}`, [...new Set(ids)]);
    return { ok: true, stars: [...new Set(ids)] };
  });

  app.get('/api/chat/sources', async (req) => {
    const u = requireUser(req);
    const all = await sourcesFor(hive, u.id, req.session?.id);
    return { sources: all.map((s) => ({ id: sourceId(s), name: s.name, model: s.model, free: s.free, house: s.kind === 'house', plan: s.kind === 'plan' ? s.cli : undefined })) };
  });

  // A picture added to a chat: only its owner sees it.
  app.get<{ Params: { id: string } }>('/api/chat-files/:id', async (req, reply) => {
    const u = requireUser(req);
    const f = hive.db.select().from(chatFiles).where(and(eq(chatFiles.id, req.params.id), eq(chatFiles.userId, u.id))).get();
    if (!f) throw notFound('That picture isn’t there any more.');
    return reply.header('cache-control', 'private, max-age=31536000, immutable').header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox").type(f.mime).send(f.data);
  });

  const PIC = z.object({ name: z.string().max(200), mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']), data: z.string().max(7_000_000).regex(/^[A-Za-z0-9+/=]+$/) });
  app.post<{ Params: { id: string } }>('/api/chats/:id/send', { bodyLimit: 24 * 1024 * 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const c = own(u.id, req.params.id);
    const b = z.object({
      text: z.string().max(20_000).default(''),
      source: z.string().max(300).optional(),
      tool: z.enum(TOOLS).optional(),
      files: z.array(z.object({ name: z.string().max(200), text: z.string().max(200_000) })).max(5).optional(),
      images: z.array(PIC).max(4).optional(),
      retry: z.boolean().optional(),
      web: z.boolean().optional(),
      mode: z.enum(['single', 'all', 'swarm']).optional(),
      check: z.boolean().optional(),
      study: z.boolean().optional(),
    }).refine((x) => x.retry || x.text.trim().length > 0 || (x.files?.length ?? 0) > 0 || (x.images?.length ?? 0) > 0, 'Write a message.').parse(req.body);
    const capped = dailyBlock(hive, u.id);
    if (capped) throw new HttpError(429, 'daily_limit', capped);
    const out = new PassThrough();
    const stop = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) stop.abort(); });
    void hive.chat.send(u.id, c.id, { ...b, text: b.text.trim(), sessionId: req.session?.id, signal: stop.signal }, (e) => out.write(`${JSON.stringify(e)}\n`))
      .catch((e) => { req.log.error(e); out.write(`${JSON.stringify({ t: 'error', message: 'Something went wrong. Try again.' })}\n`); })
      .finally(() => out.end());
    return reply.header('cache-control', 'no-store').header('x-accel-buffering', 'no').type('application/x-ndjson').send(out);
  });
}
