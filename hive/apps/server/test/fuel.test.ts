import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { fuelAlerts, fuelReadings, ledger, sessions } from '../src/db/schema.js';
import { setSetting } from '../src/lib/settings.js';
import { nextUtcMidnight, nextUtcMonday, nextUtcMonth, parseDuration } from '../src/providers/fuel.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let fake: ReturnType<typeof fakeProviders>;
const start = async (o: Parameters<typeof fakeProviders>[0] = {}) => { fake = fakeProviders(o); t = await makeApp({}, { fetch: fake.fetch }); };
afterEach(async () => { await t?.cleanup(); t = undefined as never; });

describe('helpers', () => {
  it('parses provider durations and UTC resets', () => {
    expect(parseDuration('2m59.56s')).toBe(179_560);
    expect(parseDuration('1h2m3s')).toBe(3_723_000);
    expect(parseDuration('7.66s')).toBe(7_660);
    expect(parseDuration(null)).toBeNull();
    const wed = new Date('2026-12-16T10:00:00Z');
    expect(new Date(nextUtcMidnight(wed.getTime())).toISOString()).toBe('2026-12-17T00:00:00.000Z');
    expect(new Date(nextUtcMonday(wed)).toISOString()).toBe('2026-12-21T00:00:00.000Z');
    expect(new Date(nextUtcMonth(wed)).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('Fuel', () => {
  beforeEach(() => start());

  it('reads OpenRouter exactly: key cap, monthly spend and free requests today', async () => {
    const { c } = await setupOwner(t);
    await c.post('/api/keyring', { provider: 'openrouter', secret: GOOD });
    const r = (await c.post('/api/fuel/refresh'), await c.get('/api/fuel')).json;
    const m = Object.fromEntries(r.sources[0].meters.map((x: any) => [x.meter, x]));
    expect(m.credits).toMatchObject({ used: 2.5, limit: 10, unit: 'usd', exact: true, source: 'api', pct: 25 });
    expect(m['free.day']).toMatchObject({ used: 400, limit: 1000, unit: 'requests', exact: true, pct: 40 });
    expect(m['free.day'].resetsAt).toBe(nextUtcMidnight());
    expect(m['spend.month']).toMatchObject({ used: 2.5, limit: null });
    expect(r.summary.highest).toMatchObject({ pct: 40 });
    expect(r.routing[0]).toMatchObject({ usable: true, reason: null });
  });

  it('tries a prompt, records it in the ledger and reads Groq’s headers', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    const r = await c.post(`/api/keyring/${e.id}/try`, { model: 'llama-x', prompt: 'Say ok' });
    expect(r.json).toMatchObject({ text: 'ok', tokensIn: 12, tokensOut: 2, tokensCached: 4, couldCost: false });
    const row = t.app.hive.db.select().from(ledger).get()!;
    expect(row).toMatchObject({ provider: 'groq', model: 'llama-x', purpose: 'try', status: 'ok', tokensIn: 12 });
    const m = (await c.get('/api/fuel')).json.sources[0].meters.find((x: any) => x.meter === 'requests.day');
    expect(m).toMatchObject({ used: 400, limit: 14400, exact: true, source: 'headers' });
    expect(m.resetsAt - Date.now()).toBeGreaterThan(170_000);
    const csv = (await c.get('/api/fuel/ledger?format=csv')).res.body;
    expect(csv.split('\n')[0]).toBe('id,time,source,model,purpose,status,tokens_in,tokens_out,tokens_cached,cost_usd,latency_ms');
    expect(csv).toContain('Groq · Main,llama-x,try,ok,12,2,4');
  });

  it('counts requests where no quota API exists, marked as an estimate, against your cap', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'gemini', secret: GOOD, dailyRequestCap: 2 })).json.entry;
    await c.post(`/api/keyring/${e.id}/try`, { model: 'g', prompt: 'a' });
    await c.post(`/api/keyring/${e.id}/try`, { model: 'g', prompt: 'b' });
    const m = (await c.get('/api/fuel')).json.sources[0].meters[0];
    expect(m).toMatchObject({ meter: 'requests.count', used: 2, limit: 2, exact: false, source: 'count', pct: 100 });
    const third = await c.post(`/api/keyring/${e.id}/try`, { model: 'g', prompt: 'c' });
    expect(third.status).toBe(403);
    expect(third.json.message).toContain('cap of 2 requests');
    expect(t.app.hive.db.select().from(ledger).where(eq(ledger.status, 'blocked')).all()).toHaveLength(1);
  });

  it('alerts at 50, 80 and 100% once per reset period, to that person only', async () => {
    const { c } = await setupOwner(t);
    const other = await invite(c, 'member', 'mia');
    const e = (await c.post('/api/keyring', { provider: 'gemini', secret: GOOD, dailyRequestCap: 4 })).json.entry;
    for (let i = 0; i < 4; i++) await c.post(`/api/keyring/${e.id}/try`, { model: 'g', prompt: 'x' });
    await c.post('/api/fuel/refresh');
    const alerts = t.app.hive.db.select().from(fuelAlerts).all();
    expect(alerts.map((a) => a.threshold).sort()).toEqual([100, 50, 80]);
    expect((await c.get('/api/fuel')).json.alerts).toHaveLength(3);
    expect((await other.c.get('/api/fuel')).json.alerts).toHaveLength(0);
    await c.post('/api/fuel/alerts/read');
    expect((await c.get('/api/fuel')).json.alerts).toHaveLength(0);
  });

  it('forecasts when a meter will run out before its reset', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'gemini', secret: GOOD, dailyRequestCap: 100 })).json.entry;
    const db = t.app.hive.db, me = (await c.get('/api/auth/me')).json.user.id;
    const resetsAt = nextUtcMidnight() + 864e5 * 365; // far away, so it runs out first
    db.insert(fuelReadings).values([
      { entryId: e.id, userId: me, at: Date.now() - 3600_000, meter: 'requests.count', label: 'x', used: 10, limit: 100, unit: 'requests', resetsAt, exact: false, source: 'count' },
      { entryId: e.id, userId: me, at: Date.now(), meter: 'requests.count', label: 'x', used: 20, limit: 100, unit: 'requests', resetsAt, exact: false, source: 'count' },
    ]).run();
    const m = (await c.get('/api/fuel')).json.sources[0].meters[0];
    expect(m.runsOutAt - Date.now()).toBeGreaterThan(7.9 * 3600_000); // 80 left at 10/hour
    expect(m.runsOutAt - Date.now()).toBeLessThan(8.1 * 3600_000);
  });

  it('₹0 guard blocks paid models and paid sources until allowed, capped and under the cap', async () => {
    const { c } = await setupOwner(t);
    const or = (await c.post('/api/keyring', { provider: 'openrouter', secret: GOOD })).json.entry;
    expect((await c.post(`/api/keyring/${or.id}/try`, { model: 'openrouter/free', prompt: 'hi' })).status).toBe(200);
    const paid = await c.post(`/api/keyring/${or.id}/try`, { model: 'paid/model', prompt: 'hi' });
    expect(paid.status).toBe(403);
    expect(paid.json.message).toContain('paid model');
    // The owner turns paid sources on (fresh passkey check), the person sets a cap.
    t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 20 * 60_000 }).run();
    expect((await c.patch('/api/admin/settings', { allowPaid: true })).json.error).toBe('step_up_required');
    t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() }).run();
    expect((await c.patch('/api/admin/settings', { allowPaid: true })).status).toBe(200);
    await c.patch(`/api/keyring/${or.id}`, { allowPaidModels: true, monthlyCapUsd: 0.003 });
    const ok = await c.post(`/api/keyring/${or.id}/try`, { model: 'paid/model', prompt: 'hi' });
    expect(ok.json).toMatchObject({ costUsd: 0.0021, couldCost: true });
    await c.post(`/api/keyring/${or.id}/try`, { model: 'paid/model', prompt: 'hi' }); // 0.0042 > cap
    const over = await c.post(`/api/keyring/${or.id}/try`, { model: 'paid/model', prompt: 'hi' });
    expect(over.json.message).toContain('cap of $0.003 is reached');
    const guard = (await c.get('/api/admin/guard')).json;
    expect(guard).toMatchObject({ allowPaid: true });
    expect(guard.sources).toHaveLength(1);
    expect(guard.spentMonthUsd).toBeCloseTo(0.0042);
    const health = (await c.get('/api/admin/health')).json.cost;
    expect(health).toMatchObject({ allowPaid: true, paidSourcesOn: 1 });
    // Switching the guard back on stops paid models at once.
    await c.patch('/api/admin/settings', { allowPaid: false });
    expect((await c.get('/api/keyring')).json.entries[0].allowPaidModels).toBe(false);
    const blocked = await c.post(`/api/keyring/${or.id}/try`, { model: 'paid/model', prompt: 'hi' });
    expect(blocked.status).toBe(403);
  });

  it('a rejected key marks the source failing and the routing order skips it', async () => {
    const { c } = await setupOwner(t);
    const a = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    await c.post('/api/keyring', { provider: 'claude', plan: 'Max' });
    t.app.hive.db.update((await import('../src/db/schema.js')).keyringEntries).set({ status: 'failing', statusDetail: 'Groq rejected the key.' }).where(eq((await import('../src/db/schema.js')).keyringEntries.id, a.id)).run();
    const routing = (await c.get('/api/fuel')).json.routing;
    expect(routing[0]).toMatchObject({ usable: false, reason: 'Groq rejected the key.' });
    expect(routing[1].reason).toContain('Bridge');
  });

  it('admins see team Fuel as names and numbers only; members can’t', async () => {
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    await m.c.post('/api/keyring', { provider: 'groq', secret: GOOD });
    const team = (await c.get('/api/admin/fuel')).json;
    expect(JSON.stringify(team)).not.toContain(GOOD);
    expect(team.people.find((p: any) => p.username === 'mia').sources[0]).toMatchObject({ name: 'Groq', status: 'ok' });
    expect((await m.c.get('/api/admin/fuel')).status).toBe(403);
    expect((await m.c.get('/api/admin/guard')).status).toBe(403);
    expect((await m.c.get('/api/fuel/ledger')).json.entries).toHaveLength(0);
  });
});

describe('rate limits from the provider', () => {
  beforeEach(() => start({ chatStatus: 429 }));
  it('records a 429 as rate limited', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    const r = await c.post(`/api/keyring/${e.id}/try`, { model: 'x', prompt: 'y' });
    expect(r.status).toBe(429);
    expect(t.app.hive.db.select().from(ledger).get()).toMatchObject({ status: 'rate_limited', httpStatus: 429 });
  });
});

describe('time zone', () => {
  beforeEach(() => start());
  it('accepts real zones only', async () => {
    const { c } = await setupOwner(t);
    expect((await c.patch('/api/me', { timeZone: 'Asia/Kolkata' })).status).toBe(200);
    expect((await c.get('/api/auth/me')).json.user.timeZone).toBe('Asia/Kolkata');
    expect((await c.patch('/api/me', { timeZone: 'Mars/Base' })).status).toBe(400);
    void setSetting;
  });
});
