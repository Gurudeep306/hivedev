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

  it('your chat preferences shape every answer and are yours alone', async () => {
    const { c } = await start();
    expect((await c.get('/api/chat/prefs')).json).toMatchObject({ source: 'auto', length: 'normal', web: false, send: 'enter' });
    const saved = (await c.req('PUT', '/api/chat/prefs', { length: 'short', language: 'Hindi', instructions: 'Call me Asha. Use metric units.', web: true, send: 'ctrl' })).json;
    expect(saved).toMatchObject({ length: 'short', language: 'Hindi', web: true, send: 'ctrl' });
    expect((await c.req('PUT', '/api/chat/prefs', { language: '<script>' })).status).toBe(400);
    expect((await c.req('PUT', '/api/chat/prefs', { length: 'huge' })).status).toBe(400);
    expect((await c.req('PUT', '/api/chat/prefs', { other: 1 })).status).toBe(400);
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'hi' });
    const sys = fake.calls.find((x) => x.url.includes('pollinations'))!.body.messages[0].content as string;
    expect(sys).toContain('Keep answers short');
    expect(sys).toContain('Answer in Hindi');
    expect(sys).toContain('Call me Asha. Use metric units.');
    const { c: m } = await invite(c, 'member', 'maya');
    expect((await m.get('/api/chat/prefs')).json.language).toBe('');
  });

  it('picks a big general chat model and moves to the next one when a model is refused', async () => {
    const { c } = await start({ models: ['whisper-large-v3-turbo', 'moonshotai/kimi-k2-instruct', 'llama-3.3-70b-versatile', 'openai/gpt-oss-120b'], refuseModel: { 'openai/gpt-oss-120b': 413 } });
    await c.post('/api/keyring', { provider: 'groq', secret: GOOD });
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi' }));
    expect(ev.at(-1).message.text).toBe('Hello from llama-3.3-70b-versatile');
    const asked = fake.calls.filter((x) => x.url.includes('groq.com') && x.url.endsWith('/chat/completions')).map((x) => x.body.model);
    expect(asked).toEqual(['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']);
    expect(fake.calls.find((x) => x.url.includes('groq.com') && x.body?.max_tokens)?.body.max_tokens).toBe(4096);
    // Next message goes straight to the model that works.
    await c.post(`/api/chats/${chat.id}/send`, { text: 'again' });
    expect(fake.calls.filter((x) => x.url.includes('groq.com') && x.url.endsWith('/chat/completions')).at(-1)!.body.model).toBe('llama-3.3-70b-versatile');
  });

  it('the model list says who made each model, what it can do, its limit and today’s use, and keeps your stars', async () => {
    const { c } = await start();
    await addKey(c, 'groq', 'meta-llama/llama-4-scout-17b-16e-instruct');
    const r = (await c.get('/api/chat/models')).json;
    const g = r.models.find((m: any) => m.provider === 'groq');
    expect(g).toMatchObject({ access: 'key', maker: 'Meta', sees: true, providerName: 'Groq', status: 'ok', star: false, today: { requests: 0, failed: 0 } });
    expect(g.strengths).toContain('pictures');
    const h = r.models.find((m: any) => m.provider === 'house');
    expect(h).toMatchObject({ id: 'house', access: 'house', maker: 'Hive free' });
    expect(r.next).toBe(g.id);
    expect((await c.req('PUT', '/api/chat/stars', { ids: [g.id, g.id] })).json.stars).toEqual([g.id]);
    expect((await c.get('/api/chat/models')).json.models.find((m: any) => m.id === g.id).star).toBe(true);
    expect((await c.req('PUT', '/api/chat/stars', { ids: 'x' })).status).toBe(400);
  });

  it('the picker lists every model on each key, and picking one answers with that model', async () => {
    const { c } = await start({ models: ['g-chat', 'g-big-70b', 'whisper-large'] });
    const e = await addKey(c, 'groq', 'g-chat');
    const r = (await c.get('/api/chat/models')).json;
    const mine = r.models.filter((m: any) => m.provider === 'groq');
    // The key's own model, then the others on it; speech models are left out.
    expect(mine.map((m: any) => m.model)).toEqual(['g-chat', 'g-big-70b']);
    expect(mine[1]).toMatchObject({ id: `${e.id}~g-big-70b`, of: e.id, free: true, locked: null, name: mine[0].name });
    expect(r.auto).toBe('best');
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: `${e.id}~g-big-70b` }));
    expect(ev.at(-1).message.text).toBe('Hello from g-big-70b');
    // A model the key doesn't offer is refused, not guessed.
    const bad = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: `${e.id}~made-up` }));
    expect(bad.at(-1)).toMatchObject({ t: 'error' });
    expect(fake.calls.some((x) => x.body?.model === 'made-up')).toBe(false);
    // Stars work for single models too.
    expect((await c.req('PUT', '/api/chat/stars', { ids: [`${e.id}~g-big-70b`] })).json.stars).toEqual([`${e.id}~g-big-70b`]);
  });

  it('paid models on a free-only key are listed but locked by the ₹0 guard, and never called', async () => {
    const { c } = await start();
    const e = await addKey(c, 'openrouter', 'meta/llama:free');
    const paid = (await c.get('/api/chat/models')).json.models.find((m: any) => m.model === 'paid/model');
    expect(paid).toMatchObject({ free: false, of: e.id });
    expect(paid.locked).toMatch(/paid model/);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: paid.id }));
    expect(ev.at(-1).t).toBe('error');
    expect(fake.calls.some((x) => x.url.endsWith('/chat/completions') && x.body?.model === 'paid/model')).toBe(false);
    expect((await c.req('PUT', '/api/chat/prefs', { auto: 'picks' })).json.auto).toBe('picks');
    expect((await c.req('PUT', '/api/chat/prefs', { auto: 'all' })).status).toBe(400);
  });

  it('Hive free is asked without a reply budget (its streaming refuses one)', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: 'house' }));
    expect(ev.at(-1).message.text).toBe('Hello from house');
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
    expect(done.message.meta.note).toMatch(/Groq is out for now.*, so Gemini/);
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
    expect(ev.at(-1).message).toMatch(/Your AIs/);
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
    expect(r.res.body).toContain('localStorage');
    const page = (await c.get((await c.post('/api/previews', { html: '<!doctype html><html><head><title>t</title></head></html>' })).json.url)).res.body;
    expect(page.startsWith('<!doctype html><html><head><script>')).toBe(true);
    expect(r.res.headers['content-security-policy']).toMatch(/^sandbox allow-scripts/);
    const csp = String(r.res.headers['content-security-policy']);
    expect(csp).not.toMatch(/allow-same-origin|allow-forms|allow-popups|allow-top-navigation/);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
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

  it('branches: asking again or editing keeps the old path, and you can switch back', async () => {
    const { c } = await start({ respond: (b) => `answer to ${b.messages.at(-1).content.split('\n')[0]}` });
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'one' });
    await c.post(`/api/chats/${chat.id}/send`, { text: 'two' });
    // Ask again: the old answer becomes a branch.
    await c.post(`/api/chats/${chat.id}/send`, { text: '', retry: true });
    let br = (await c.get(`/api/chats/${chat.id}/branches`)).json.branches;
    expect(br).toHaveLength(1);
    expect(br[0]).toMatchObject({ count: 1, first: { role: 'assistant' } });
    // Edit "two": it and its answer become a branch; the new text is sent as usual.
    const msgs = (await c.get(`/api/chats/${chat.id}`)).json.messages;
    const two = msgs.find((m: any) => m.text === 'two');
    const f = (await c.post(`/api/chats/${chat.id}/messages/${two.id}/fork`)).json;
    expect(f.messages.map((m: any) => m.text)).toEqual(['one', 'answer to one']);
    await c.post(`/api/chats/${chat.id}/send`, { text: 'three' });
    br = (await c.get(`/api/chats/${chat.id}/branches`)).json.branches;
    const old = br.find((b: any) => b.first?.text === 'two');
    expect(old.count).toBe(2);
    // Switch back: "two" returns, "three" is set aside.
    const sw = (await c.post(`/api/chats/${chat.id}/branches/${old.id}/switch`)).json;
    expect(sw.messages.map((m: any) => m.text).slice(0, 3)).toEqual(['one', 'answer to one', 'two']);
    expect(sw.branches.some((b: any) => b.first?.text === 'three')).toBe(true);
    expect((await c.post(`/api/chats/${chat.id}/branches/br_nope/switch`)).status).toBe(404);
    // Someone else can't see or switch them.
    const other = await invite(c, 'member', 'mara');
    expect((await other.c.get(`/api/chats/${chat.id}/branches`)).status).toBe(404);
  });

  it('project memory: notes on a folder reach every chat in it, and only those', async () => {
    const { c } = await start();
    // A folder needs a chat in it before it has notes.
    expect((await c.req('PUT', '/api/chat/folders/Thesis/notes', { text: 'x' })).status).toBe(404);
    const inside = (await c.post('/api/chats')).json.chat;
    await c.patch(`/api/chats/${inside.id}`, { folder: 'Thesis' });
    expect((await c.req('PUT', '/api/chat/folders/Thesis/notes', { text: 'Topic: bee navigation. Cite in APA.' })).json.text).toMatch(/APA/);
    expect((await c.get('/api/chat/folders/thesis/notes')).json.text).toMatch(/APA/);
    await c.post(`/api/chats/${inside.id}/send`, { text: 'hi' });
    expect(fake.calls.at(-1)!.body.messages[0].content).toContain('Cite in APA');
    const outside = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${outside.id}/send`, { text: 'hi' });
    expect(fake.calls.at(-1)!.body.messages[0].content).not.toContain('Cite in APA');
    expect((await c.req('PUT', '/api/chat/folders/Thesis/notes', { text: 'x'.repeat(8001) })).status).toBe(400);
  });

  it('a share link can expire and can need a password', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'hello' });
    const r = (await c.post(`/api/chats/${chat.id}/share`, { days: 7, password: 'honeycomb' })).json.chat;
    expect(r).toMatchObject({ shared: true, shareLocked: true });
    expect(r.sharePassHash).toBeUndefined();
    expect(r.shareExpiresAt).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const tok = r.shareUrl.split('/').pop();
    const anon = new (await import('./helpers.js')).Client(t.app);
    expect((await anon.get(`/api/shared/${tok}`)).status).toBe(401);
    expect((await anon.req('GET', `/api/shared/${tok}`, undefined, { 'x-share-password': 'wrong' })).status).toBe(401);
    const ok = await anon.req('GET', `/api/shared/${tok}`, undefined, { 'x-share-password': 'honeycomb' });
    expect(ok.status).toBe(200);
    expect(ok.json.messages.length).toBe(2);
    // Taking the password off and letting it expire: the link stops working, with a clear reason.
    await c.post(`/api/chats/${chat.id}/share`, { password: null });
    expect((await anon.get(`/api/shared/${tok}`)).status).toBe(200);
    const { chats } = await import('../src/db/schema.js');
    const { eq } = await import('drizzle-orm');
    t.app.hive.db.update(chats).set({ shareExpiresAt: Date.now() - 1 }).where(eq(chats.id, chat.id)).run();
    const gone = await anon.get(`/api/shared/${tok}`);
    expect(gone.status).toBe(404);
    expect(gone.json.message ?? gone.json.error?.message ?? JSON.stringify(gone.json)).toMatch(/expired/);
    expect((await c.post(`/api/chats/${chat.id}/share`, { days: 3 })).status).toBe(400);
  });
});

describe('Chat tricks', () => {
  const sys = (b: any) => String(b?.messages?.[0]?.content ?? '');
  it('asks every AI at once as vote cards, and the one you pick becomes the answer', async () => {
    const { c } = await start();
    await addKey(c, 'groq', 'g-chat');
    await addKey(c, 'gemini', 'gm-flash');
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Name a good first pet', mode: 'all' }));
    expect(ev.find((e) => e.t === 'cands').list.map((x: any) => x.source.split(' ')[0])).toEqual(['Groq', 'Gemini', 'Hive']);
    expect(ev.filter((e) => e.t === 'cdone')).toHaveLength(3);
    const done = ev.at(-1);
    expect(done.message.meta.mode).toBe('all');
    expect(done.message.meta.candidates.map((x: any) => x.text)).toEqual(['Hello from g-chat', 'Hello from gm-flash', 'Hello from house']);
    expect(done.message.text).toBe('Hello from g-chat');
    const p = await c.post(`/api/chats/${chat.id}/messages/${done.message.id}/pick`, { index: 1 });
    expect(p.json.message).toMatchObject({ text: 'Hello from gm-flash', meta: { picked: 1, source: expect.stringMatching(/^Gemini/) } });
    expect((await c.post(`/api/chats/${chat.id}/messages/${done.message.id}/pick`, { index: 7 })).status).toBe(404);
  });

  it('gets a second opinion for facts, code and maths, and shows a disagreement', async () => {
    const { c } = await start({ respond: (b) => sys(b).startsWith('You check') ? 'DISAGREE\nIt is 1947, not 1950.' : undefined });
    await addKey(c, 'groq', 'g-chat');
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'What year did India become independent?' }));
    expect(ev.find((e) => e.t === 'checking').source).toBe('Hive free');
    expect(ev.at(-1).message.meta.check).toEqual({ source: 'Hive free', agree: false, note: 'It is 1947, not 1950.' });
    // Small talk isn't checked.
    const ev2 = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Thanks, that was lovely!' }));
    expect(ev2.some((e) => e.t === 'checking')).toBe(false);
  });

  it('sends a big job to the swarm: parts written at once by different AIs, then put together', async () => {
    const { c } = await start({ respond: (b) => {
      const s = sys(b);
      if (s.startsWith('Split')) return '{"parts":["Market and customers","Costs and pricing","Launch steps"]}';
      if (s.startsWith('You are one bee')) return `Part about ${String(b.messages[1].content).split('Your part: ')[1]}`;
      if (String(b.messages.at(-1).content).includes('Your bees already wrote')) return '# Bakery plan\nAll parts together.';
      return undefined;
    } });
    await addKey(c, 'groq', 'g-chat');
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Write a complete business plan for a small bakery in Pune' }));
    const last = ev.filter((e) => e.t === 'swarm').at(-1);
    expect(last.tasks.map((x: any) => x.state)).toEqual(['done', 'done', 'done']);
    expect(new Set(last.tasks.map((x: any) => x.source.split(' ')[0]))).toEqual(new Set(['Groq', 'Hive']));
    const done = ev.at(-1);
    expect(done.message.text).toBe('# Bakery plan\nAll parts together.');
    expect(done.message.meta).toMatchObject({ mode: 'swarm', swarm: [{ title: 'Market and customers', state: 'done' }, { state: 'done' }, { state: 'done' }] });
    const merge = fake.calls.filter((x) => x.body?.stream && String(x.body.messages.at(-1).content).includes('Your bees already wrote')).at(-1)!;
    expect(merge.body.messages.at(-1).content).toContain('Part about Costs and pricing');
  });

  it('the radar lists every AI in Auto order with what is left', async () => {
    const { c } = await start();
    const g = await addKey(c, 'groq', 'g-chat');
    await c.post(`/api/keyring/${g.id}/try`, { model: 'g-chat', prompt: 'ok' });
    const r = (await c.get('/api/chat/radar')).json;
    expect(r.sources.map((s: any) => s.name.split(' ')[0])).toEqual(['Groq', 'Hive']);
    expect(r.sources[0]).toMatchObject({ free: true, today: { requests: expect.any(Number) } });
    expect(r.sources[0].left).toBeGreaterThan(90);
    expect(r.sources[1]).toMatchObject({ house: true, left: null });
    expect(r.next).toBe(g.id);
  });
});

describe('Canvas and saved edits', () => {
  it('teaches the canvas format, and your edits to something Scout made are saved into the answer', async () => {
    const DOC = 'Here.\n\n```doc\n# Notes\nOld text\n```\n\n```canvas\n{"type":"mindmap","title":"ML","root":{"text":"ML"}}\n```\nDone.';
    const { c } = await start({ respond: (b) => (b.messages?.[0]?.content?.startsWith('You are Scout') ? DOC : undefined) });
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Make a mind map of ML', tool: 'canvas' }));
    const call = fake.calls.find((x) => x.url.includes('pollinations'))!;
    expect(call.body.messages[0].content).toContain('```canvas');
    expect(call.body.messages.at(-1).content).toContain('one ```canvas block');
    const mid = ev.at(-1).message.id;
    const r = await c.patch(`/api/chats/${chat.id}/messages/${mid}/artifact`, { index: 1, body: '{"type":"mindmap","title":"ML","root":{"text":"Machine learning","children":[{"text":"Data"}]}}' });
    expect(r.json.message.text).toContain('```canvas\n{"type":"mindmap","title":"ML","root":{"text":"Machine learning"');
    expect(r.json.message.text).toContain('```doc\n# Notes\nOld text\n```');
    expect(r.json.message.text.endsWith('Done.')).toBe(true);
    expect(r.json.message.meta.edited).toBe(true);
    // A fence inside your text can't break out of the block.
    const r2 = await c.patch(`/api/chats/${chat.id}/messages/${mid}/artifact`, { index: 0, body: '# Notes\n```\nsneaky' });
    expect(r2.json.message.text.match(/^```/gm)).toHaveLength(4);
    expect((await c.patch(`/api/chats/${chat.id}/messages/${mid}/artifact`, { index: 5, body: 'x' })).status).toBe(404);
    expect((await c.get('/api/library')).json.items.map((i: any) => i.kind)).toEqual(['doc', 'canvas']);
  });
});
