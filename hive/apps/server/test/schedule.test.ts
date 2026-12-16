import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders } from './fake-provider.js';
import { nextRun, scheduleTick } from '../src/chat/schedule.js';
import { scheduledAsks, users } from '../src/db/schema.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

describe('Scheduled asks', () => {
  it('works out the next time in your time zone', () => {
    // 16 Dec 2026 is a Wednesday. 08:00 in India is 02:30 UTC.
    const at = Date.UTC(2026, 11, 16, 1, 0);
    expect(new Date(nextRun(at, { every: 'daily', minute: 8 * 60, weekday: null }, 'Asia/Kolkata')).toISOString()).toBe('2026-12-16T02:30:00.000Z');
    expect(new Date(nextRun(Date.UTC(2026, 11, 16, 3, 0), { every: 'daily', minute: 8 * 60, weekday: null }, 'Asia/Kolkata')).toISOString()).toBe('2026-12-17T02:30:00.000Z');
    // Weekly on Monday at 09:15 UTC.
    expect(new Date(nextRun(at, { every: 'weekly', minute: 9 * 60 + 15, weekday: 1 }, null)).toISOString()).toBe('2026-12-21T09:15:00.000Z');
  });

  it('a due ask is answered into its own chat, with a card in the Inbox; others never see it', async () => {
    const fake = fakeProviders();
    t = await makeApp({}, { fetch: fake.fetch });
    const { c } = await setupOwner(t);
    t.app.hive.db.update(users).set({ timeZone: 'Asia/Kolkata' }).run();
    const r = await c.post('/api/chat/schedules', { text: 'Give me one new word to learn today', every: 'daily', minute: 480 });
    expect(r.status).toBe(200);
    const s = r.json.schedule;
    expect(s.nextAt).toBeGreaterThan(Date.now());
    expect((await c.post('/api/chat/schedules', { text: 'x', every: 'daily', minute: 2000 })).status).toBe(400);
    // Make it due and tick.
    t.app.hive.db.update(scheduledAsks).set({ nextAt: Date.now() - 1 }).where(eq(scheduledAsks.id, s.id)).run();
    expect(await scheduleTick(t.app.hive)).toBe(1);
    const after = (await c.get('/api/chat/schedules')).json.schedules[0];
    expect(after).toMatchObject({ lastOk: true });
    expect(after.chatId).toBeTruthy();
    expect(after.nextAt).toBeGreaterThan(Date.now());
    const chat = (await c.get(`/api/chats/${after.chatId}`)).json;
    expect(chat.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    const inbox = (await c.get('/api/inbox')).json;
    expect(JSON.stringify(inbox)).toContain('Your daily ask');
    // Not due again until tomorrow.
    expect(await scheduleTick(t.app.hive)).toBe(0);
    // Someone else can't see, change, run or delete it.
    const other = await invite(c, 'member', 'mara');
    expect((await other.c.get('/api/chat/schedules')).json.schedules).toEqual([]);
    for (const [m, u] of [['PATCH', `/api/chat/schedules/${s.id}`], ['DELETE', `/api/chat/schedules/${s.id}`], ['POST', `/api/chat/schedules/${s.id}/run`]] as const) {
      expect((await other.c.req(m, u, m === 'PATCH' ? { enabled: false } : m === 'POST' ? {} : undefined)).status).toBe(404);
    }
    expect((await c.req('PATCH', `/api/chat/schedules/${s.id}`, { enabled: false })).json.schedule.enabled).toBe(false);
    expect((await c.del(`/api/chat/schedules/${s.id}`)).status).toBe(200);
  });
});
