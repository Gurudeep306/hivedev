import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';
import { catalogs, extensionApprovals, extensionInstalls, vaultItems } from '../src/db/schema.js';
import { mcpFor, noteSessionTools, plainLine, tryAsking, updateTools } from '../src/extensions/ext.js';
import { pluginSource } from '../src/catalog/sync.js';
import { githubOwner, resetIcons } from '../src/extensions/icon.js';
import type { CatExtension } from '../src/catalog/sync.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());

const NOTES: CatExtension = {
  name: 'io.github.acme/notes', title: 'Notes', description: 'An MCP server for searching and reading your team notes.', version: '1.2.0', repo: 'https://github.com/acme/notes',
  remotes: [], packages: [{ registryType: 'npm', identifier: '@acme/notes-mcp', version: '1.2.0', transport: 'stdio', env: [{ name: 'NOTES_TOKEN', secret: true, required: true, description: 'Your notes token' }] }],
};
const PRICES: CatExtension = { name: 'example.com/prices', title: 'Prices', description: 'Store prices with dates.', version: '2.0.0', remotes: [{ type: 'streamable-http', url: 'https://prices.example/mcp', headers: [] }], packages: [] };
const SKILL_MD = '---\nname: tidy-notes\ndescription: Use when notes are messy and need a clean summary.\n---\n# Tidy notes\nAlways answer with three headings: Decisions, Actions, Questions.';
const PLUGIN_MCP = JSON.stringify({ mcpServers: { tracker: { command: 'npx', args: ['-y', '@acme/tracker@3.1.0'], env: { TRACKER_KEY: '${TRACKER_KEY}' } }, local: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server.js'] } } });

/** GitHub raw files and the tree API, plus the chat AI, all stand-ins. */
function fakes() {
  const ai = fakeProviders({ reply: ' done' });
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const u = String(input);
    if (u.endsWith('/skills/tidy-notes/SKILL.md')) return new Response(SKILL_MD);
    if (u.endsWith('plugins/tracker/.mcp.json')) return new Response(PLUGIN_MCP);
    if (u.endsWith('plugins/tracker/commands/standup.md')) return new Response('---\ndescription: Write a stand-up from yesterday’s commits.\n---\nList what changed yesterday as a stand-up.');
    if (u.includes('/git/trees/')) return new Response(JSON.stringify({ tree: [{ type: 'blob', path: 'plugins/tracker/.mcp.json' }, { type: 'blob', path: 'plugins/tracker/commands/standup.md' }, { type: 'blob', path: 'plugins/other/commands/x.md' }] }));
    if (u.startsWith('https://raw.githubusercontent.com/')) return new Response('', { status: 404 });
    return ai.fetch(input as string, init);
  }) as typeof globalThis.fetch;
  return { fetch, ai };
}

function seed() {
  const db = t.app.hive.db, now = Date.now();
  const row = (id: string, data: unknown) => db.insert(catalogs).values({ id, data: data as object, count: 1, added: [], seen: {}, fetchedAt: now, checkedAt: now }).run();
  row('extensions', [NOTES, PRICES]);
  row('skills', [{ id: 'acme/skills/tidy-notes', name: 'tidy-notes', description: 'Use when notes are messy and need a clean summary.', repo: 'acme/skills', path: 'skills/tidy-notes/SKILL.md', url: 'https://github.com/acme/skills/tree/HEAD/skills/tidy-notes' }]);
  row('plugins', [{ id: 'acme/market/tracker', name: 'tracker', description: 'Track issues from chat.', market: 'acme/market', src: { repo: 'acme/market', path: 'plugins/tracker', ref: 'HEAD' } }]);
}

describe('extensions', () => {
  it('says what each one does in its own words', () => {
    expect(plainLine('tool', 'Notes', NOTES.description)).toBe('Gives your AI searching and reading your team notes.');
    expect(plainLine('tool', 'Prices', 'Search store prices with dates.')).toBe('Searches store prices with dates.');
    expect(plainLine('skill', 'tidy-notes', 'Use when notes are messy.')).toBe('Steps in when notes are messy.');
    expect(tryAsking('skill', 'tidy-notes', 'notes')).toMatch(/^\/tidy-notes/);
    expect(pluginSource('a/m', './plugins/x')).toEqual({ repo: 'a/m', path: 'plugins/x', ref: 'HEAD' });
    expect(pluginSource('a/m', { source: 'git-subdir', url: 'https://github.com/o/r.git', path: 'p/q', ref: 'main' })).toEqual({ repo: 'o/r', path: 'p/q', ref: 'main' });
    expect(pluginSource('a/m', './../evil')).toBeUndefined();
  });

  it('installs tools, skills and plugins per person; keys go in the vault; tools need approval before agents get them', async () => {
    const f = fakes();
    t = await makeApp({}, { fetch: f.fetch });
    const { c } = await setupOwner(t);
    seed();
    const me = (await c.get('/api/auth/me')).json.user.id;
    const list = (await c.get('/api/extensions?kind=tool')).json;
    expect(list.items[0]).toMatchObject({ ref: 'io.github.acme/notes', openSource: true, touches: ['Runs on your computer', 'Needs a key'] });

    const ins = (await c.post('/api/extensions/install', { kind: 'tool', ref: NOTES.name, secrets: { NOTES_TOKEN: 'tok-123' } })).json.install;
    expect(ins.needs[0]).toMatchObject({ name: 'NOTES_TOKEN', set: true });
    expect(ins.servers[0]).toMatchObject({ how: 'computer', command: 'npx -y @acme/notes-mcp@1.2.0', status: 'unchecked' });
    // Sealed in the vault, never in the install.
    const v = t.app.hive.db.select().from(vaultItems).where(eq(vaultItems.name, `extension:${ins.id}`)).get()!;
    expect(v.sealed.toString()).not.toContain('tok-123');
    expect(JSON.stringify(t.app.hive.db.select().from(extensionInstalls).get())).not.toContain('tok-123');

    // Not approved yet: agents don't get it. Approved: they do, with the key filled in.
    expect(mcpFor(t.app.hive, me)).toEqual([]);
    expect((await c.post(`/api/extensions/${ins.id}/approve`, { server: 'notes' })).status).toBe(400);
    t.app.hive.db.insert(extensionApprovals).values({ installId: ins.id, userId: me, server: 'notes', hash: 'h1', tools: [{ name: 'search', description: '' }] }).run();
    await c.post(`/api/extensions/${ins.id}/approve`, { server: 'notes' });
    expect(mcpFor(t.app.hive, me)).toEqual([{ installId: ins.id, server: 'notes', approved: 'h1', stdio: { command: 'npx', args: ['-y', '@acme/notes-mcp@1.2.0'], env: [{ name: 'NOTES_TOKEN', value: 'tok-123' }] }, remote: undefined }]);
    // Tools changed: left out until approved again.
    expect(noteSessionTools(t.app.hive, me, [{ installId: ins.id, server: 'notes', hash: 'h2', ok: true }])).toEqual(['notes']);
    expect(mcpFor(t.app.hive, me)).toEqual([]);
    expect((await c.get('/api/extensions/installed')).json.installs[0].servers[0].status).toBe('changed');

    // A skill: /name in a chat follows its instructions.
    await c.post('/api/extensions/install', { kind: 'skill', ref: 'acme/skills/tidy-notes' });
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: '/tidy-notes we agreed to ship Friday, Bo writes docs' });
    const sent = f.ai.calls.filter((x) => x.body?.messages).pop()!;
    expect(JSON.stringify(sent.body.messages)).toContain('Decisions, Actions, Questions');

    // A plugin: its runnable server becomes a tool, its command a skill, the rest is listed as skipped.
    const pl = (await c.post('/api/extensions/install', { kind: 'plugin', ref: 'acme/market/tracker' })).json.install;
    expect(pl.servers.map((s: { name: string }) => s.name)).toEqual(['tracker']);
    expect(pl.skills.map((s: { name: string }) => s.name)).toEqual(['standup']);
    expect(pl.skipped.join(' ')).toMatch(/local: needs the plugin’s own files/);
    expect(pl.needs[0]).toMatchObject({ name: 'TRACKER_KEY', required: true });
    // The message box's / menu lists both: the skill and the plugin's command.
    const sk = (await c.get('/api/chat/skills')).json.skills;
    expect(sk.map((s: { name: string }) => s.name).sort()).toEqual(['standup', 'tidy-notes']);
  });

  it('shows each one’s picture through Hive: its own icon, else its GitHub owner’s, and nothing unsafe', async () => {
    resetIcons();
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const asked: string[] = [];
    const f = fakes();
    const fetch = (async (input: string | URL, init?: RequestInit) => {
      const u = String(input); asked.push(u);
      if (u === 'https://github.com/acme.png?size=96') return new Response(null, { status: 302, headers: { location: 'https://avatars.githubusercontent.com/u/1?v=4' } });
      if (u.startsWith('https://avatars.githubusercontent.com/')) return new Response(PNG, { headers: { 'content-type': 'image/png' } });
      if (u === 'https://prices.example/icon.svg') return new Response('<svg onload="alert(1)"/>', { headers: { 'content-type': 'image/svg+xml' } });
      return f.fetch(input, init);
    }) as typeof globalThis.fetch;
    t = await makeApp({}, { fetch });
    (t.app.hive as unknown as { lookup: (h: string) => Promise<string[]> }).lookup = async () => ['93.184.216.34'];
    const { c } = await setupOwner(t);
    seed();
    const db = t.app.hive.db;
    db.update(catalogs).set({ data: [NOTES, { ...PRICES, icon: 'https://prices.example/icon.svg' }] }).where(eq(catalogs.id, 'extensions')).run();
    const items = (await c.get('/api/extensions?kind=tool')).json.items;
    const notes = items.find((i: { ref: string }) => i.ref === NOTES.name);
    expect(notes.pic).toBe(`/api/extensions/icon?kind=tool&ref=${encodeURIComponent(NOTES.name)}`);
    expect(notes.icon).toBeUndefined();
    const r = await c.get(notes.pic);
    expect(r.status).toBe(200);
    expect(r.res.headers['content-type']).toBe('image/png');
    expect(r.res.rawPayload).toEqual(PNG);
    await c.get(notes.pic); // kept: not fetched again
    expect(asked.filter((u) => u.includes('avatars')).length).toBe(1);
    // An SVG that could run code is refused.
    expect((await c.get(`/api/extensions/icon?kind=tool&ref=${encodeURIComponent(PRICES.name)}`)).status).toBe(204);
    // Plugins and skills: their GitHub owner.
    expect((await c.get('/api/extensions?kind=plugin')).json.items[0].pic).toMatch(/kind=plugin/);
    expect((await c.get('/api/extensions/icon?kind=skill&ref=acme%2Fskills%2Ftidy-notes')).status).toBe(200);
    // Signed out: nothing.
    expect((await new (c.constructor as new (a: unknown) => typeof c)(t.app).get(notes.pic)).status).toBe(401);
    expect(githubOwner('https://github.com/orgs/x')).toBeNull();
    expect(githubOwner('https://gitlab.com/acme/x')).toBeNull();
  });

  it('admins block an extension or install it for everyone; members can’t', async () => {
    t = await makeApp({}, { fetch: fakes().fetch });
    const { c } = await setupOwner(t);
    seed();
    const mia = await invite(c, 'member', 'mia');
    expect((await mia.c.post('/api/extensions/install', { kind: 'tool', ref: PRICES.name, everyone: true })).status).toBe(403);
    const all = (await c.post('/api/extensions/install', { kind: 'tool', ref: PRICES.name, everyone: true })).json.install;
    const miaList = (await mia.c.get('/api/extensions/installed')).json.installs;
    expect(miaList[0]).toMatchObject({ id: all.id, everyone: true, mine: false });
    expect((await mia.c.del(`/api/extensions/${all.id}`)).status).toBe(403);
    expect((await mia.c.post('/api/extensions/install', { kind: 'tool', ref: PRICES.name })).status).toBe(400); // already there for everyone

    expect((await mia.c.req('PUT', '/api/admin/extensions/block', { kind: 'tool', ref: NOTES.name })).status).toBe(403);
    await c.req('PUT', '/api/admin/extensions/block', { kind: 'tool', ref: NOTES.name, reason: 'Sends notes outside' });
    expect((await mia.c.post('/api/extensions/install', { kind: 'tool', ref: NOTES.name })).status).toBe(403);
    expect((await mia.c.get('/api/extensions?kind=tool')).json.items.map((x: { ref: string }) => x.ref)).toEqual([PRICES.name]);
    expect((await c.get('/api/extensions?kind=tool')).json.items.find((x: { ref: string }) => x.ref === NOTES.name).blocked.reason).toBe('Sends notes outside');
  });

  it('updates by itself only when it is safe', async () => {
    t = await makeApp({}, { fetch: fakes().fetch });
    const { c } = await setupOwner(t);
    seed();
    const ins = (await c.post('/api/extensions/install', { kind: 'tool', ref: NOTES.name })).json.install;
    const set = (e: CatExtension) => t.app.hive.db.update(catalogs).set({ data: [e, PRICES] as object }).where(eq(catalogs.id, 'extensions')).run();
    // Same package, same keys: safe.
    set({ ...NOTES, version: '1.3.0', packages: [{ ...NOTES.packages[0]!, version: '1.3.0' }] });
    expect(updateTools(t.app.hive)).toEqual({ auto: 1, held: 0 });
    expect((await c.get('/api/extensions/installed')).json.installs[0]).toMatchObject({ version: '1.3.0', updateTo: null });
    // A new required key: waits for you.
    set({ ...NOTES, version: '2.0.0', packages: [{ ...NOTES.packages[0]!, version: '2.0.0', env: [...NOTES.packages[0]!.env, { name: 'NOTES_REGION', secret: false, required: true }] }] });
    expect(updateTools(t.app.hive)).toEqual({ auto: 0, held: 1 });
    expect((await c.get('/api/extensions/installed')).json.installs[0]).toMatchObject({ version: '1.3.0', updateTo: '2.0.0' });
    expect((await c.post(`/api/extensions/${ins.id}/update`)).json.install.version).toBe('2.0.0');
  });
});
