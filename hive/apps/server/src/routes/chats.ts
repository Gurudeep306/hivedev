import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import { chats } from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { sourceId, sourcesFor, TOOLS } from '../chat/chat.js';

/** Chat: your conversations, the AIs you can pick, and sending a message (the answer streams back as NDJSON). */
export async function chatRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const own = (userId: string, id: string) => { const c = hive.chat.get(userId, id); if (!c) throw notFound('This chat doesn’t exist.'); return c; };

  app.get('/api/chats', async (req) => ({ chats: hive.chat.list(requireUser(req).id) }));

  app.post('/api/chats', async (req) => {
    const u = requireUser(req);
    const b = z.object({ title: z.string().trim().max(120).optional() }).parse(req.body ?? {});
    return { chat: hive.chat.create(u.id, b.title || undefined) };
  });

  app.get<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    return { chat: c, messages: hive.chat.messages(c.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    const b = z.object({ title: z.string().trim().min(1).max(120).optional(), pinned: z.boolean().optional() }).parse(req.body);
    return { chat: hive.db.update(chats).set(b).where(eq(chats.id, c.id)).returning().get() };
  });

  app.delete<{ Params: { id: string } }>('/api/chats/:id', async (req) => {
    const c = own(requireUser(req).id, req.params.id);
    hive.db.delete(chats).where(eq(chats.id, c.id)).run();
    return { ok: true };
  });

  // Live previews of web pages Scout made: kept in memory for an hour, shown only to the person who made them.
  const previews = new Map<string, { userId: string; html: string; at: number }>();
  app.post('/api/previews', async (req) => {
    const u = requireUser(req);
    const b = z.object({ html: z.string().min(1).max(1_000_000) }).parse(req.body);
    const now = Date.now();
    for (const [k, v] of previews) if (now - v.at > 3600_000 || previews.size > 300) previews.delete(k);
    const token = randomBytes(18).toString('base64url');
    previews.set(token, { userId: u.id, html: b.html, at: now });
    return { url: `/preview/${token}` };
  });
  app.get<{ Params: { token: string } }>('/preview/:token', async (req, reply) => {
    const u = requireUser(req);
    const p = previews.get(req.params.token);
    if (!p || p.userId !== u.id) return reply.code(404).type('text/html').send('<p style="font:14px sans-serif;color:#888">This preview has expired. Open it again from the chat.</p>');
    return reply.type('text/html; charset=utf-8').send(p.html);
  });

  app.get('/api/chat/sources', async (req) => {
    const u = requireUser(req);
    const all = await sourcesFor(hive, u.id, req.session?.id);
    return { sources: all.map((s) => ({ id: sourceId(s), name: s.name, model: s.model, free: s.free, house: s.kind === 'house' })) };
  });

  app.post<{ Params: { id: string } }>('/api/chats/:id/send', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    const c = own(u.id, req.params.id);
    const b = z.object({
      text: z.string().max(20_000).default(''),
      source: z.string().max(80).optional(),
      tool: z.enum(TOOLS).optional(),
      files: z.array(z.object({ name: z.string().max(200), text: z.string().max(200_000) })).max(5).optional(),
      retry: z.boolean().optional(),
    }).refine((x) => x.retry || x.text.trim().length > 0 || (x.files?.length ?? 0) > 0, 'Write a message.').parse(req.body);
    const out = new PassThrough();
    const stop = new AbortController();
    reply.raw.on('close', () => { if (!reply.raw.writableFinished) stop.abort(); });
    void hive.chat.send(u.id, c.id, { ...b, text: b.text.trim(), sessionId: req.session?.id, signal: stop.signal }, (e) => out.write(`${JSON.stringify(e)}\n`))
      .catch((e) => { req.log.error(e); out.write(`${JSON.stringify({ t: 'error', message: 'Something went wrong. Try again.' })}\n`); })
      .finally(() => out.end());
    return reply.header('cache-control', 'no-store').header('x-accel-buffering', 'no').type('application/x-ndjson').send(out);
  });
}
