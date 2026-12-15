import { afterEach, describe, expect, it } from 'vitest';
import { setSetting } from '../src/lib/settings.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let fake: ReturnType<typeof fakeProviders>;
const start = async (o: Parameters<typeof fakeProviders>[0] = {}) => { fake = fakeProviders(o); t = await makeApp({}, { fetch: fake.fetch }); return setupOwner(t); };
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const addKey = async (c: any, provider: string, model: string) => { const e = (await c.post('/api/keyring', { provider, secret: GOOD })).json.entry; await c.patch(`/api/keyring/${e.id}`, { model }); return e; };
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));

describe('Chat', () => {
  it('answers with the free no-key model when nothing is connected, and titles the chat', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    const r = await c.post(`/api/chats/${chat.id}/send`, { text: 'Hello there, what can you do?' });
    expect(r.status).toBe(200);
    const ev = events(r);
    expect(ev[0].t).toBe('user');
    expect(ev.find((e) => e.t === 'source').source).toBe('Hive free');
    expect(ev.filter((e) => e.t === 'delta').map((e) => e.d).join('')).toBe('Hello from house');
    const done = ev.at(-1);
    expect(done.t).toBe('done');
    expect(done.chat.title).toBe('Hello there, what can you do?');
    expect(done.message.meta.source).toBe('Hive free');
    const got = (await c.get(`/api/chats/${chat.id}`)).json;
    expect(got.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    // The system prompt teaches the formats for slides, documents, charts, pictures and pages.
    const call = fake.calls.find((x) => x.url.includes('pollinations'))!;
    expect(call.body.stream).toBe(true);
    expect(call.body.messages[0].content).toContain('```slides');
  });

  it('Auto uses your free key first and moves on when it is out, saying so', async () => {
    const { c } = await start({ statusFor: { 'groq.com': 429 } });
    await addKey(c, 'groq', 'g-chat');
    await addKey(c, 'gemini', 'gm-flash');
    const src = (await c.get('/api/chat/sources')).json.sources;
    expect(src.map((s: any) => s.name.split(' ')[0])).toEqual(['Groq', 'Gemini', 'Hive']);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Make slides about bees', tool: 'slides' }));
    const done = ev.at(-1);
    expect(done.message.text).toBe('Hello from gm-flash');
    expect(done.message.meta.note).toMatch(/Groq is out for now, so Gemini/);
    const last = fake.calls.filter((x) => x.url.endsWith('/chat/completions')).at(-1)!;
    expect(last.body.messages.at(-1).content).toContain('```slides');
  });

  it('retry replaces the last answer; a picked source is used alone', async () => {
    const { c } = await start();
    const e = await addKey(c, 'groq', 'g-chat');
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: 'house' });
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { retry: true, source: e.id }));
    expect(ev.at(-1).message.text).toBe('Hello from g-chat');
    const msgs = (await c.get(`/api/chats/${chat.id}`)).json.messages;
    expect(msgs).toHaveLength(2);
  });

  it('says clearly when no AI can answer', async () => {
    const { c } = await start();
    setSetting(t.app.hive.db, 'chat.house', false);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi' }));
    expect(ev.at(-1)).toMatchObject({ t: 'error' });
    expect(ev.at(-1).message).toMatch(/Keyring/);
  });

  it('keeps chats private, and renames, pins and deletes', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    const { c: m } = await invite(c, 'member', 'maya');
    expect((await m.get(`/api/chats/${chat.id}`)).status).toBe(404);
    expect((await m.get('/api/chats')).json.chats).toHaveLength(0);
    expect((await c.patch(`/api/chats/${chat.id}`, { title: 'Bees', pinned: true })).json.chat).toMatchObject({ title: 'Bees', pinned: true });
    await c.del(`/api/chats/${chat.id}`);
    expect((await c.get('/api/chats')).json.chats).toHaveLength(0);
  });
});

describe('Previews', () => {
  it('serves a page you made in a sandbox, only to you', async () => {
    const { c } = await start();
    const { url } = (await c.post('/api/previews', { html: '<h1>Hi</h1><script>1</script>' })).json;
    const r = await c.get(url);
    expect(r.status).toBe(200);
    expect(r.res.body).toContain('<h1>Hi</h1>');
    expect(r.res.headers['content-security-policy']).toMatch(/^sandbox allow-scripts/);
    const { c: m } = await invite(c, 'member', 'maya');
    expect((await m.get(url)).status).toBe(404);
  });
});

describe('Chat, slice 2', () => {
  it('searches the web with your search key first and keeps the sources', async () => {
    const { c } = await start();
    const real = fake.fetch;
    const seen: string[] = [];
    t.app.hive.fetch = (async (u: any, i: any) => {
      const url = String(u); seen.push(url);
      if (url === 'https://api.tavily.com/search') return new Response(JSON.stringify({ results: [{ title: 'Waggle dance', url: 'https://example.org/waggle', content: 'Bees dance to share where food is.' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      return real(u, i);
    }) as typeof fetch;
    await c.post('/api/keyring', { provider: 'tavily', secret: GOOD });
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'How do bees share food spots?', web: true }));
    expect(ev.find((e) => e.t === 'sources').hits[0].url).toBe('https://example.org/waggle');
    expect(ev.at(-1).message.meta.sources[0].title).toBe('Waggle dance');
    const call = fake.calls.find((x) => x.url.includes('pollinations'))!;
    expect(call.body.messages[0].content).toContain('[1] Waggle dance');
    expect(seen.some((u) => u.includes('duckduckgo'))).toBe(false);
  });

  it('says so when no search works, and the answer still comes', async () => {
    const { c } = await start();
    const real = fake.fetch;
    t.app.hive.fetch = (async (u: any, i: any) => /duckduckgo|wikipedia/.test(String(u)) ? new Response('busy', { status: 429 }) : real(u, i)) as typeof fetch;
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'news today', web: true }));
    expect(ev.find((e) => e.t === 'sources').note).toMatch(/Couldn’t search/);
    expect(ev.at(-1).t).toBe('done');
  });

  it('remembers facts the AI marks, hides the tag, and you can delete them', async () => {
    const { c } = await start({ reply: '\n<remember>Studies at IIT</remember>' });
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'I study at IIT' }));
    const done = ev.at(-1);
    expect(done.message.text).toBe('Hello from house');
    expect(done.message.meta.memory).toEqual(['Studies at IIT']);
    const mem = (await c.get('/api/memory')).json;
    expect(mem.items.map((i: any) => i.text)).toEqual(['Studies at IIT']);
    // The next chat sees it.
    const chat2 = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat2.id}/send`, { text: 'hi' });
    expect(fake.calls.filter((x) => x.url.includes('pollinations')).at(-1)!.body.messages[0].content).toContain('- Studies at IIT');
    expect((await c.del(`/api/memory/${mem.items[0].id}`)).json.items).toHaveLength(0);
    expect((await c.patch('/api/memory', { on: false })).json.on).toBe(false);
  });

  it('finds chats by what was said, files them in folders, and lists what was made', async () => {
    const { c } = await start({ reply: '\n```chart\n{"type":"bar","title":"T","labels":["a"],"series":[{"name":"x","data":[1]}]}\n```' });
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'Tell me about pollination' });
    expect((await c.get('/api/chats?q=from%20house')).json.chats[0].snippet).toContain('from house');
    expect((await c.get('/api/chats?q=zzzz')).json.chats).toHaveLength(0);
    expect((await c.patch(`/api/chats/${chat.id}`, { folder: 'School' })).json.chat.folder).toBe('School');
    const lib = (await c.get('/api/library')).json.items;
    expect(lib).toHaveLength(1);
    expect(lib[0]).toMatchObject({ kind: 'chart', chatId: chat.id });
  });

  it('shares a chat read-only until you stop', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'hello', files: [{ name: 'secret.txt', text: 'private stuff' }] });
    const url = (await c.post(`/api/chats/${chat.id}/share`)).json.chat.shareUrl;
    const anon = new (await import('./helpers.js')).Client(t.app);
    const got = await anon.get(`/api/shared/${url.split('/').pop()}`);
    expect(got.status).toBe(200);
    expect(JSON.stringify(got.json)).not.toContain('private stuff');
    expect(got.json.messages[0].meta.files).toEqual(['secret.txt']);
    await c.del(`/api/chats/${chat.id}/share`);
    expect((await anon.get(`/api/shared/${url.split('/').pop()}`)).status).toBe(404);
  });
});
