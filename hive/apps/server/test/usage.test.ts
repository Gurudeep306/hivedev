import { afterEach, describe, expect, it } from 'vitest';
import { ledger, users } from '../src/db/schema.js';
import { invite, makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

const DAY = 864e5;
const row = (userId: string, at: number, status: 'ok' | 'error', provider = 'groq', byUserId: string | null = null) =>
  ({ at, userId, byUserId, provider, model: 'm', purpose: 'chat', status, costUsd: 0.01, note: 'secret prompt text' });

describe('Admin usage', () => {
  it('counts per day, per AI and per person, flags trouble, and never shows content', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    const owner = t.app.hive.db.select().from(users).all().find((u) => u.username === 'owner')!;
    const now = Date.now();
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => row(m.id, now - i * 3600e3, i < 3 ? 'error' : 'ok')),
      row(owner.id, now - 2 * DAY, 'ok', 'openrouter'),
      row(owner.id, now - 3 * DAY, 'ok', 'openrouter', m.id), // Mina used the owner's shared key
      row(owner.id, now - 40 * DAY, 'ok'), // outside the window
    ];
    t.app.hive.db.insert(ledger).values(rows as never).run();

    const r = await c.get('/api/admin/usage');
    expect(r.status).toBe(200);
    const u = r.json;
    expect(u.perDay).toHaveLength(30);
    expect(u.total).toBe(8);
    expect(u.errors).toBe(3);
    expect(u.byAi.map((a: any) => [a.id, a.requests, a.errors])).toEqual([['groq', 6, 3], ['openrouter', 2, 0]]);
    expect(u.byPerson[0]).toMatchObject({ id: m.id, requests: 7, errors: 3 });
    const mina = u.people.find((p: any) => p.id === m.id);
    expect(mina.lastSeenAt).toBeGreaterThan(now - DAY);
    expect(u.attention[0]).toMatchObject({ level: 'high' });
    expect(u.attention.some((a: any) => /mina’s requests are failing/.test(a.title))).toBe(true);
    expect(u.attention.some((a: any) => /backup/.test(a.title))).toBe(true);
    expect(JSON.stringify(u)).not.toContain('secret prompt text');

    expect((await m.c.get('/api/admin/usage')).status).toBe(403);
    expect((await c.get('/api/admin/usage?days=7')).json.perDay).toHaveLength(7);
  });
});
