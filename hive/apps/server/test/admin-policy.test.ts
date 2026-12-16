import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { chats, inboxItems, ledger, users } from '../src/db/schema.js';
import { setSetting } from '../src/lib/settings.js';
import { retentionJob, weeklyJob } from '../src/lib/policy.js';
import { eraseUser } from '../src/lib/erase.js';
import { invite, makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const DAY = 864e5;
const use = (userId: string, n: number, at = Date.now()) =>
  t.app.hive.db.insert(ledger).values(Array.from({ length: n }, () => ({ at, userId, provider: 'groq', model: 'm', purpose: 'chat', status: 'ok' as const }))).run();

describe('Admin policies', () => {
  it('a daily cap stops a member, never an admin, and a person’s own limit wins over everyone’s', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    const a = await invite(c, 'admin', 'adil');
    const v = await invite(c, 'viewer', 'vik');
    expect((await c.put('/api/admin/limits', { all: { daily: 3, ais: null }, people: { [v.id]: { daily: 10 } } })).status).toBe(200);
    use(m.id, 3); use(a.id, 50); use(v.id, 3);

    const mc = (await m.c.post('/api/chats', {})).json.chat;
    const r = await m.c.post(`/api/chats/${mc.id}/send`, { text: 'hi' });
    expect(r.status).toBe(429);
    expect(r.json.code ?? r.json.error).toMatch(/daily_limit/);
    expect(JSON.stringify(r.json)).toMatch(/today’s 3 requests/);
    expect((await m.c.get('/api/me/limit')).json).toMatchObject({ daily: 3, today: 3 });
    expect((await a.c.get('/api/me/limit')).json).toMatchObject({ daily: null });
    expect((await v.c.get('/api/me/limit')).json).toMatchObject({ daily: 10, today: 3 });

    const pol = (await c.get('/api/admin/policy')).json;
    expect(pol.people.map((p: { username: string }) => p.username).sort()).toEqual(['mina', 'vik']);
    expect(pol.people.find((p: { username: string }) => p.username === 'mina').today).toBe(3);
    expect(pol.choices[0]).toEqual({ id: 'house', name: 'Hive free' });
    // Members can't see or change limits.
    expect((await m.c.get('/api/admin/policy')).status).toBe(403);
    expect((await m.c.put('/api/admin/limits', { all: { daily: null, ais: null }, people: {} })).status).toBe(403);
  });

  it('an AI allow-list hides the other AIs from that person', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    const before = (await m.c.get('/api/chat/sources')).json;
    await c.put('/api/admin/limits', { all: { daily: null, ais: ['groq'] }, people: {} });
    const after = (await m.c.get('/api/chat/sources')).json;
    const ids = (x: { sources?: { id: string }[] }) => (x.sources ?? []).map((s) => s.id);
    expect(ids(before)).toContain('house');
    expect(ids(after)).toEqual([]);
    // The owner is never limited.
    expect(ids((await c.get('/api/chat/sources')).json)).toContain('house');
  });

  it('an announcement reaches everyone until it ends or is removed', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    expect((await m.c.get('/api/announcement')).json.announcement).toBeNull();
    expect((await m.c.put('/api/admin/announcement', { text: 'x', tone: 'info', until: null })).status).toBe(403);
    expect((await c.put('/api/admin/announcement', { text: 'Old', tone: 'info', until: Date.now() - 1000 })).status).toBe(400);
    expect((await c.put('/api/admin/announcement', { text: 'Maintenance at 22:00 IST', tone: 'warn', until: null })).status).toBe(200);
    expect((await m.c.get('/api/announcement')).json.announcement).toMatchObject({ text: 'Maintenance at 22:00 IST', tone: 'warn' });
    await c.del('/api/admin/announcement');
    expect((await m.c.get('/api/announcement')).json.announcement).toBeNull();
    setSetting(t.app.hive.db, 'admin.announce', { id: 'an_x', text: 'Gone', tone: 'info', until: Date.now() - 1, at: 0 });
    expect((await m.c.get('/api/announcement')).json.announcement).toBeNull();
  });

  it('sign out everywhere ends every session of that person', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    expect((await m.c.get('/api/auth/me')).status).toBe(200);
    const r = await c.post(`/api/admin/users/${m.id}/sessions/end-all`);
    expect(r.json).toMatchObject({ ok: true, ended: 1 });
    expect((await m.c.get('/api/auth/me')).status).toBe(401);
    expect((await m.c.post(`/api/admin/users/${m.id}/sessions/end-all`)).status).toBe(401);
    const owner = t.app.hive.db.select().from(users).where(eq(users.username, 'owner')).get()!;
    expect((await c.post(`/api/admin/users/${owner.id}/sessions/end-all`)).status).toBe(400);
  });

  it('passkey-only admin access: can’t be turned on without a passkey sign-in, and blocks password admins when on', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const a = await invite(c, 'admin', 'adil');
    const r = await c.put('/api/admin/passkey-only', { on: true });
    expect(r.status).toBe(400);
    expect((await a.c.put('/api/admin/passkey-only', { on: true })).status).toBe(403);
    setSetting(t.app.hive.db, 'admin.passkeyOnly', true);
    const blocked = await a.c.get('/api/admin/users');
    expect(blocked.status).toBe(403);
    expect(JSON.stringify(blocked.json)).toMatch(/passkey_required/);
    // Everyday use is untouched.
    expect((await a.c.get('/api/chats')).status).toBe(200);
  });

  it('retention removes old unpinned chats and long-disabled accounts, keeps bans, and the owner decides', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    const gone = await invite(c, 'member', 'gone');
    const banned = await invite(c, 'member', 'bad');
    const db = t.app.hive.db;
    const old = Date.now() - 100 * DAY;
    db.insert(chats).values([
      { id: 'c_old', userId: m.id, title: 'old', updatedAt: old },
      { id: 'c_pin', userId: m.id, title: 'pinned', pinned: true, updatedAt: old },
      { id: 'c_new', userId: m.id, title: 'new' },
    ]).run();
    db.update(users).set({ disabledAt: old }).where(eq(users.id, gone.id)).run();
    db.update(users).set({ disabledAt: old, bannedAt: old }).where(eq(users.id, banned.id)).run();

    const ad = await invite(c, 'admin', 'adil');
    expect((await ad.c.put('/api/admin/retention', { chatsDays: 30, disabledDays: 30 })).status).toBe(403);
    const r = await c.put('/api/admin/retention', { chatsDays: 30, disabledDays: 30 });
    expect(r.status).toBe(200);
    expect(r.json.preview).toEqual({ chats: 1, accounts: 1 });
    expect((await c.put('/api/admin/retention', { chatsDays: 3, disabledDays: null })).status).toBe(400); // at least 7 days
    await c.put('/api/admin/retention', { chatsDays: 30, disabledDays: 30 });

    retentionJob(t.app.hive, (id, to) => eraseUser(t.app.hive, id, to, null));
    expect(db.select().from(chats).all().map((x) => x.id).sort()).toEqual(['c_new', 'c_pin']);
    const names = db.select().from(users).all().map((u) => u.username);
    expect(names).not.toContain('gone');
    expect(names).toContain('bad');
    const audit = (await c.get('/api/admin/audit?action=retention')).json.entries;
    expect(audit[0].detail).toEqual({ chats: 1, accounts: 1 });
    // Once a day: a second run right away does nothing.
    db.insert(chats).values({ id: 'c_old2', userId: m.id, title: 'old', updatedAt: old }).run();
    retentionJob(t.app.hive, (id, to) => eraseUser(t.app.hive, id, to, null));
    expect(db.select().from(chats).where(eq(chats.id, 'c_old2')).get()).toBeTruthy();
    expect((await c.post('/api/admin/retention/run')).json).toMatchObject({ chats: 1, accounts: 0 });
  });

  it('usage exports as CSV by person, day and AI, counts only', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    use(m.id, 4);
    const p = await c.get('/api/admin/usage?format=csv');
    expect(p.res.headers['content-type']).toMatch(/text\/csv/);
    expect(p.res.body.split('\n')[0]).toBe('name,username,role,requests,failed,last_seen,ais,bridges,disabled');
    expect(p.res.body).toMatch(/mina,mina,member,4,0/);
    expect((await c.get('/api/admin/usage?format=csv&by=day&days=7')).res.body.trim().split('\n')).toHaveLength(8);
    expect((await c.get('/api/admin/usage?format=csv&by=ai')).res.body).toMatch(/\n[^,]+,4,0,0/);
    expect((await m.c.get('/api/admin/usage?format=csv')).status).toBe(403);
  });

  it('the weekly summary starts its clock, then sends once a week to owners and admins', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mina');
    await invite(c, 'admin', 'adil');
    const db = t.app.hive.db;
    const cards = () => db.select().from(inboxItems).where(eq(inboxItems.topic, 'usage')).all();
    weeklyJob(t.app.hive, (p) => p);
    expect(cards()).toHaveLength(0);
    use(m.id, 5, Date.now() - DAY);
    setSetting(db, 'admin.weekly', { on: true, last: Date.now() - 8 * DAY });
    weeklyJob(t.app.hive, (p) => p);
    expect(cards()).toHaveLength(2);
    expect(cards()[0]!.body).toMatch(/^5 requests from 1 person/);
    weeklyJob(t.app.hive, (p) => p);
    expect(cards()).toHaveLength(2);
    await c.put('/api/admin/weekly', { on: false });
    setSetting(db, 'admin.weekly', { on: false, last: Date.now() - 8 * DAY });
    weeklyJob(t.app.hive, (p) => p);
    expect(cards()).toHaveLength(2);
  });
});
