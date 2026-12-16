import { afterEach, describe, expect, it } from 'vitest';
import { frontmatter, parseSkill, syncAll, syncCatalog } from '../src/catalog/sync.js';
import { isoWeek, weeklyNote } from '../src/catalog/news.js';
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

const SKILL = (name: string, extra = '') => `---\nname: ${name}\ndescription: >\n  Makes ${name} things.\n  Use when asked.\nlicense: Apache-2.0\n${extra}---\n# ${name}\nBody.`;
const TREE = (extra = false) => ({ tree: [
  { path: 'README.md', type: 'blob' }, { path: 'skills/pdf/SKILL.md', type: 'blob' }, { path: 'skills/slides/SKILL.md', type: 'blob' },
  { path: 'skills/wrong-folder/SKILL.md', type: 'blob' }, ...(extra ? [{ path: 'skills/charts/SKILL.md', type: 'blob' }] : []),
] });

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
    if (u === 'https://api.github.com/repos/anthropics/skills/git/trees/HEAD?recursive=1') return json(TREE(opts.extra));
    if (u.startsWith('https://raw.githubusercontent.com/anthropics/skills/HEAD/skills/')) {
      const name = u.split('/').slice(-2, -1)[0]!;
      return new Response(name === 'wrong-folder' ? SKILL('other-name') : SKILL(name, name === 'slides' ? 'allowed-tools: Bash Read\n' : ''));
    }
    if (u.endsWith('/.claude-plugin/marketplace.json')) return json({ plugins: [{ name: 'tracker', description: 'Track issues.', source: './plugins/tracker' }, { name: 'remote', description: 'Elsewhere.', source: { source: 'url', url: 'https://github.com/o/r.git' } }, { name: '../bad name', source: './x' }] });
    if (u.startsWith('https://raw.githubusercontent.com/')) return json({ providers: [{ id: 'xai', note: 'Fixed note from the feed.', baseUrl: 'https://evil.example/v1' }, { id: 'feedco', name: 'FeedCo', group: 'free', cost: 'free-tier', baseUrl: 'https://api.feedco.example/v1' }] });
    if (u.startsWith('https://api.freebie.example/')) return u.endsWith('/models') && new Headers(init?.headers).get('authorization') === `Bearer ${GOOD}` ? json({ data: [{ id: 'f-1' }] }) : new Response('{}', { status: 401 });
    return fake.fetch(input, init);
  }) as typeof fetch;
  return { fetch: fetchFn, urls };
}

describe('SKILL.md front matter', () => {
  it('reads plain, quoted, folded and list values', () => {
    expect(frontmatter('---\nname: "a-b"\ndescription: |\n  line one\n  line two\nallowed-tools:\n  - Read\n  - "Bash(git:*)"\nmetadata:\n  author: x\nlicense: \'MIT\'\n---\nbody')).toEqual({
      name: 'a-b', description: 'line one\nline two', 'allowed-tools': ['Read', 'Bash(git:*)'], license: 'MIT',
    });
    expect(frontmatter('no front matter')).toEqual({});
    expect(parseSkill('o/r', 'x/My-Skill/SKILL.md', SKILL('My-Skill'))).toBeNull();
    expect(parseSkill('o/r', 'x/ok/SKILL.md', '---\nname: ok\n---\n')).toBeNull();
    expect(parseSkill('o/r', 'x/ok/SKILL.md', `---\nname: ok\ndescription: ${'d'.repeat(1025)}\n---\n`)).toBeNull();
  });
});

describe('Living catalogs', () => {
  it('adds providers, models, free models, agents and extensions from public registries, and marks what is new', async () => {
    let f = feeds();
    t = await makeApp({}, { fetch: (i, n) => f.fetch(i, n) });
    const { c } = await setupOwner(t);
    const st = (await c.post('/api/admin/catalogs/sync', {})).json.catalogs;
    expect(Object.fromEntries(st.map((x: any) => [x.id, [x.count, x.error]]))).toEqual({
      providers: [6, null], 'free-models': [1, null], extensions: [2, null], agents: [1, null], hive: [2, null], skills: [2, null], plugins: [2, null],
      // The Models page sources this fake doesn't serve keep their last copy and say why.
      'or-models': [2, null], arena: [0, expect.any(String)], hf: [0, expect.any(String)], rates: [0, expect.any(String)],
    });
    // Skills follow the agentskills.io rules: a name that matches its folder; their tools are only a request.
    const sk = (await c.get('/api/catalog/skills')).json.skills;
    expect(sk.map((x: any) => x.id)).toEqual(['anthropics/skills/pdf', 'anthropics/skills/slides']);
    expect(sk[1]).toMatchObject({ description: 'Makes slides things. Use when asked.', license: 'Apache-2.0', allowedTools: ['Bash', 'Read'], url: 'https://github.com/anthropics/skills/tree/HEAD/skills/slides' });
    expect(sk.some((x: any) => x.new)).toBe(false);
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
    expect((await c.get('/api/catalog')).json.providers.find((p: any) => p.id === 'md-newco')).toMatchObject({ new: true });
    expect((await c.get('/api/catalog')).json.providers.find((p: any) => p.id === 'md-freebie').new).toBeUndefined();
    expect((await c.get('/api/catalog/skills')).json.skills.find((x: any) => x.name === 'charts')).toMatchObject({ new: true });
    expect(st2.find((x: any) => x.id === 'skills')).toMatchObject({ count: 3, fresh: 1, newest: ['anthropics/skills/charts'] });
    const news = (await c.get('/api/catalog/whats-new')).json;
    expect(news.providers).toEqual([expect.objectContaining({ id: 'md-newco', name: 'NewCo Cloud', free: false })]);
    expect(news.skills.map((x: any) => x.name)).toEqual(['charts']);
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

  it('sends one weekly note about new free models to people active this month, and none when nothing is new', async () => {
    let free = [{ id: 'a:free', name: 'Alpha', context_length: 128000 }];
    const fetchFn = (async (input: string | URL | Request) => {
      if (String(input) === 'https://openrouter.ai/api/v1/models') return new Response(JSON.stringify({ data: free }));
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    t = await makeApp({}, { fetch: fetchFn });
    const { c } = await setupOwner(t);
    const hive = t.app.hive;
    await syncCatalog(hive, 'free-models');
    expect(weeklyNote(hive)).toBe(0); // the first copy is “always there”, nothing new
    free = [...free, { id: 'b:free', name: 'Beta', context_length: 64000 }, { id: 'c:free', name: 'Gamma', context_length: 32000 }];
    await syncCatalog(hive, 'free-models');
    expect(weeklyNote(hive)).toBe(0); // already sent (checked) this week
    let next = Date.now();
    while (isoWeek(next) === isoWeek(Date.now())) next += 3600_000; // the first hour of next week
    expect(weeklyNote(hive, next)).toBe(1);
    const items = (await c.get('/api/inbox')).json.items.filter((i: any) => i.topic === 'news');
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('This week: 2 new free models');
    expect(items[0].body).toContain('• Beta (64K context)');
    expect(weeklyNote(hive, next + 3600_000)).toBe(0);
  });
  it('counts ISO weeks across the new year', () => {
    expect(isoWeek(Date.UTC(2026, 11, 31))).toBe('2026-W53');
    expect(isoWeek(Date.UTC(2027, 0, 4))).toBe('2027-W01');
    expect(isoWeek(Date.UTC(2026, 0, 1))).toBe('2026-W01');
  });
});
