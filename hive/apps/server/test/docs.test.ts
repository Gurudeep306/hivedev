import { afterEach, describe, expect, it } from 'vitest';
import { cut, search } from '../src/chat/docs.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let fake: ReturnType<typeof fakeProviders>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

// A 300-page "book": every page is filler except one that holds the fact asked about.
const book = Array.from({ length: 300 }, (_, i) => `[Page ${i + 1}]\n${i + 1 === 217
  ? 'The honey harvest in the northern valley reached 4,200 kilograms after the monsoon.'
  : `Chapter notes ${i + 1}. The committee met and reviewed general matters of procedure and schedule.`}`).join('\n\n');

describe('long documents in a chat', () => {
  it('cuts by page and finds the page that answers', () => {
    const parts = cut(book);
    expect(parts.length).toBe(300);
    expect(parts[0]!.p).toBe('p. 1');
    const got = search(parts, 'How much honey was harvested in the northern valley?', 3000);
    expect(got[0]!.p).toBe('p. 217');
    // No useful words: an even spread across the whole document, never just the start.
    const spread = search(parts, 'summarise this', 6000);
    expect(spread.at(-1)!.p).not.toBe('p. 4');
    // Text without page marks still gets numbered parts.
    expect(cut('word '.repeat(2000))[1]!.p).toBe('part 2');
  });

  it('keeps the document with the chat, searches it every turn and asks for page citations', async () => {
    fake = fakeProviders({}); t = await makeApp({}, { fetch: fake.fetch });
    const { c } = await setupOwner(t);
    const chat = (await c.post('/api/chats')).json.chat;
    const r = await c.post(`/api/chats/${chat.id}/send`, { text: 'What was the honey harvest in the northern valley?', docs: [{ name: 'report.pdf', text: book, pages: 300 }] });
    expect(r.status).toBe(200);
    const sys = () => fake.calls.filter((x) => x.url.includes('pollinations')).at(-1)!.body.messages[0].content as string;
    expect(sys()).toContain('[p. 217]');
    expect(sys()).toContain('4,200 kilograms');
    expect(sys()).toContain('cite it');
    expect(sys().length).toBeLessThan(60_000);
    // The message shows the file by name, not its text.
    const got = (await c.get(`/api/chats/${chat.id}`)).json;
    expect(got.messages[0].meta.files).toEqual(['report.pdf']);
    expect(got.messages[0].text).not.toContain('committee');
    // A later question in the same chat searches it again.
    await c.post(`/api/chats/${chat.id}/send`, { text: 'Which page talks about the committee schedule?' });
    expect(sys()).toContain('committee met');
    // Nobody else's chat can use it.
    const { c: m } = await invite(c, 'member', 'maya');
    expect((await m.post(`/api/chats/${chat.id}/send`, { text: 'honey harvest?' })).status).toBe(404);
  });
});
