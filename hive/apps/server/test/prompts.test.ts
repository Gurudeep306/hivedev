import { afterEach, describe, expect, it } from 'vitest';
import { invite, makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

describe('Prompt library', () => {
  it('anyone can publish and use; admins hide; only the author or an admin deletes', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const mara = (await invite(c, 'member', 'mara')).c;
    const vic = (await invite(c, 'viewer', 'vic')).c;
    const p = (await mara.post('/api/prompts', { title: 'Viva practice', text: 'Ask me 5 viva questions on my project, one at a time.', tag: 'Study' })).json.prompt;
    expect(p).toMatchObject({ mine: true, uses: 0, hidden: false });
    expect((await vic.post('/api/prompts', { title: 'Nope', text: 'Viewers only read the library.' })).status).toBe(403);
    // Everyone sees and uses it.
    expect((await vic.get('/api/prompts')).json.prompts.map((x: any) => x.title)).toEqual(['Viva practice']);
    expect((await vic.post(`/api/prompts/${p.id}/use`)).json.text).toMatch(/viva questions/);
    expect((await c.get('/api/prompts?q=viva')).json.prompts[0].uses).toBe(1);
    expect((await c.get('/api/prompts?tag=Study')).json.tags).toEqual([{ tag: 'Study', n: 1 }]);
    // Others can't delete it; an admin can hide it: gone for others, still there for its author.
    expect((await vic.del(`/api/prompts/${p.id}`)).status).toBe(403);
    expect((await mara.post(`/api/prompts/${p.id}/hide`, { hidden: true })).status).toBe(403);
    expect((await c.post(`/api/prompts/${p.id}/hide`, { hidden: true })).status).toBe(200);
    expect((await vic.get('/api/prompts')).json.prompts).toEqual([]);
    expect((await vic.post(`/api/prompts/${p.id}/use`)).status).toBe(404);
    expect((await mara.get('/api/prompts')).json.prompts[0].hidden).toBe(true);
    expect((await mara.del(`/api/prompts/${p.id}`)).status).toBe(200);
    expect((await c.post('/api/prompts', { title: 'x', text: 'short' })).status).toBe(400);
  });
});
