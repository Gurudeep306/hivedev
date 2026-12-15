import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessions, vaultItems } from '../src/db/schema.js';
import { setSetting } from '../src/lib/settings.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let fake: ReturnType<typeof fakeProviders>;
beforeEach(async () => { fake = fakeProviders(); t = await makeApp({}, { fetch: fake.fetch }); });
afterEach(() => t.cleanup());
const expireStepUp = () => t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 20 * 60_000 }).run();

describe('catalog and terms cards', () => {
  it('lists every source with its terms card and a re-check flag', async () => {
    const { c } = await setupOwner(t);
    const r = (await c.get('/api/catalog')).json;
    const ids = r.providers.map((p: any) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['claude', 'codex', 'copilot', 'openrouter', 'groq', 'gemini', 'openai', 'custom']));
    for (const p of r.providers) expect(p.terms, p.id).not.toBeNull();
    const gemini = r.providers.find((p: any) => p.id === 'gemini');
    expect(gemini).toMatchObject({ freeTier: true, costsMoney: false, training: 'yes' });
    expect(gemini.terms.stale).toBe(false);
    expect(r.providers.find((p: any) => p.id === 'kimi').terms.stale).toBe(true); // never checked → re-check
    expect(r.paidAllowed).toBe(false);
  });
});

describe('keyring', () => {
  it('checks a key before saving it and keeps it sealed', async () => {
    const { c } = await setupOwner(t);
    const bad = await c.post('/api/keyring', { provider: 'groq', secret: 'gsk-wrong-key-000000' });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toBe('key_rejected');
    expect(t.app.hive.db.select().from(vaultItems).all()).toHaveLength(0);
    const ok = await c.post('/api/keyring', { provider: 'groq', secret: GOOD, label: 'Personal' });
    expect(ok.json.entry).toMatchObject({ provider: 'groq', name: 'Groq', label: 'Personal', status: 'ok', enabled: true, hint: '…7890', cost: 'free-tier' });
    expect(JSON.stringify(ok.json)).not.toContain(GOOD);
    expect(fake.calls.at(-1)).toMatchObject({ url: 'https://api.groq.com/openai/v1/models', auth: `Bearer ${GOOD}` });
    const raw = t.app.hive.db.select().from(vaultItems).get()!;
    expect(raw.sealed.toString('latin1')).not.toContain('good-key');
    // A linked key can't be deleted or changed behind the keyring's back.
    expect((await c.del(`/api/vault/${raw.id}`)).json.error).toBe('linked');
    expect((await c.get('/api/vault')).json.items[0].keyringEntryId).toBe(ok.json.entry.id);
  });

  it('memberships are recorded without any login and wait for the Bridge', async () => {
    const { c } = await setupOwner(t);
    const r = await c.post('/api/keyring', { provider: 'claude', plan: 'Max 5x' });
    expect(r.json.entry).toMatchObject({ status: 'waiting', label: 'Max 5x', hint: null });
    expect(t.app.hive.db.select().from(vaultItems).all()).toHaveLength(0);
  });

  it('₹0 guard: paid sources start off and need the owner’s switch, a cap and a fresh check', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'openai', secret: GOOD })).json.entry;
    expect(e.enabled).toBe(false);
    expect((await c.patch(`/api/keyring/${e.id}`, { enabled: true })).json.error).toBe('paid_off');
    setSetting(t.app.hive.db, 'guard.allowPaid', true);
    expect((await c.patch(`/api/keyring/${e.id}`, { enabled: true })).json.error).toBe('cap_required');
    expireStepUp();
    expect((await c.patch(`/api/keyring/${e.id}`, { enabled: true, monthlyCapUsd: 5 })).json.error).toBe('step_up_required');
    t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() }).run();
    expect((await c.patch(`/api/keyring/${e.id}`, { enabled: true, monthlyCapUsd: 5 })).json.entry).toMatchObject({ enabled: true, monthlyCapUsd: 5 });
    // Lowering or turning off never needs anything.
    expireStepUp();
    expect((await c.patch(`/api/keyring/${e.id}`, { monthlyCapUsd: 2 })).status).toBe(200);
    expect((await c.patch(`/api/keyring/${e.id}`, { enabled: false })).status).toBe(200);
  });

  it('OpenRouter paid models stay off until allowed with a cap', async () => {
    const { c } = await setupOwner(t);
    const e = (await c.post('/api/keyring', { provider: 'openrouter', secret: GOOD })).json.entry;
    expect(e).toMatchObject({ enabled: true, allowPaidModels: false });
    expect((await c.patch(`/api/keyring/${e.id}`, { allowPaidModels: true })).json.error).toBe('paid_off');
  });

  it('custom servers need https', async () => {
    const { c } = await setupOwner(t);
    expect((await c.post('/api/keyring', { provider: 'custom', secret: GOOD, baseUrl: 'http://10.0.0.1/v1' })).json.error).toBe('https_required');
    expect((await c.post('/api/keyring', { provider: 'custom', secret: GOOD })).json.error).toBe('base_required');
  });

  it('reorders, lists models, replaces and removes', async () => {
    const { c } = await setupOwner(t);
    const a = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    const b = (await c.post('/api/keyring', { provider: 'openrouter', secret: GOOD })).json.entry;
    expect([a.position, b.position]).toEqual([0, 1]);
    await c.post('/api/keyring/order', { ids: [b.id, a.id] });
    expect((await c.get('/api/keyring')).json.entries.map((e: any) => e.id)).toEqual([b.id, a.id]);
    expect((await c.post('/api/keyring/order', { ids: [a.id] })).json.error).toBe('bad_order');
    const models = (await c.get(`/api/keyring/${b.id}/models`)).json.models;
    expect(models.find((m: any) => m.id === 'meta/llama:free').free).toBe(true);
    expect(models.find((m: any) => m.id === 'paid/model').free).toBe(false);
    expect((await c.req('PUT', `/api/keyring/${a.id}/secret`, { secret: 'gsk-wrong-key-000000' })).json.error).toBe('key_rejected');
    expect((await c.req('PUT', `/api/keyring/${a.id}/secret`, { secret: GOOD })).status).toBe(200);
    expect(t.app.hive.db.select().from(vaultItems).all()).toHaveLength(2);
    await c.del(`/api/keyring/${a.id}`);
    expect(t.app.hive.db.select().from(vaultItems).all()).toHaveLength(1);
  });

  it('nobody can see or use another person’s sources (admins included)', async () => {
    const { c: owner } = await setupOwner(t);
    const a = await invite(owner, 'member', 'asha');
    const admin = await invite(owner, 'admin', 'anil');
    const e = (await a.c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
    for (const who of [owner, admin.c]) {
      expect((await who.get('/api/keyring')).json.entries).toHaveLength(0);
      expect((await who.patch(`/api/keyring/${e.id}`, { label: 'x' })).status).toBe(404);
      expect((await who.post(`/api/keyring/${e.id}/check`)).status).toBe(404);
      expect((await who.get(`/api/keyring/${e.id}/models`)).status).toBe(404);
      expect((await who.req('PUT', `/api/keyring/${e.id}/secret`, { secret: GOOD })).status).toBe(404);
      expect((await who.del(`/api/keyring/${e.id}`)).status).toBe(404);
    }
    const viewer = await invite(owner, 'viewer', 'vik');
    expect((await viewer.c.post('/api/keyring', { provider: 'groq', secret: GOOD })).status).toBe(403);
  });
});

describe('OpenRouter connect (PKCE)', () => {
  it('builds the link with S256, state, cap and expiry, then exchanges the code once', async () => {
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    const { url } = (await c.post('/api/keyring/openrouter/start', { label: 'Hive', limitUsd: 5, expiration: '30-days' })).json;
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://openrouter.ai/auth');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('callback_url')).toBe('https://hive.test/keyring/openrouter');
    expect(u.searchParams.get('limit')).toBe('5.00');
    expect(u.searchParams.get('expiration')).toBe('30-days');
    const state = u.searchParams.get('state')!;
    expect(url).not.toContain('verifier');
    // Another person can't finish my flow.
    expect((await m.c.post('/api/keyring/openrouter/finish', { code: 'good-code', state })).json.error).toBe('expired');
    const state2 = state; // still usable by its owner
    const done = await c.post('/api/keyring/openrouter/finish', { code: 'good-code', state: state2 });
    expect(done.json.entry).toMatchObject({ provider: 'openrouter', status: 'ok', hint: '…1234' });
    const exchange = fake.calls.find((x) => x.url.endsWith('/auth/keys'))!;
    expect(exchange.body).toMatchObject({ code: 'good-code', code_challenge_method: 'S256' });
    expect(exchange.body.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await c.post('/api/keyring/openrouter/finish', { code: 'good-code', state: state2 })).json.error).toBe('expired'); // single use
  });
});

describe('connecting is easy and honest', () => {
  /** xAI as it really answers: 400 for a wrong key (echoing part of it), 403 when the team has no credits. */
  const xai = (mode: 'bad' | 'nocredit' | 'ok') => (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith('https://api.x.ai/')) return fakeProviders().fetch(input, init);
    const key = new Headers(init.headers).get('authorization')!.slice(7);
    if (mode === 'bad') return new Response(JSON.stringify({ code: 'Client specified an invalid argument', error: `Incorrect API key provided: ${key.slice(0, 10)}***. You can obtain an API key from https://console.x.ai.` }), { status: 400 });
    if (mode === 'nocredit') return new Response(JSON.stringify({ error: 'Your newly created team doesn’t have any credits yet.' }), { status: 403 });
    return new Response(JSON.stringify({ data: [{ id: 'grok-chat' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const KEY = 'xai-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';

  it('a wrong xAI key is refused with xAI’s own words, and the key is never echoed', async () => {
    await t.cleanup(); t = await makeApp({}, { fetch: xai('bad') });
    const { c } = await setupOwner(t);
    const r = await c.post('/api/keyring', { provider: 'xai', secret: KEY });
    expect(r.status).toBe(400);
    expect(r.json.message).toMatch(/xAI · Grok rejected the key: “Incorrect API key provided: xai-…/);
    expect(r.json.message).not.toContain('AbCdEf');
  });

  it('an xAI key without credits says so instead of “try again later”', async () => {
    await t.cleanup(); t = await makeApp({}, { fetch: xai('nocredit') });
    const { c } = await setupOwner(t);
    const r = await c.post('/api/keyring', { provider: 'xai', secret: KEY });
    expect(r.json.message).toMatch(/doesn’t have any credits yet/);
  });

  it('paste any key: Hive works out whose it is and checks it only there', async () => {
    await t.cleanup(); t = await makeApp({}, { fetch: xai('ok') });
    const { c } = await setupOwner(t);
    const r = (await c.post('/api/keyring/detect', { secret: KEY })).json;
    expect(r).toMatchObject({ provider: 'xai', name: 'xAI · Grok', ok: true, costsMoney: true, models: 1, sample: ['grok-chat'] });
    expect((await c.post('/api/keyring/detect', { secret: 'sk-or-v1-abcdefghijklmnopqrstuvwxyz' })).json.guesses).toEqual(['openrouter']);
    expect((await c.post('/api/keyring/detect', { secret: 'sk-proj-abcdefghijklmnopqrstuvwxyz' })).json.guesses).toEqual(['openai']);
    expect((await c.post('/api/keyring/detect', { secret: 'gsk_abcdefghijklmnopqrstuvwxyz' })).json.guesses).toEqual(['groq']);
    const unknown = (await c.post('/api/keyring/detect', { secret: 'mystery-key-123456789' })).json;
    expect(unknown).toEqual({ provider: null, guesses: [] });
    // “grok” finds xAI in the catalog.
    const cat = (await c.get('/api/catalog')).json.providers;
    expect(cat.find((p: any) => p.aka?.includes('grok')).id).toBe('xai');
  });
});
