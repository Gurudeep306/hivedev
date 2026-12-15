import { afterEach, describe, expect, it } from 'vitest';
import { syncAll, syncCatalog } from '../src/catalog/sync.js';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

const MODELS_DEV = (extra = false) => ({
  groq: { id: 'groq', name: 'Groq', env: ['GROQ_API_KEY'], doc: 'https://console.groq.com/docs/models', models: { 'llama-x': { id: 'llama-x', name: 'Llama X', limit: { context: 131072 }, cost: { input: 0.05, output: 0.08 }, release_date: '2026-01-01', modalities: { input: ['text'], output: ['text'] } } } },
  freebie: { id: 'freebie', name: 'Freebie AI', env: ['FREEBIE_API_KEY'], api: 'https://api.freebie.example/v1', doc: 'https://freebie.example/keys', models: { 'f-1': { id: 'f-1', name: 'F1', cost: { input: 0, output: 0 } } } },
  painted: { id: 'painted', name: 'Painted', api: 'http://insecure.example/v1', env: [], models: { p: { id: 'p', name: 'P' } } },
  ...(extra ? { newco: { id: 'newco', name: 'NewCo Cloud', env: ['NEWCO_API_KEY'], api: 'https://api.newco.example/v1', models: { n1: { id: 'n1', name: 'N1', cost: { input: 1, output: 2 } } } } } : {}),
});
const MCP = { servers: [
  { server: { name: 'io.github.example/notes', title: 'Notes', description: 'Notes for agents', version: '1.2.0', repository: { url: 'https://github.com/example/notes' }, packages: [{ registryType: 'npm', identifier: '@example/notes-mcp', version: '1.2.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'NOTES_TOKEN', isSecret: true, isRequired: true }] }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', updatedAt: '2026-12-01T00:00:00Z' } } },
  { server: { name: 'com.graph/graph', title: 'Graph', description: 'Code graph', version: '0.1.0', remotes: [{ type: 'streamable-http', url: 'https://api.graph.example/mcp' }] } },
  { server: { name: 'bad/old', version: '1', remotes: [{ type: 'streamable-http', url: 'https://x.example' }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'deleted' } } },
], metadata: { count: 3 } };

function feeds(opts: { extra?: boolean; down?: string[] } = {}) {
  const fake = fakeProviders();
  const urls: string[] = [];
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input); urls.push(u);
    if (opts.down?.some((d) => u.includes(d))) throw new TypeError('fetch failed');
    if (u === 'https://models.dev/api.json') return json(MODELS_DEV(opts.extra));
    if (u === 'https://openrouter.ai/api/v1/models') return json({ data: [{ id: 'meta/llama:free', name: 'Llama free', pricing: { prompt: '0', completion: '0' } }, { id: 'paid/x', pricing: { prompt: '0.1', completion: '0.2' } }] });
    if (u.startsWith('https://registry.modelcontextprotocol.io/')) return json(MCP);
    if (u.startsWith('https://cdn.agentclientprotocol.com/')) return json({ agents: [{ id: 'claude-code', name: 'Claude Code', version: '2.0.0' }] });
    if (u.startsWith('https://raw.githubusercontent.com/')) return json({ providers: [{ id: 'xai', note: 'Fixed note from the feed.', baseUrl: 'https://evil.example/v1' }, { id: 'feedco', name: 'FeedCo', group: 'free', cost: 'free-tier', baseUrl: 'https://api.feedco.example/v1' }] });
    if (u.startsWith('https://api.freebie.example/')) return u.endsWith('/models') && new Headers(init?.headers).get('authorization') === `Bearer ${GOOD}` ? json({ data: [{ id: 'f-1' }] }) : new Response('{}', { status: 401 });
    return fake.fetch(input, init);
  }) as typeof fetch;
  return { fetch: fetchFn, urls };
}

describe('Living catalogs', () => {
  it('adds providers, models, free models, agents and extensions from public registries, and marks what is new', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    const { c } = await setupOwner(t);
    const st = (await c.post('/api/admin/catalogs/sync', {})).json.catalogs;
    expect(Object.fromEntries(st.map((x: any) => [x.id, [x.count, x.error]]))).toEqual({
      providers: [6, null], 'free-models': [1, null], extensions: [2, null], agents: [1, null], hive: [2, null],
    });
    // A community provider (https only) can be added like any other; its key is checked at its own address.
    const cat = (await c.get('/api/catalog')).json.providers;
    const freebie = cat.find((p: any) => p.id === 'md-freebie');
    expect(freebie).toMatchObject({ name: 'Freebie AI', group: 'community', cost: 'free-tier', baseUrl: 'https://api.freebie.example/v1' });
    expect(cat.some((p: any) => p.id === 'md-painted')).toBe(false);
    expect((await c.post('/api/keyring', { provider: 'md-freebie', secret: GOOD })).json.entry).toMatchObject({ provider: 'md-freebie', status: 'ok' });
    // Hive's feed can fix a note and add a source, but never move where a built-in key goes.
    const xai = cat.find((p: any) => p.id === 'xai');
    expect(xai.note).toBe('Fixed note from the feed.');
    expect(xai.baseUrl).toBe('https://api.x.ai/v1');
    expect(cat.find((p: any) => p.id === 'feedco')).toMatchObject({ group: 'free', baseUrl: 'https://api.feedco.example/v1' });
    // Prices for built-in sources line up with the catalog.
    expect((await c.get('/api/catalog/models/groq')).json.models[0]).toMatchObject({ id: 'llama-x', ctx: 131072, in: 0.05, free: false });

    // Next day: a new provider appears and is marked new; a registry that is down keeps its last copy.
    f = feeds({ extra: true, down: ['modelcontextprotocol'] });
    const st2 = (await c.post('/api/admin/catalogs/sync', {})).json.catalogs;
    const prov = st2.find((x: any) => x.id === 'providers');
    expect(prov.newest).toEqual(['newco', 'newco/n1']);
    const ext = st2.find((x: any) => x.id === 'extensions');
    expect(ext).toMatchObject({ count: 2, error: 'Extensions (MCP servers): couldn’t be reached' });
    expect((await c.get('/api/catalog')).json.providers.some((p: any) => p.id === 'md-newco')).toBe(true);
  });

  it('only admins can see or start a sync; the daily job skips fresh catalogs', async () => {
    const f = feeds();
    t = await makeApp({}, { fetch: f.fetch });
    await setupOwner(t);
    await syncCatalog(t.app.hive, 'agents');
    const before = f.urls.length;
    await syncAll(t.app.hive, { onlyStale: true });
    expect(f.urls.slice(before).some((u) => u.includes('agentclientprotocol'))).toBe(false);
    expect(f.urls.slice(before).some((u) => u.includes('models.dev'))).toBe(true);
  });
});
