import { afterEach, describe, expect, it } from 'vitest';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';
import { cleanTeam, readPick, votersFor } from '../src/chat/teamup.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());
let fake: ReturnType<typeof fakeProviders>;
const sys = (b: any) => String(b?.messages?.[0]?.content ?? '');
const last = (b: any) => String(b?.messages?.at(-1)?.content ?? '');
const respond = (b: any) => {
  const s = sys(b);
  if (s.startsWith('Split')) return '{"parts":["Market and customers","Costs and pricing"]}';
  if (s.startsWith('You are one bee')) return `${last(b).split('Your part: ')[1]} by ${b.model}${b.model === 'g-chat' ? ' with numbers and detail' : ''}`;
  if (s.startsWith('You judge')) return '{"pick":2,"why":"Most complete."}';
  if (last(b).includes('Your team already wrote')) return '# Bakery plan\nAll parts together.';
  return undefined;
};
const start = async () => {
  fake = fakeProviders({ respond });
  t = await makeApp({}, { fetch: fake.fetch });
  const { c } = await setupOwner(t);
  for (const [p, m] of [['groq', 'g-chat'], ['cerebras', 'c-chat']]) {
    const e = (await c.post('/api/keyring', { provider: p, secret: GOOD })).json.entry;
    await c.patch(`/api/keyring/${e.id}`, { model: m });
  }
  const chat = (await c.post('/api/chats')).json.chat;
  return { c, chat };
};
const until = async (c: any, id: string, states: string[]) => {
  for (let i = 0; i < 200; i++) {
    const tu = (await c.get(`/api/teamups/${id}`)).json.teamup;
    if (states.includes(tu.state)) return tu;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('Team up never got there');
};

describe('Team up', () => {
  it('reads a judge’s pick and sizes the team', () => {
    expect(readPick('Sure: {"pick":2,"why":"Best."}', 3)).toEqual({ pick: 1, why: 'Best.' });
    expect(readPick('{"pick":4}', 3)).toBeNull();
    expect(readPick('no', 3)).toBeNull();
    expect([votersFor(1), votersFor(2), votersFor(5)]).toEqual([1, 2, 3]);
  });

  it('runs it all: plans, three models write each part, a judge picks, one answer lands in the chat, and the Inbox hears', async () => {
    const { c, chat } = await start();
    const r = await c.post('/api/teamups', { chatId: chat.id, text: 'Write a business plan for a small bakery in Pune', how: 'all' });
    expect(r.status).toBe(200);
    const tu = await until(c, r.json.teamup.id, ['done', 'failed']);
    expect(tu.state).toBe('done');
    expect(tu.parts.map((p: any) => p.title)).toEqual(['Market and customers', 'Costs and pricing']);
    for (const p of tu.parts) {
      expect(p.cands).toHaveLength(3);
      expect(new Set(p.cands.map((x: any) => x.source.split(' ')[0])).size).toBe(3);
      expect(p).toMatchObject({ state: 'done', pick: 1, by: 'judge', judge: { why: 'Most complete.' } });
    }
    const msgs = (await c.get(`/api/chats/${chat.id}`)).json.messages;
    expect(msgs.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    expect(msgs[1]).toMatchObject({ text: '# Bakery plan\nAll parts together.', meta: { mode: 'teamup', teamup: tu.id } });
    const merge = fake.calls.filter((x) => last(x.body).includes('Your team already wrote')).at(-1)!;
    expect(last(merge.body)).toContain('Costs and pricing by');
    const inbox = (await c.get('/api/inbox')).json;
    expect(JSON.stringify(inbox)).toContain('Your Team up is done');
    // Your own leaderboard counts the votes.
    const board = (await c.get('/api/teamups/board')).json.models;
    expect(board.reduce((n: number, m: any) => n + m.votes, 0)).toBe(6);
    expect(board.reduce((n: number, m: any) => n + m.wins, 0)).toBe(2);
    // You change a pick: the answer in the chat is merged again, not added twice.
    await c.post(`/api/teamups/${tu.id}/pick`, { part: 0, cand: 0 });
    const again = await until(c, tu.id, ['done']);
    expect(again.parts[0]).toMatchObject({ pick: 0, by: 'you' });
    expect((await c.get(`/api/chats/${chat.id}`)).json.messages).toHaveLength(2);
    expect((await c.get('/api/teamups')).json.items[0]).toMatchObject({ id: tu.id, parts: 2, state: 'done' });
  });

  it('step by step: waits for your OK on the plan (which you can edit) and before the merge; you can try a part again', async () => {
    const { c, chat } = await start();
    const id = (await c.post('/api/teamups', { chatId: chat.id, text: 'Write a business plan for a bakery', how: 'step' })).json.teamup.id;
    await until(c, id, ['plan']);
    expect((await c.post(`/api/teamups/${id}/pick`, { part: 0, cand: 0 })).status).toBeGreaterThanOrEqual(400);
    await c.post(`/api/teamups/${id}/approve`, { parts: ['Menu', 'Prices', 'Launch'] });
    const rv = await until(c, id, ['review']);
    expect(rv.parts.map((p: any) => p.title)).toEqual(['Menu', 'Prices', 'Launch']);
    expect((await c.get(`/api/chats/${chat.id}`)).json.messages).toHaveLength(1);
    await c.post(`/api/teamups/${id}/retry`, { part: 2 });
    await until(c, id, ['review']);
    await c.post(`/api/teamups/${id}/approve`, {});
    await until(c, id, ['done']);
    expect((await c.get(`/api/chats/${chat.id}`)).json.messages).toHaveLength(2);
  });

  it('a recipe skips the planner; stop ends it; someone else can’t see it', async () => {
    const { c, chat } = await start();
    const rec = (await c.post('/api/teamups/recipes', { name: 'Business plan', parts: ['Market', 'Money'] })).json.recipe;
    expect((await c.get('/api/teamups/recipes')).json.recipes[0].id).toBe(rec.id);
    const id = (await c.post('/api/teamups', { chatId: chat.id, text: 'A plan for a tea stall', how: 'step', parts: rec.parts })).json.teamup.id;
    const tu = await until(c, id, ['plan']);
    expect(tu.parts.map((p: any) => p.title)).toEqual(['Market', 'Money']);
    expect(fake.calls.some((x) => sys(x.body).startsWith('Split'))).toBe(false);
    expect((await c.post(`/api/teamups/${id}/stop`)).json.teamup.state).toBe('stopped');
    expect((await c.del(`/api/teamups/recipes/${rec.id}`)).status).toBe(200);
  });
  it('you pick the team: your writers write every part with their angle, your judge picks and your editor merges', async () => {
    const { c, chat } = await start();
    const src = (await c.get('/api/chat/sources')).json.sources;
    const g = src.find((x: any) => x.model === 'g-chat').id, cc = src.find((x: any) => x.model === 'c-chat').id;
    const team = [{ id: g, role: 'writer', focus: 'Be the skeptic' }, { id: cc, role: 'writer' }, { id: cc, role: 'judge' }, { id: g, role: 'editor' }];
    const id = (await c.post('/api/teamups', { chatId: chat.id, text: 'Write a business plan for a bakery', how: 'all', team })).json.teamup.id;
    const tu = await until(c, id, ['done', 'failed']);
    expect(tu.state).toBe('done');
    expect(tu.team).toHaveLength(4);
    for (const p of tu.parts) {
      expect(p.cands.map((x: any) => x.model)).toEqual(['g-chat', 'c-chat']);
      expect(p.cands[0].role).toBe('Be the skeptic');
      expect(p.judge.model).toBe('c-chat');
    }
    const bees = fake.calls.filter((x) => sys(x.body).startsWith('You are one bee'));
    expect(bees.filter((x) => last(x.body).includes('Your angle on this team: Be the skeptic')).every((x) => x.body.model === 'g-chat')).toBe(true);
    expect(fake.calls.filter((x) => last(x.body).includes('Your team already wrote')).at(-1)!.body.model).toBe('g-chat');
    expect(tu.merge).toMatchObject({ model: 'g-chat' });
    expect(tu.merge.text).toBeUndefined();
    // A bad team is cleaned: unknown roles, a second judge and a fifth writer are dropped.
    expect(cleanTeam([{ id: 'a', role: 'judge' }, { id: 'b', role: 'judge' }, ...['1', '2', '3', '4', '5'].map((id) => ({ id, role: 'writer' as const })), { id: 'x', role: 'boss' as never }])!.map((m) => m.id)).toEqual(['a', '1', '2', '3', '4']);
    expect(cleanTeam([])).toBeNull();
  });
});
