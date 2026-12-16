import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { keyModels, MODEL_SEP, PLAN_NAMES, sourceId, sourcesFor } from '../chat/chat.js';
import { provider } from '../providers/catalog.js';
import { couldCost } from '../providers/guard.js';
import { modelKey, rupees, world, worldSources, type WorldModel } from '../catalog/world.js';

/*
 * The Models page: every AI model in the world that has an API or a public score, with scores, prices and where to get it.
 * Anyone can read it (no sign-in); signed-in people also see which of their AIs already run a model.
 */
const SORTS = ['hive', 'coding', 'reasoning', 'math', 'writing', 'speed', 'ctx', 'price', 'released', 'name', 'downloads'] as const;
const PLAN_OF: Record<string, keyof typeof PLAN_NAMES> = { Anthropic: 'claude', OpenAI: 'codex', Google: 'antigravity' };

const row = (m: WorldModel) => ({
  key: m.key, name: m.name, maker: m.maker, open: m.open, ctx: m.ctx ?? null, vision: m.vision, tools: m.tools, reasoning: m.reasoning,
  released: m.released ?? null, expires: m.expires ?? null, free: m.free, in: m.in ?? null, out: m.out ?? null, scores: m.scores, approx: m.approx,
  speed: m.speed ?? null, downloads: m.downloads ?? null, isNew: m.isNew, sources: m.where.length, inHive: m.where.some((w) => w.inHive),
});
const value = (m: WorldModel, s: (typeof SORTS)[number]): number | string | undefined => {
  switch (s) {
    case 'speed': return m.speed; case 'ctx': return m.ctx; case 'released': return m.released; case 'name': return m.name.toLowerCase(); case 'downloads': return m.downloads;
    case 'price': return m.free ? 0 : m.in !== undefined ? m.in + (m.out ?? 0) : undefined;
    default: return m.scores[s];
  }
};

export async function modelRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const limit = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };

  app.get('/api/models', limit, async (req) => {
    const q = z.object({
      q: z.string().max(80).optional(), sort: z.enum(SORTS).default('hive'), dir: z.enum(['asc', 'desc']).optional(),
      free: z.literal('1').optional(), open: z.literal('1').optional(), vision: z.literal('1').optional(), tools: z.literal('1').optional(),
      reasoning: z.literal('1').optional(), scored: z.literal('1').optional(), hive: z.literal('1').optional(), maker: z.string().max(40).optional(),
      offset: z.coerce.number().int().min(0).max(10_000).default(0), limit: z.coerce.number().int().min(1).max(100).default(50),
    }).parse(req.query ?? {});
    const w = world(hive);
    const words = (q.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const dir = q.dir ?? (q.sort === 'name' || q.sort === 'price' ? 'asc' : 'desc');
    const rows = w.list.filter((m) => (!q.free || m.free) && (!q.open || m.open) && (!q.vision || m.vision) && (!q.tools || m.tools) && (!q.reasoning || m.reasoning)
      && (!q.scored || m.scores.hive !== undefined) && (!q.hive || m.where.some((x) => x.inHive)) && (!q.maker || m.maker === q.maker)
      && words.every((x) => `${m.name} ${m.key} ${m.maker}`.toLowerCase().includes(x)));
    rows.sort((a, b) => {
      const x = value(a, q.sort), y = value(b, q.sort);
      if (x === undefined || y === undefined) return x === y ? (b.scores.hive ?? -1) - (a.scores.hive ?? -1) : x === undefined ? 1 : -1;
      const c = x < y ? -1 : x > y ? 1 : 0;
      return dir === 'asc' ? c : -c;
    });
    const scored = w.list.filter((m) => m.scores.hive !== undefined).length;
    return {
      rows: rows.slice(q.offset, q.offset + q.limit).map(row), total: rows.length, all: w.list.length, scored, free: w.list.filter((m) => m.free).length,
      makers: w.makers.slice(0, 40), inr: rupees(hive), sources: worldSources(hive),
    };
  });

  app.get<{ Params: { key: string } }>('/api/models/m/:key', limit, async (req) => {
    const m = world(hive).byKey.get(modelKey(req.params.key));
    if (!m) throw notFound('No such model in the list.');
    const plan = PLAN_OF[m.maker];
    let yours: { id: string; name: string }[] | null = null, have: string[] | null = null;
    if (req.user) {
      const all = await sourcesFor(hive, req.user.id, req.session?.id);
      // Any of your keys that offers this model, whether or not it's the one set on the key.
      yours = (await Promise.all(all.map(async (s) => {
        if (modelKey(s.model) === m.key) return [{ id: sourceId(s), name: s.name }];
        if (s.kind !== 'entry') return [];
        const hit = (await keyModels(hive, s.entry, req.session?.id)).find((x) => modelKey(x.id) === m.key && !couldCost(provider(s.entry.provider)!, s.entry, x.id));
        return hit ? [{ id: `${sourceId(s)}${MODEL_SEP}${hit.id}`, name: s.name }] : [];
      }))).flat();
      have = [...new Set(all.flatMap((s) => (s.kind === 'entry' ? [s.entry.provider] : [])))];
    }
    return { model: { ...row(m), where: m.where.slice(0, 30), arena: m.arena, aaIndex: m.aaIndex ?? null, hf: m.hf ?? null, likes: m.likes ?? null }, plan: plan ? { cli: plan, name: PLAN_NAMES[plan] } : null, yours, have, inr: rupees(hive), sources: worldSources(hive) };
  });

  app.get('/api/models/compare', limit, async (req) => {
    const { keys } = z.object({ keys: z.string().max(600) }).parse(req.query ?? {});
    const w = world(hive);
    const models = [...new Set(keys.split(',').map(modelKey).filter(Boolean))].slice(0, 4).flatMap((k) => { const m = w.byKey.get(k); return m ? [{ ...row(m), arena: m.arena, aaIndex: m.aaIndex ?? null, where: m.where.slice(0, 3) }] : []; });
    return { models, inr: rupees(hive) };
  });
}
