import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { atLeast, requireRole, requireUser } from '../auth/session.js';
import { prompts, users } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { forbidden, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

/** Prompt library: anyone (members and up) can publish a prompt; everyone in this Hive can use it; admins can hide one. */
export async function promptRoutes(app: FastifyInstance) {
  const { db } = app.hive;
  const view = (p: typeof prompts.$inferSelect & { by: string | null }, meId: string) => ({ id: p.id, title: p.title, text: p.text, tag: p.tag, uses: p.uses, by: p.by, mine: p.userId === meId, hidden: !!p.hiddenAt, at: p.createdAt });

  app.get('/api/prompts', async (req) => {
    const u = requireUser(req);
    const { q, tag } = z.object({ q: z.string().max(100).optional(), tag: z.string().max(30).optional() }).parse(req.query ?? {});
    const admin = atLeast(u.role, 'admin');
    const pat = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const rows = db.select({ p: prompts, by: users.displayName }).from(prompts).leftJoin(users, eq(users.id, prompts.userId))
      .where(and(
        admin ? undefined : or(isNull(prompts.hiddenAt), eq(prompts.userId, u.id)),
        pat ? or(sql`${prompts.title} like ${pat} escape '\\'`, sql`${prompts.text} like ${pat} escape '\\'`) : undefined,
        tag ? eq(prompts.tag, tag) : undefined,
      )).orderBy(desc(prompts.uses), desc(prompts.createdAt)).limit(200).all();
    const tags = db.select({ tag: prompts.tag, n: sql<number>`count(*)` }).from(prompts).where(isNull(prompts.hiddenAt)).groupBy(prompts.tag).all().filter((t) => t.tag);
    return { prompts: rows.map((r) => view({ ...r.p, by: r.by }, u.id)), tags, admin };
  });

  app.post('/api/prompts', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req) => {
    const u = requireRole(req, 'member');
    const b = z.object({ title: z.string().trim().min(3).max(80), text: z.string().trim().min(10, 'Write at least a sentence.').max(4000), tag: z.string().trim().max(30).regex(/^[\p{L}\p{N} -]*$/u).optional() }).strict().parse(req.body);
    const row = db.insert(prompts).values({ id: newId('pr_'), userId: u.id, title: b.title, text: b.text, tag: b.tag || null }).returning().get();
    audit(req, 'prompt.published', row.id, { title: b.title });
    return { prompt: view({ ...row, by: u.displayName }, u.id) };
  });

  const find = (id: string) => { const p = db.select().from(prompts).where(eq(prompts.id, id)).get(); if (!p) throw notFound('No such prompt.'); return p; };

  app.post<{ Params: { id: string } }>('/api/prompts/:id/use', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const p = find(req.params.id);
    if (p.hiddenAt && p.userId !== u.id && !atLeast(u.role, 'admin')) throw notFound('No such prompt.');
    db.update(prompts).set({ uses: sql`${prompts.uses} + 1` }).where(eq(prompts.id, p.id)).run();
    return { text: p.text };
  });

  app.post<{ Params: { id: string } }>('/api/prompts/:id/hide', async (req) => {
    const u = requireRole(req, 'admin');
    const p = find(req.params.id);
    const { hidden } = z.object({ hidden: z.boolean() }).strict().parse(req.body);
    db.update(prompts).set({ hiddenAt: hidden ? Date.now() : null, hiddenBy: hidden ? u.id : null }).where(eq(prompts.id, p.id)).run();
    audit(req, hidden ? 'prompt.hidden' : 'prompt.shown', p.id, { title: p.title });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/prompts/:id', async (req) => {
    const u = requireUser(req);
    const p = find(req.params.id);
    if (p.userId !== u.id && !atLeast(u.role, 'admin')) throw (p.hiddenAt ? notFound('No such prompt.') : forbidden('Only its author or an admin can delete it.'));
    db.delete(prompts).where(eq(prompts.id, p.id)).run();
    audit(req, 'prompt.deleted', p.id, { title: p.title });
    return { ok: true };
  });
}
