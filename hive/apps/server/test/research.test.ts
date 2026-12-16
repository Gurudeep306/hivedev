import { afterEach, describe, expect, it } from 'vitest';
import { merge, quotes, readQueries } from '../src/chat/research.js';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));

const PAGES: Record<string, string> = {
  'https://bees.example/hex': '<html><title>Why hexagons</title><body><p>Hexagons tile a plane with no gaps. A hexagonal comb uses the least wax for the most storage space, which is why bees build hexagon cells. Workers start with round cells that settle into hexagons as the warm wax flows.</p></body></html>',
  'https://science.example/wax': '<html><title>Wax and heat</title><body><p>Beeswax softens near 40 degrees. Warm wax pulls round cells into hexagons through surface tension, so the shape forms partly by physics.</p></body></html>',
};
const ddg = (q: string) => {
  const r = (url: string, title: string, snip: string) => `<tr><td><a rel="nofollow" href="${url}" class='result-link'>${title}</a></td></tr><tr><td class='result-snippet'>${snip}</td></tr>`;
  const rows = /heat/i.test(q)
    ? r('https://science.example/wax', 'Wax and heat', 'Warm wax pulls round cells into hexagons.') + r('https://bees.example/hex', 'Why hexagons', 'Hexagons tile a plane.')
    : r('https://bees.example/hex', 'Why hexagons', 'Hexagons tile a plane with no gaps.');
  return new Response(`<table>${rows}</table>`, { status: 200, headers: { 'content-type': 'text/html' } });
};

function world() {
  const asked: string[] = [];
  const fake = fakeProviders({
    respond: (body) => {
      const sys = String(body.messages?.[0]?.content ?? '');
      if (sys.startsWith('You plan web research')) return 'hexagon honeycomb wax efficiency\n2. beeswax heat cell shape\n- hexagon honeycomb wax efficiency';
      if (sys.startsWith('You review web research')) return 'NONE';
      if (sys.includes('Web research (done just now')) return 'Bees build hexagons because a hexagonal comb uses the least wax for the most storage space [1]. Warm wax also pulls round cells into hexagons [2].';
      return undefined;
    },
  });
  const fetchFn = (async (u: RequestInfo | URL, i?: RequestInit) => {
    const url = String(u);
    if (url.startsWith('https://lite.duckduckgo.com/')) { const q = decodeURIComponent(new URL(url).searchParams.get('q') ?? ''); asked.push(q); return ddg(q); }
    if (PAGES[url]) return new Response(PAGES[url], { status: 200, headers: { 'content-type': 'text/html' } });
    if (url.startsWith('https://icons.duckduckgo.com/ip3/bees.example.ico')) return new Response(new Uint8Array([0, 0, 1, 0]), { status: 200, headers: { 'content-type': 'image/x-icon' } });
    if (url.startsWith('https://icons.duckduckgo.com/')) return new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return fake.fetch(u, i);
  }) as typeof fetch;
  return { fake, fetch: fetchFn, asked };
}

describe('Research', () => {
  it('reads queries, merges results and finds real quotes', () => {
    expect(readQueries('1. bees hexagon\n- "bees hexagon"\nHere are queries:\nwax heat', 3)).toEqual(['bees hexagon', 'wax heat']);
    const m = merge([[{ title: 'A', url: 'https://a.example/x', snippet: '' }, { title: 'B', url: 'https://b.example/', snippet: '' }], [{ title: 'B', url: 'https://www.b.example', snippet: 'longer' }]]);
    expect(m[0]!.title).toBe('B');
    expect(m).toHaveLength(2);
    const q = quotes('Comb saves wax for the most storage [1]. Unrelated claim [2].', [
      { title: 'x', url: 'u', snippet: '', text: 'Intro words here that say nothing useful at all. A hexagonal comb uses the least wax for the most storage space overall.' },
      { title: 'y', url: 'v', snippet: 'Nothing matches here in this short source text at all.' },
    ]);
    expect(q[0]).toBe('A hexagonal comb uses the least wax for the most storage space overall.');
    expect(q[1]).toBeUndefined();
  });

  it('standard research plans searches, reads the best pages, cites them and keeps the line each source supported', async () => {
    const w = world();
    t = await makeApp({}, { fetch: w.fetch });
    (t.app.hive as any).lookup = async () => ['93.184.216.34'];
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Why do bees build hexagon cells?', research: 'standard' }));
    expect(w.asked).toEqual(['hexagon honeycomb wax efficiency', 'beeswax heat cell shape']);
    const steps = ev.filter((e) => e.t === 'step').map((e) => e.step);
    expect(steps.map((s: any) => s.k)).toEqual(['plan', 'search', 'search', 'read', 'ask']);
    expect(steps[0].label).toContain('“hexagon honeycomb wax efficiency”');
    expect(steps[3].label).toMatch(/^Read 2 of 2 pages/);
    // The writer got the read pages, numbered.
    const sys = w.fake.calls.filter((x) => x.url.includes('pollinations')).map((x) => String(x.body.messages[0].content)).find((s) => s.includes('Web research (done just now'))!;
    expect(sys).toContain('[1] Why hexagons — https://bees.example/hex (page read)');
    expect(sys).toContain('least wax for the most storage space');
    const done = ev.at(-1).message;
    expect(done.meta.research).toBe('standard');
    expect(done.meta.sources.map((s: any) => s.url)).toEqual(['https://bees.example/hex', 'https://science.example/wax']);
    expect(done.meta.sources[0].quote).toContain('A hexagonal comb uses the least wax for the most storage space');
    expect(done.meta.sources[1].quote).toContain('Warm wax pulls round cells into hexagons');
    const user = ev[0].message;
    expect(user.meta).toMatchObject({ web: true, research: 'standard' });
  });

  it('serves a site logo only for a real host name, through the icon service', async () => {
    const w = world();
    t = await makeApp({}, { fetch: w.fetch });
    const { c } = await setupOwner(t);
    const ok = await c.get('/api/favicon?host=bees.example');
    expect(ok.status).toBe(200);
    const none = await c.get('/api/favicon?host=science.example');
    expect(none.status).toBe(200);
    expect(none.res.headers['content-type']).toContain('image/svg+xml');
    expect(none.res.body).toContain('>S</text>');
    expect((await c.get('/api/favicon?host=127.0.0.1')).status).toBe(404);
    expect((await c.get('/api/favicon?host=a/../b')).status).toBe(404);
  });
});
