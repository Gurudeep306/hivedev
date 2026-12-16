import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { inboxItems, ledger } from '../src/db/schema.js';
import { expiryReminders, record } from '../src/providers/fuel.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => { await t?.cleanup(); t = undefined as never; });
const start = async () => { const fake = fakeProviders(); t = await makeApp({}, { fetch: fake.fetch }); return { ...(await setupOwner(t)), fake }; };
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));
const addKey = async (c: any, provider: string, model: string, label?: string) => { const e = (await c.post('/api/keyring', { provider, secret: GOOD, label })).json.entry; await c.patch(`/api/keyring/${e.id}`, { model }); return e; };

describe('Several keys and the team pool', () => {
  it('keeps several labelled keys for one provider, each pickable in chat', async () => {
    const { c } = await start();
    await addKey(c, 'groq', 'g-chat', 'Work');
    await addKey(c, 'groq', 'g-chat', 'Personal');
    const names = (await c.get('/api/chat/sources')).json.sources.map((s: any) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Groq · Work', 'Groq · Personal']));
  });

  it('a shared key answers for teammates, counts against the sharer, and leaves with them', async () => {
    const { c } = await start();
    const { c: maya, id: mayaId } = await invite(c, 'member', 'maya');
    const { c: ravi } = await invite(c, 'member', 'ravi');
    await c.post('/api/teams', { name: 'Acme', slug: 'acme' });
    const teamId = (await c.get('/api/teams')).json.teams[0].id;
    await c.post('/api/teams/acme/members', { username: 'maya' });
    const key = await addKey(c, 'groq', 'g-chat');
    // Only teams you're in.
    expect((await maya.put(`/api/keyring/${key.id}/shares`, { teamIds: [teamId] })).status).toBe(404);
    const shared = await c.put(`/api/keyring/${key.id}/shares`, { teamIds: [teamId] });
    expect(shared.json.entry.shares).toEqual([expect.objectContaining({ teamId, team: 'Acme' })]);
    // Maya sees it (not the key), Ravi doesn't.
    expect((await maya.get('/api/keyring/shared')).json.shared).toEqual([expect.objectContaining({ name: 'Groq', by: 'Owner', team: 'Acme' })]);
    expect(JSON.stringify((await maya.get('/api/keyring/shared')).json)).not.toContain(GOOD);
    expect((await ravi.get('/api/keyring/shared')).json.shared).toHaveLength(0);
    const src = (await maya.get('/api/chat/sources')).json.sources;
    expect(src[0].name).toBe('Groq · Owner’s (Acme)');
    const chat = (await maya.post('/api/chats')).json.chat;
    const ev = events(await maya.post(`/api/chats/${chat.id}/send`, { text: 'hi' }));
    expect(ev.at(-1).message.text).toBe('Hello from g-chat');
    const row = t.app.hive.db.select().from(ledger).all().at(-1)!;
    expect(row).toMatchObject({ entryId: key.id, byUserId: mayaId });
    expect(row.userId).not.toBe(mayaId);
    // The team page lists its pool.
    expect((await maya.get('/api/teams/acme')).json.pool).toEqual([expect.objectContaining({ entryId: key.id, by: 'Owner', usable: true })]);
    // Locking the key with a passkey or turning it off takes it out of the pool at once.
    await c.patch(`/api/keyring/${key.id}`, { enabled: false });
    expect((await maya.get('/api/keyring/shared')).json.shared).toHaveLength(0);
    await c.patch(`/api/keyring/${key.id}`, { enabled: true });
    // When the sharer leaves the team, their keys leave its pool.
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    await c.post('/api/teams/acme/members', { username: 'ravi' });
    await c.patch(`/api/teams/acme/members/${mayaId}`, { role: 'owner' });
    expect((await c.del(`/api/teams/acme/members/${ownerId}`)).status).toBe(200);
    expect((await maya.get('/api/keyring/shared')).json.shared).toHaveLength(0);
    expect((await c.get('/api/keyring')).json.entries[0].shares).toHaveLength(0);
  });

  it('won’t share a key that can cost money without a monthly cap', async () => {
    const { c } = await start();
    await c.post('/api/teams', { name: 'Acme', slug: 'acme' });
    const teamId = (await c.get('/api/teams')).json.teams[0].id;
    const key = (await c.post('/api/keyring', { provider: 'openai', secret: GOOD })).json.entry;
    const r = await c.put(`/api/keyring/${key.id}/shares`, { teamIds: [teamId] });
    expect(r.status).toBe(400);
    expect(r.json.message).toMatch(/monthly cap/);
  });
});

describe('Reminders', () => {
  it('puts a reminder in the Inbox at 80% and 100% of an allowance, once each', async () => {
    const { c } = await start();
    const key = await addKey(c, 'groq', 'g-chat');
    const entry = (await import('../src/db/schema.js')).keyringEntries;
    const row = t.app.hive.db.select().from(entry).where(eq(entry.id, key.id)).get()!;
    const reading = { meter: 'rpd', label: 'Free requests today', limit: 100, unit: 'requests' as const, resetsAt: Date.now() + 3600_000, exact: true, source: 'headers' as const };
    record(t.app.hive, row, { ...reading, used: 60 });
    record(t.app.hive, row, { ...reading, used: 85 });
    record(t.app.hive, row, { ...reading, used: 90 });
    record(t.app.hive, row, { ...reading, used: 100 });
    const titles = t.app.hive.db.select().from(inboxItems).all().map((i) => i.title);
    expect(titles).toEqual(['Groq · Main: Free requests today is 80% used', 'Groq · Main: Free requests today is used up']);
  });

  it('reminds a week and a day before a key expires, then stops using it', async () => {
    const { c } = await start();
    const key = await addKey(c, 'groq', 'g-chat');
    const DAY = 86_400_000, now = Date.now();
    expect((await c.patch(`/api/keyring/${key.id}`, { expiresAt: now + 6 * DAY })).json.entry.expiresAt).toBe(now + 6 * DAY);
    expiryReminders(t.app.hive, now);
    expiryReminders(t.app.hive, now + 1000);
    expiryReminders(t.app.hive, now + 5.5 * DAY);
    expiryReminders(t.app.hive, now + 7 * DAY);
    const titles = t.app.hive.db.select().from(inboxItems).all().map((i) => i.title);
    expect(titles).toEqual(['Groq · Main expires in a week', 'Groq · Main expires tomorrow', 'Groq · Main has expired']);
    await c.patch(`/api/keyring/${key.id}`, { expiresAt: now - 1000 });
    expect((await c.get('/api/chat/sources')).json.sources.map((s: any) => s.id)).not.toContain(key.id);
  });
});
