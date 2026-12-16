import { afterEach, describe, expect, it } from 'vitest';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let fake: ReturnType<typeof fakeProviders>;
const start = async () => { fake = fakeProviders(); t = await makeApp({}, { fetch: fake.fetch }); return setupOwner(t); };
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const addKey = async (c: any, provider: string, model: string) => { const e = (await c.post('/api/keyring', { provider, secret: GOOD })).json.entry; await c.patch(`/api/keyring/${e.id}`, { model }); return e; };
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));
// A 1×1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const last = () => fake.calls.filter((x) => x.url.endsWith('/chat/completions') || x.url.includes('pollinations')).at(-1)!;

describe('Chat pictures', () => {
  it('sends a picture to an AI that can see, saves it, and only its owner can open it', async () => {
    const { c } = await start();
    await addKey(c, 'groq', 'meta-llama/llama-4-scout-17b-16e-instruct');
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: '', images: [{ name: 'cat.png', mime: 'image/png', data: PNG }] }));
    const done = ev.at(-1);
    expect(done.t).toBe('done');
    expect(done.chat.title).toBe('A picture');
    const user = ev[0].message;
    expect(user.meta.images).toHaveLength(1);
    const parts = last().body.messages.at(-1).content;
    expect(parts[0]).toEqual({ type: 'text', text: 'What is in this picture?' });
    expect(parts[1].image_url.url).toBe(`data:image/png;base64,${PNG}`);
    expect(done.message.meta.blind).toBeUndefined();
    const pic = await c.get(`/api/chat-files/${user.meta.images[0].id}`);
    expect(pic.status).toBe(200);
    expect(pic.res.headers['content-type']).toBe('image/png');
    const { c: m } = await invite(c, 'member', 'maya');
    expect((await m.get(`/api/chat-files/${user.meta.images[0].id}`)).status).toBe(404);
  });

  it('Auto tries an AI that can see first; one that cannot gets the names and the answer says so', async () => {
    const { c } = await start();
    const blind = await addKey(c, 'groq', 'g-chat');
    await addKey(c, 'gemini', 'gemini-2.5-flash');
    const chat = (await c.post('/api/chats')).json.chat;
    let ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'What is this?', images: [{ name: 'a.png', mime: 'image/png', data: PNG }] }));
    expect(ev.find((e) => e.t === 'source').source).toMatch(/^Gemini/);
    // Picked by hand: a model that can't see gets a note instead of the picture.
    ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'And this?', source: blind.id, images: [{ name: 'b.png', mime: 'image/png', data: PNG }] }));
    const content = last().body.messages.at(-1).content;
    expect(typeof content).toBe('string');
    expect(content).toMatch(/You can't see pictures/);
    expect(ev.at(-1).message.meta.blind).toBe(true);
    // Older pictures are named in the history so the AI knows they were there.
    expect(last().body.messages.some((x: any) => typeof x.content === 'string' && x.content.includes('Pictures added here earlier: a.png'))).toBe(true);
  });

  it('drops files that are not the picture type they claim', async () => {
    const { c } = await start();
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'look', images: [{ name: 'x.png', mime: 'image/png', data: Buffer.from('<svg onload=alert(1)>').toString('base64') }] }));
    expect(ev[0].message.meta?.images).toBeUndefined();
    expect((await c.post(`/api/chats/${chat.id}/send`, { text: 'x', images: [{ name: 'x.svg', mime: 'image/svg+xml', data: PNG }] })).status).toBe(400);
  });
});
