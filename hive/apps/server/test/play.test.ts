import { afterEach, describe, expect, it } from 'vitest';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));

describe('Quiz and flashcards', () => {
  for (const [tool, fence] of [['quiz', '```quiz'], ['cards', '```cards']] as const) {
    it(`asks the AI for one ${fence} block and keeps the tool with the ask`, async () => {
      const fake = fakeProviders({});
      t = await makeApp({}, { fetch: fake.fetch });
      const { c } = await setupOwner(t);
      const chat = (await c.post('/api/chats')).json.chat;
      const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'Photosynthesis', tool }));
      expect(ev.at(-1).t).toBe('done');
      const body = fake.calls.filter((x) => x.url.includes('pollinations') && x.body?.messages).at(-1)!.body;
      expect(body.messages.at(-1).content).toContain(fence);
      expect(body.messages[0].content).toContain(fence);
      const msgs = (await c.get(`/api/chats/${chat.id}`)).json.messages;
      expect(msgs[0].meta.tool).toBe(tool);
    });
  }
});
