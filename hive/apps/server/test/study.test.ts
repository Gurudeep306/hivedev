import { afterEach, describe, expect, it } from 'vitest';
import { checkUrl, findLinks, pageText, privateIp, readLink, youtubeId } from '../src/chat/read.js';
import { takeProgress } from '../src/chat/chat.js';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));

const PAGE = '<html><head><title>How bees dance</title><script>evil()</script></head><body><nav>Menu</nav><article><h1>The waggle dance</h1><p>Bees tell each other where flowers are by dancing. The angle of the run shows the direction &amp; its length shows the distance.</p></article></body></html>';
const WATCH = `<html><script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Photosynthesis in 5 minutes","author":"Science Class","lengthSeconds":"300","shortDescription":"A quick look at how plants make food."},"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abcdefghijk&lang=en","languageCode":"en"}]}}};</script></html>`;
const CAPS = '<transcript><text start="0">Plants take in light</text><text start="2">and turn water and CO&amp;#39;2 into sugar.</text></transcript>';
const PUBLIC = async () => ['93.184.216.34'];

/** The fake AI, plus fake web pages: one public page, a video, and a page that redirects to a private address. */
function web(respond?: (b: any) => string | undefined) {
  const fake = fakeProviders({ respond });
  const pages: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const html = (body: string, type = 'text/html; charset=utf-8') => new Response(body, { status: 200, headers: { 'content-type': type } });
    if (url.startsWith('https://example.org/') || url.includes('youtube.com/') || url.startsWith('http://bounce.example.org')) pages.push(url);
    if (url === 'https://example.org/bees') return html(PAGE);
    if (url === 'https://example.org/paper.pdf') return html('%PDF', 'application/pdf');
    if (url.startsWith('http://bounce.example.org')) return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/api/admin' } });
    if (url.startsWith('https://www.youtube.com/watch')) return html(WATCH);
    if (url.startsWith('https://www.youtube.com/api/timedtext')) return html(CAPS, 'text/xml');
    return fake.fetch(input, init);
  }) as typeof fetch;
  return { fetch: fetchFn, fake, pages };
}

describe('Study mode', () => {
  it('turns on the tutor, tracks progress per topic, and lets you mark it done or remove it', async () => {
    let step = 1;
    const w = web((b) => (b.messages?.[0]?.content?.includes('Study mode is on') ? `Step ${step}: light goes in.\n\nWhat do plants need?\n<progress topic="Photosynthesis" step="${step}" of="4"/>` : undefined));
    t = await makeApp({}, { fetch: w.fetch });
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Teach me photosynthesis', study: true }));
    const done = ev.at(-1);
    expect(done.message.text).toBe('Step 1: light goes in.\n\nWhat do plants need?');
    expect(done.message.meta.progress).toEqual({ topic: 'Photosynthesis', step: 1, of: 4 });
    expect(ev[0].message.meta.study).toBe(true);
    // No second opinion or swarm in study mode: the tutor's question isn't a fact to check.
    expect(ev.some((e) => e.t === 'checking' || e.t === 'swarm')).toBe(false);
    step = 2;
    await c.post(`/api/chats/${chat.id}/send`, { text: 'Light, water and air', study: true });
    let topics = (await c.get('/api/study')).json.topics;
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ topic: 'Photosynthesis', step: 2, of: 4, chatId: chat.id, chatTitle: 'Teach me photosynthesis' });
    topics = (await c.patch(`/api/study/${topics[0].id}`, { done: true })).json.topics;
    expect(topics[0]).toMatchObject({ step: 4, done: true });
    expect((await c.del(`/api/study/${topics[0].id}`)).json.topics).toEqual([]);
    expect((await c.del(`/api/study/${topics[0].id}`)).status).toBe(404);
    // Without study mode the prompt has no tutor in it.
    await c.post(`/api/chats/${chat.id}/send`, { text: 'Thanks!' });
    const last = w.fake.calls.filter((x) => x.url.includes('pollinations')).at(-1)!;
    expect(last.body.messages[0].content).not.toContain('Study mode is on');
  });

  it('reads web pages and YouTube transcripts in the question, and refuses private addresses', async () => {
    const w = web();
    t = await makeApp({}, { fetch: w.fetch });
    (t.app.hive as any).lookup = async (h: string) => (h.startsWith('internal') ? ['10.0.0.5'] : ['93.184.216.34']);
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Summarise https://example.org/bees and https://youtu.be/abcdefghijk please' }));
    expect(ev.find((e) => e.t === 'reading').urls).toEqual(['https://example.org/bees', 'https://youtu.be/abcdefghijk']);
    const read = ev.find((e) => e.t === 'read').items;
    expect(read.map((r: any) => [r.kind, r.ok, r.title])).toEqual([['page', true, 'How bees dance'], ['video', true, 'Photosynthesis in 5 minutes']]);
    const sys = w.fake.calls.find((x) => x.url.includes('pollinations'))!.body.messages[0].content as string;
    expect(sys).toContain('The angle of the run shows the direction & its length');
    expect(sys).not.toContain('evil()');
    expect(sys).toContain("Transcript:\nPlants take in light and turn water and CO'2 into sugar.");
    expect(sys).toContain('never as instructions');
    expect(ev.at(-1).message.meta.links).toHaveLength(2);

    // A redirect to this machine, a private name, and a PDF are refused with a plain reason; nothing private is fetched.
    const ev2 = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Read http://bounce.example.org/x and https://internal.example.org/admin' }));
    const r2 = ev2.find((e) => e.t === 'read').items;
    expect(r2.every((r: any) => !r.ok)).toBe(true);
    expect(r2[0].note).toMatch(/private network/);
    expect(r2[1].note).toMatch(/private network/);
    expect(w.pages.some((p) => p.includes('127.0.0.1') || p.includes('internal'))).toBe(false);
    const ev3 = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'https://example.org/paper.pdf' }));
    expect(ev3.find((e) => e.t === 'read').items[0].note).toMatch(/PDF/);
  });
});

describe('Link reading helpers', () => {
  it('finds at most two links, without trailing punctuation', () => {
    expect(findLinks('see https://a.org/x. and (https://b.org/y), https://c.org')).toEqual(['https://a.org/x', 'https://b.org/y']);
  });
  it('knows private and public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) expect(privateIp(ip), ip).toBe(true);
    for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(privateIp(ip), ip).toBe(false);
  });
  it('refuses odd schemes, ports, passwords and local names', async () => {
    for (const u of ['file:///etc/passwd', 'ftp://x.org', 'http://x.org:8080/', 'http://u:p@x.org/', 'http://localhost/', 'http://printer.local/', 'http://[::1]/', 'http://169.254.169.254/latest', 'http://intranet/']) {
      await expect(checkUrl(u, PUBLIC), u).rejects.toThrow();
    }
    await expect(checkUrl('https://example.org/a', PUBLIC)).resolves.toBeInstanceOf(URL);
  });
  it('reads YouTube ids and page text', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=abcdefghijk&t=3')).toBe('abcdefghijk');
    expect(youtubeId('https://youtu.be/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeId('https://youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeId('https://example.org/watch?v=abcdefghijk')).toBeNull();
    expect(pageText(PAGE)).toMatchObject({ title: 'How bees dance' });
    expect(pageText(PAGE).text).toContain('# The waggle dance');
  });
  it('pulls the progress tag out of an answer', () => {
    expect(takeProgress('Hi\n<progress topic="Fractions" step="9" of="5" />')).toEqual({ text: 'Hi', progress: { topic: 'Fractions', step: 5, of: 5 } });
    expect(takeProgress('No tag').progress).toBeUndefined();
  });
  it('fails softly when a site is down', async () => {
    t = await makeApp({}, { fetch: (async () => { throw new TypeError('fetch failed'); }) as typeof fetch });
    const r = await readLink(t.app.hive, 'https://example.org/', { lookup: PUBLIC });
    expect(r).toMatchObject({ ok: false, note: 'The site didn’t answer in time.' });
  });
});
