import { afterEach, describe, expect, it } from 'vitest';
import { thinkSplitter } from '../src/chat/chat.js';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));
const split = (chunks: string[]) => {
  let a = '', th = '';
  const s = thinkSplitter((d) => { a += d; }, (d) => { th += d; });
  chunks.forEach(s.put); s.end();
  return { a, th };
};

describe('Thinking and steps', () => {
  it('splits a leading <think> block from the answer, even when tags arrive in pieces', () => {
    expect(split(['<thi', 'nk>Plan: add', ' them.</th', 'ink>\n\n2 + 2 = 4'])).toEqual({ a: '2 + 2 = 4', th: 'Plan: add them.' });
    expect(split(['  <think>x</think>', 'y'])).toEqual({ a: 'y', th: 'x' });
    // A tag in the middle of an answer is just text.
    expect(split(['Use ', '<think>', ' tags'])).toEqual({ a: 'Use <think> tags', th: '' });
    expect(split(['<', 'b>bold</b>'])).toEqual({ a: '<b>bold</b>', th: '' });
    expect(split(['<thi'])).toEqual({ a: '<thi', th: '' });
  });

  it('streams the reasoning the provider sends, keeps it with the answer, and records the real steps', async () => {
    const fake = fakeProviders({ reasoning: 'The user greets me. A short hello fits.' });
    t = await makeApp({}, { fetch: fake.fetch });
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi' }));
    expect(ev.filter((e) => e.t === 'think').map((e) => e.d).join('')).toBe('The user greets me. A short hello fits.');
    expect(ev.filter((e) => e.t === 'delta').map((e) => e.d).join('')).toBe('Hello from house');
    // Thinking comes before the answer.
    expect(ev.findIndex((e) => e.t === 'think')).toBeLessThan(ev.findIndex((e) => e.t === 'delta'));
    const done = ev.at(-1);
    expect(done.message.text).toBe('Hello from house');
    expect(done.message.meta.thinking.text).toBe('The user greets me. A short hello fits.');
    expect(done.message.meta.thinking.ms).toBeGreaterThanOrEqual(0);
    expect(done.message.meta.steps.map((s: any) => s.k)).toEqual(['think', 'ask']);
    expect(ev.filter((e) => e.t === 'step').map((e) => e.step.k)).toEqual(['think', 'ask']);
  });

  it('keeps no thinking when the AI sends none, and lists a web search as a step', async () => {
    const fake = fakeProviders({});
    t = await makeApp({}, { fetch: fake.fetch });
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const done = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', web: true })).at(-1);
    expect(done.message.meta.thinking).toBeUndefined();
    expect(done.message.meta.steps[0].k).toBe('search');
    expect(done.message.meta.steps.at(-1)).toMatchObject({ k: 'ask', label: 'Hive free answered' });
  });
});
