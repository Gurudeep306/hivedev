import { afterEach, describe, expect, it } from 'vitest';
import { syncCatalog } from '../src/catalog/sync.js';
import { resetWorld, taskOf } from '../src/catalog/world.js';
import { retiringNote, strongFreeNote } from '../src/catalog/news.js';
import { ledger } from '../src/db/schema.js';
import { Client, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

// The Models page: a world list joined from public catalogs. Every source here is a stand-in; nothing real is called.
let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; resetWorld(); });

const MODELS_DEV = {
  groq: { id: 'groq', name: 'Groq', env: ['GROQ_API_KEY'], models: { 'alpha-70b': { id: 'alpha-70b', name: 'Alpha 70B', limit: { context: 131072 }, cost: { input: 0.5, output: 0.8 }, release_date: '2026-11-01' } } },
  google: { id: 'google', name: 'Google', env: ['GEMINI_API_KEY'], models: { 'beta-coder': { id: 'beta-coder', name: 'Beta Coder', limit: { context: 1048576 }, cost: { input: 0, output: 0 }, modalities: { input: ['text', 'image'], output: ['text'] } } } },
};
const OR = (extra = false) => ({ data: [
  { id: 'acme/alpha-70b', name: 'Acme: Alpha 70B', is_open_weight: true, hugging_face_id: 'acme/Alpha-70B', context_length: 131072, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0.0000004', completion: '0.0000006' }, supported_parameters: ['tools'], benchmarks: { artificial_analysis: { intelligence_index: 60 } }, expiration_date: '2026-12-20' },
  { id: 'acme/alpha-70b:free', name: 'Acme: Alpha 70B (free)', architecture: { output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' } },
  { id: 'paint/picture-1', name: 'Paint: Picture', architecture: { output_modalities: ['image'] }, pricing: { prompt: '0', completion: '0' } },
  ...(extra ? [{ id: 'nova/delta-1:free', name: 'Nova: Delta 1 (free)', architecture: { output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' }, benchmarks: { artificial_analysis: { intelligence_index: 70 } } }] : []),
] });
const ARENA: Record<string, { model_name: string; organization: string; license: string; rating: number; rank: number }[]> = {
  'text/overall': [{ model_name: 'Alpha 70B (High)', organization: 'acme', license: 'Apache 2.0', rating: 1500, rank: 1 }, { model_name: 'Alpha 70B', organization: 'acme', license: 'Apache 2.0', rating: 1450, rank: 2 }, { model_name: 'Beta Coder', organization: 'google', license: 'Proprietary', rating: 1400, rank: 3 }, { model_name: 'Gamma Old', organization: 'gammaco', license: 'Proprietary', rating: 1200, rank: 4 }],
  'text/coding': [{ model_name: 'Beta Coder', organization: 'google', license: 'Proprietary', rating: 1600, rank: 1 }, { model_name: 'Alpha 70B', organization: 'acme', license: 'Apache 2.0', rating: 1300, rank: 2 }],
  'text/creative_writing': [{ model_name: 'Alpha 70B', organization: 'acme', license: 'Apache 2.0', rating: 1550, rank: 1 }, { model_name: 'Beta Coder', organization: 'google', license: 'Proprietary', rating: 1250, rank: 2 }],
};

function feeds(o: { extra?: boolean } = {}) {
  const fake = fakeProviders({ models: ['alpha-70b', 'beta-coder'] });
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    if (u === 'https://models.dev/api.json') return json(MODELS_DEV);
    if (u === 'https://openrouter.ai/api/v1/models') return json(OR(o.extra));
    if (u.startsWith('https://datasets-server.huggingface.co/filter?')) {
      const q = new URL(u).searchParams;
      const cat = /'(.*)'/.exec(q.get('where') ?? '')?.[1];
      const rows = ARENA[`${q.get('config')}/${cat}`] ?? [];
      return json({ rows: rows.map((row) => ({ row: { ...row, category: cat, leaderboard_publish_date: '2026-12-15' } })), num_rows_total: rows.length });
    }
    if (u.startsWith('https://huggingface.co/api/models')) return json([{ id: 'acme/Alpha-70B', downloads: 123456, likes: 789 }]);
    if (u === 'https://open.er-api.com/v6/latest/USD') return json({ result: 'success', rates: { INR: 85 }, time_last_update_utc: 'Wed, 16 Dec 2026 00:00:00 +0000' });
    return fake.fetch(input, init);
  }) as typeof fetch;
  return { fetch: fetchFn };
}
const syncAllModels = async () => { for (const id of ['providers', 'or-models', 'arena', 'hf', 'rates'] as const) await syncCatalog(t.app.hive, id); resetWorld(); };

describe('Models page', () => {
  it('lists every chat model with scores, prices in rupees and where to get it, without signing in', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    await setupOwner(t);
    await syncAllModels();
    const anon = new Client(t.app);
    const r = (await anon.get('/api/models')).json;
    // Picture-only models are left out; the free route and the paid route of one model are one row.
    expect(r.rows.map((x: any) => x.key)).toEqual(['alpha-70b', 'beta-coder', 'gamma-old']);
    expect(r).toMatchObject({ total: 3, scored: 3, inr: 85 });
    const alpha = r.rows[0];
    // The best variant counts; LMArena (100) and Artificial Analysis (100, scaled from 0) blend into one score.
    expect(alpha).toMatchObject({ name: 'Alpha 70B', open: true, free: true, ctx: 131072, tools: true, downloads: 123456, approx: false, scores: { hive: 100, coding: 0, writing: 100 } });
    expect(alpha.in).toBe(0.4); // the cheapest paid route, US$ per million tokens
    expect(r.rows[2]).toMatchObject({ key: 'gamma-old', sources: 0, approx: true, scores: { hive: 0 } });
    expect(r.sources.find((s: any) => s.id === 'arena')).toMatchObject({ ok: true, published: '2026-12-15' });

    // Filters and sorting.
    expect((await anon.get('/api/models?vision=1')).json.rows.map((x: any) => x.key)).toEqual(['beta-coder']);
    expect((await anon.get('/api/models?sort=coding')).json.rows.map((x: any) => x.key)).toEqual(['beta-coder', 'alpha-70b', 'gamma-old']);
    expect((await anon.get('/api/models?q=gamma')).json.total).toBe(1);
    expect((await anon.get('/api/models?sort=nope')).status).toBe(400);

    // One model: every place to get it (free first), its arena ranks and the plan that includes it.
    const d = (await anon.get('/api/models/m/beta-coder')).json;
    expect(d.model.where[0]).toMatchObject({ provider: 'gemini', free: true, inHive: true });
    expect(d.model.arena.coding).toMatchObject({ rank: 1, of: 2 });
    expect(d).toMatchObject({ plan: { cli: 'antigravity' }, yours: null });
    expect((await anon.get('/api/models/m/no-such')).status).toBe(404);
    const cmp = (await anon.get('/api/models/compare?keys=alpha-70b,beta-coder,nope')).json.models;
    expect(cmp.map((m: any) => m.key)).toEqual(['alpha-70b', 'beta-coder']);
  });

  it('shows speed Hive measured itself, and signed-in people see which of their AIs run it', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    const { c } = await setupOwner(t);
    const user = (await c.get('/api/auth/me')).json.user;
    await syncAllModels();
    for (let i = 0; i < 3; i++) t.app.hive.db.insert(ledger).values({ userId: user.id, provider: 'groq', model: 'alpha-70b', purpose: 'chat', status: 'ok', tokensOut: 500, latencyMs: 5000 }).run();
    resetWorld();
    const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    await c.patch(`/api/keyring/${e.id}`, { model: 'alpha-70b' });
    const d = (await c.get('/api/models/m/alpha-70b')).json;
    expect(d.model.speed).toBe(100);
    expect(d.yours).toEqual([{ id: e.id, name: 'Groq' }]);
    expect(d.have).toContain('groq');
  });

  it('Auto puts the free AI that scores best for this kind of ask first', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    const { c } = await setupOwner(t);
    await syncAllModels();
    for (const [p, m] of [['groq', 'alpha-70b'], ['gemini', 'beta-coder']]) { const e = (await c.post('/api/keyring', { provider: p, secret: GOOD })).json.entry; await c.patch(`/api/keyring/${e.id}`, { model: m }); }
    expect([taskOf('fix this python function'), taskOf('write a poem about bees'), taskOf('hi'), taskOf('what is 12 * 7')]).toEqual(['code', 'writing', 'quick', 'math']);
    const ask = async (text: string) => {
      const chat = (await c.post('/api/chats')).json.chat;
      const ev = (await c.post(`/api/chats/${chat.id}/send`, { text })).res.body.trim().split('\n').map((l: string) => JSON.parse(l));
      return ev.at(-1).message.text;
    };
    expect(await ask('Please fix the bug in this python code that reads a file')).toBe('Hello from beta-coder');
    expect(await ask('Write a short poem about a honeybee waking up in spring')).toBe('Hello from alpha-70b');
  });

  it('tells people about a strong new free model once, and about a model they use being retired', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    const { c } = await setupOwner(t);
    await syncAllModels();
    expect(strongFreeNote(t.app.hive)).toBe(0); // everything on the first read counts as already there
    f = feeds({ extra: true });
    await syncCatalog(t.app.hive, 'or-models'); resetWorld();
    expect(strongFreeNote(t.app.hive)).toBe(1);
    expect(strongFreeNote(t.app.hive)).toBe(0);
    const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    await c.patch(`/api/keyring/${e.id}`, { model: 'alpha-70b' });
    expect(retiringNote(t.app.hive, Date.parse('2026-12-10'))).toBe(1);
    expect(retiringNote(t.app.hive, Date.parse('2026-12-10'))).toBe(0);
    const items = (await c.get('/api/inbox')).json.items.map((x: any) => x.title);
    expect(items).toEqual(expect.arrayContaining(['New strong free model: Delta 1', 'Alpha 70B will be retired on 2026-12-20']));
  });
});
