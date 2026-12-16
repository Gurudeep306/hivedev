import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import { dailyBlock } from '../lib/policy.js';
import { HttpError, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { recipesOf, saveRecipes, type TeamUp } from '../chat/teamup.js';

/** Team up: start one in a chat, watch it, step in (OK the plan, change a pick), and its history, recipes and leaderboard. */
export async function teamUpRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const view = (t: TeamUp) => ({ ...t, userId: undefined });
  const brief = (t: TeamUp) => ({
    id: t.id, chatId: t.chatId, ask: t.ask.slice(0, 200), how: t.how, state: t.state, note: t.note, createdAt: t.createdAt, finishedAt: t.finishedAt,
    parts: t.parts.length, team: t.team?.length ?? 0, models: [...new Set(t.parts.flatMap((p) => p.cands.map((c) => c.source)))].length, merge: t.merge,
  });
  const Parts = z.array(z.string().trim().min(1).max(140)).max(6);
  const Id = z.object({ id: z.string().min(1).max(40) });

  app.post('/api/teamups', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const b = z.object({ chatId: z.string().min(1).max(40), text: z.string().trim().min(1).max(20_000), how: z.enum(['all', 'step']).default('all'), parts: Parts.optional(),
      team: z.array(z.object({ id: z.string().min(1).max(200), role: z.enum(['writer', 'judge', 'editor']), focus: z.string().trim().max(80).optional() })).max(8).optional() }).parse(req.body);
    const capped = dailyBlock(hive, u.id);
    if (capped) throw new HttpError(429, 'daily_limit', capped);
    return { teamup: view(hive.team.start(u.id, b.chatId, b.text, b.how, { parts: b.parts, team: b.team, sessionId: req.session?.id })) };
  });
  app.get('/api/teamups', async (req) => ({ items: hive.team.list(requireUser(req).id).map(brief) }));
  app.get('/api/teamups/board', async (req) => ({ models: hive.team.board(requireUser(req).id) }));
  app.get('/api/teamups/recipes', async (req) => ({ recipes: recipesOf(hive, requireUser(req).id) }));
  app.post('/api/teamups/recipes', async (req) => {
    const u = requireUser(req);
    const b = z.object({ name: z.string().trim().min(1).max(80), parts: Parts.min(2) }).parse(req.body);
    const list = recipesOf(hive, u.id);
    if (list.length >= 50) throw new HttpError(409, 'full', 'You have 50 recipes. Delete one first.');
    const r = { id: newId('rc_'), name: b.name, parts: b.parts, at: Date.now() };
    saveRecipes(hive, u.id, [r, ...list]);
    return { recipe: r };
  });
  app.delete<{ Params: { rid: string } }>('/api/teamups/recipes/:rid', async (req) => {
    const u = requireUser(req);
    const list = recipesOf(hive, u.id);
    if (!list.some((r) => r.id === req.params.rid)) throw notFound('No such recipe.');
    saveRecipes(hive, u.id, list.filter((r) => r.id !== req.params.rid));
    return { ok: true };
  });
  app.get<{ Params: { id: string } }>('/api/teamups/:id', async (req) => ({ teamup: view(hive.team.get(requireUser(req).id, Id.parse(req.params).id)) }));
  app.post<{ Params: { id: string } }>('/api/teamups/:id/approve', async (req) => {
    const u = requireUser(req);
    const b = z.object({ parts: Parts.optional() }).parse(req.body ?? {});
    return { teamup: view(hive.team.approve(u.id, Id.parse(req.params).id, b.parts)) };
  });
  app.post<{ Params: { id: string } }>('/api/teamups/:id/pick', async (req) => {
    const u = requireUser(req);
    const b = z.object({ part: z.number().int().min(0).max(5), cand: z.number().int().min(0).max(2) }).parse(req.body);
    return { teamup: view(hive.team.pick(u.id, Id.parse(req.params).id, b.part, b.cand)) };
  });
  app.post<{ Params: { id: string } }>('/api/teamups/:id/retry', async (req) => {
    const u = requireUser(req);
    const b = z.object({ part: z.number().int().min(0).max(5) }).parse(req.body);
    return { teamup: view(hive.team.retry(u.id, Id.parse(req.params).id, b.part)) };
  });
  app.post<{ Params: { id: string } }>('/api/teamups/:id/stop', async (req) => ({ teamup: view(hive.team.stop(requireUser(req).id, Id.parse(req.params).id)) }));
}
