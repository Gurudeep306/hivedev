import { afterEach, describe, expect, it } from 'vitest';
import { Client, invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';
import { nameFrom, planFor } from '../src/scout/helper.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());
const sys = (b: any) => String(b?.messages?.[0]?.content ?? '');
const start = async () => {
  const fake = fakeProviders({ respond: (b) => (sys(b).startsWith('You are the builder') ? 'Made it.\n\n=== FILE: index.html ===\n<h1>Hi</h1>\n=== END ===' : sys(b).startsWith('Split') ? '{"parts":["One","Two"]}' : undefined) });
  t = await makeApp({}, { fetch: fake.fetch });
  const { c } = await setupOwner(t);
  const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
  await c.patch(`/api/keyring/${e.id}`, { model: 'g-coder' });
  return { c, fake };
};

describe('Scout plans', () => {
  it('reads what you wrote into one plan, by rules', () => {
    expect(planFor('Explain this page').kind).toBe('explain');
    expect(planFor('what can I do here?').kind).toBe('explain');
    expect(planFor('How much of my limits have I used?').kind).toBe('limits');
    expect(planFor('which AIs can I use')).toMatchObject({ kind: 'limits' });
    expect(planFor('open settings')).toMatchObject({ kind: 'open', to: '/settings' });
    expect(planFor('take me to the models')).toMatchObject({ kind: 'open', to: '/models' });
    expect(planFor('Make me a landing page for my bakery')).toMatchObject({ kind: 'build', label: 'Landing page for my bakery' });
    expect(planFor('build a habit tracker app').kind).toBe('build');
    expect(planFor('Team up on a business plan for a café')).toMatchObject({ kind: 'teamup', text: 'Team up on a business plan for a café' });
    expect(planFor('compare answers from several AIs on solar panels').kind).toBe('teamup');
    expect(planFor('Why is the sky blue?')).toMatchObject({ kind: 'chat', text: 'Why is the sky blue?' });
    expect(planFor('show me how to cook rice').kind).toBe('chat'); // "show me" a thing, not a page
    expect(nameFrom('please create a portfolio site')).toBe('Portfolio site');
  });
});

describe('Scout does it after your OK, and undoes it', () => {
  it('starts a chat, a Team up and a project, logs each, and takes them back', async () => {
    const { c } = await start();
    expect((await c.post('/api/scout/plan', { text: 'Make a site for my bakery' })).json.plan.kind).toBe('build');

    const chat = (await c.post('/api/scout/do', { kind: 'chat', text: 'Why is the sky blue?' })).json;
    expect(chat.to).toMatch(/^\/c\/[\w-]+\?q=Why%20is%20the%20sky%20blue%3F&send=1$/);
    const chatId = chat.entry.link.split('/')[2];
    expect((await c.get(`/api/chats/${chatId}`)).status).toBe(200);

    const team = (await c.post('/api/scout/do', { kind: 'teamup', text: 'Plan a trip to Goa' })).json;
    const teamChat = team.to.split('/')[2];
    const tu = (await c.get('/api/teamups')).json.items[0];
    expect(tu).toMatchObject({ chatId: teamChat }); // step by step: it waits for your OK on the plan

    const build = (await c.post('/api/scout/do', { kind: 'build', text: 'Make me a landing page for my bakery' })).json;
    expect(build.to).toMatch(/^\/make\//);
    const bid = build.to.split('/')[2];
    expect((await c.get(`/api/builds/${bid}`)).json.build.name).toBe('Landing page for my bakery');

    const log = (await c.get('/api/scout/log')).json.log;
    expect(log.map((x: any) => x.kind)).toEqual(['build', 'teamup', 'chat']);
    expect(log.every((x: any) => x.canUndo)).toBe(true);

    for (const x of log) expect((await c.post(`/api/scout/log/${x.id}/undo`, {})).json.entry).toMatchObject({ undone: true, canUndo: false });
    expect((await c.get(`/api/chats/${chatId}`)).status).toBe(404);
    expect((await c.get(`/api/chats/${teamChat}`)).status).toBe(404);
    expect((await c.get(`/api/builds/${bid}`)).status).toBe(404);
    // Twice is fine: it's already undone.
    expect((await c.post(`/api/scout/log/${log[0].id}/undo`, {})).status).toBe(200);
  });

  it('keeps your log to you, and viewers can’t make it act', async () => {
    const { c } = await start();
    const mine = (await c.post('/api/scout/do', { kind: 'chat', text: 'hello there' })).json.entry;
    const { c: other } = await invite(c, 'member', 'mara');
    expect((await other.get('/api/scout/log')).json.log).toEqual([]);
    expect((await other.post(`/api/scout/log/${mine.id}/undo`, {})).status).toBe(404);
    const { c: viewer } = await invite(c, 'viewer', 'vic');
    expect((await viewer.post('/api/scout/do', { kind: 'chat', text: 'hello' })).status).toBe(403);
    expect((await new Client(t.app).post('/api/scout/plan', { text: 'hi' })).status).toBe(401);
  });
});
