import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { Client, invite, makeApp, PASSWORD, setupOwner } from './helpers.js';
import { markStepUpFor } from './step-up.js';
import { TURNSTILE_VERIFY, houseCap, isThrowaway } from '../src/auth/safety.js';
import { ledger, users } from '../src/db/schema.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());

/** Stand-ins for GitHub (any code; the person is `gh`) and Cloudflare Turnstile ('human' passes). No real calls. */
const gh = { id: 77, login: 'kiran-dev', name: 'Kiran', email: 'kiran@acme.in' };
const turnstileCalls: string[] = [];
const fake = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  if (String(url) === TURNSTILE_VERIFY) {
    const tok = new URLSearchParams(String(init?.body)).get('response')!;
    turnstileCalls.push(tok);
    return json({ success: tok === 'human' });
  }
  if (u.pathname === '/login/oauth/access_token') {
    const b = JSON.parse(String(init?.body));
    return b.client_secret === 'a'.repeat(40) ? json({ access_token: 'gho_signin', token_type: 'bearer' }) : json({ error: 'incorrect_client_credentials' });
  }
  const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
  if (auth !== 'Bearer gho_signin') return json({ message: 'Bad credentials' }, 401);
  if (u.pathname === '/user') return json({ id: gh.id, login: gh.login, name: gh.name });
  if (u.pathname === '/user/emails') return json([{ email: 'old@acme.in', primary: false, verified: true }, { email: gh.email, primary: true, verified: true }]);
  return json({}, 404);
}) as typeof globalThis.fetch;

async function github(c: Client, query = '') {
  const s = await c.get(`/api/auth/github/start${query}`);
  if (s.status !== 302) return s.res.body;
  const loc = String(s.res.headers.location);
  if (!loc.includes('/login/oauth/authorize')) return loc;
  const state = new URL(loc).searchParams.get('state')!;
  return (await c.get(`/api/auth/github/callback?state=${state}&code=abc`)).res.body;
}

describe('Sign-up and safety', () => {
  it('invite only, open, and with approval; approve, turn down, ban and unban', async () => {
    t = await makeApp({}, { fetch: fake });
    const { c } = await setupOwner(t);
    const join = (u: string) => new Client(t.app).post('/api/signup', { username: u, displayName: u, password: PASSWORD });
    expect((await new Client(t.app).get('/api/signup')).json).toMatchObject({ mode: 'invite', open: false, turnstile: null });
    expect((await join('ana')).status).toBe(403);

    markStepUpFor(t.app, c, Date.now());
    expect((await c.patch('/api/admin/signup', { mode: 'approval' })).json.mode).toBe('approval');
    const ana = await join('ana');
    expect(ana.json).toMatchObject({ ok: true, pending: true });
    const login = (u: string) => new Client(t.app).post('/api/auth/login', { username: u, password: PASSWORD });
    const waiting = await login('ana');
    expect(waiting.status).toBe(403);
    expect(waiting.json.message).toMatch(/waiting for an admin/);
    const people = (await c.get('/api/admin/users')).json.users;
    const anaRow = people.find((u: any) => u.username === 'ana');
    expect(anaRow.pendingAt).toBeTruthy();
    expect((await c.get('/api/inbox')).json.items.some((i: any) => /ana asked to join/.test(i.title))).toBe(true);
    expect((await c.post(`/api/admin/users/${anaRow.id}/enable`)).status).toBe(400); // approve, not enable
    expect((await c.post(`/api/admin/users/${anaRow.id}/approve`)).status).toBe(200);
    expect((await login('ana')).status).toBe(200);

    const bo = (await join('bo')).json;
    expect(bo.pending).toBe(true);
    const boId = (await c.get('/api/admin/users')).json.users.find((u: any) => u.username === 'bo').id;
    expect((await c.post(`/api/admin/users/${boId}/decline`)).status).toBe(200);
    expect(t.app.hive.db.select().from(users).where(eq(users.id, boId)).get()).toBeUndefined();

    // Ban: can't sign in, sees why; "enable" doesn't lift it; unban does.
    expect((await c.post(`/api/admin/users/${anaRow.id}/ban`, { reason: 'spam' })).status).toBe(200);
    const banned = await login('ana');
    expect(banned.status).toBe(403);
    expect(banned.json.message).toMatch(/banned/);
    expect((await c.get('/api/admin/users')).json.users.find((u: any) => u.id === anaRow.id).banReason).toBe('spam');
    expect((await c.post(`/api/admin/users/${anaRow.id}/enable`)).status).toBe(400);
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    expect((await c.post(`/api/admin/users/${ownerId}/ban`, {})).status).toBe(400);
    expect((await c.post(`/api/admin/users/${anaRow.id}/unban`)).status).toBe(200);
    expect((await login('ana')).status).toBe(200);

    // Members can't do any of this.
    const m = await invite(c, 'member', 'mo');
    expect((await m.c.post(`/api/admin/users/${anaRow.id}/approve`)).status).toBe(403);
    expect((await m.c.get('/api/admin/signin')).status).toBe(403);

    // Open: straight in.
    expect((await c.patch('/api/admin/signup', { mode: 'open' })).json.mode).toBe('open');
    expect((await join('cy')).json).toMatchObject({ ok: true, needsPasskey: true });
  });

  it('Turnstile: off until keys are set, then sign-up needs a passing check', async () => {
    t = await makeApp({}, { fetch: fake });
    const { c } = await setupOwner(t);
    markStepUpFor(t.app, c, Date.now());
    await c.patch('/api/admin/signup', { mode: 'open' });
    expect(String((await new Client(t.app).get('/api/signup')).res.headers['content-security-policy'])).not.toContain('cloudflare');
    expect((await c.req('PUT', '/api/admin/signin/turnstile', { siteKey: 'nope', secret: 'nope' })).status).toBe(400);
    expect((await c.req('PUT', '/api/admin/signin/turnstile', { siteKey: '0x4AAAAAAAsite-key', secret: '0x4AAAAAAAsecret-key' })).status).toBe(200);
    const pub = await new Client(t.app).get('/api/signup');
    expect(pub.json.turnstile).toBe('0x4AAAAAAAsite-key');
    expect(String(pub.res.headers['content-security-policy'])).toContain('https://challenges.cloudflare.com');
    expect(JSON.stringify((await c.get('/api/admin/signin')).json)).not.toContain('secret-key');
    const join = (u: string, turnstile?: string) => new Client(t.app).post('/api/signup', { username: u, displayName: u, password: PASSWORD, turnstile });
    expect((await join('ana')).json.error).toBe('bot_check');
    expect((await join('ana', 'robot')).json.error).toBe('bot_check');
    expect((await join('ana', 'human')).status).toBe(200);
    expect(turnstileCalls).toEqual(['robot', 'human']);
  });

  it('GitHub sign-in, throwaway emails and banned emails', async () => {
    t = await makeApp({}, { fetch: fake });
    const { c } = await setupOwner(t);
    expect((await new Client(t.app).get('/api/auth/options')).json.github).toBe(false);
    expect(await github(new Client(t.app))).toContain('error=github_off');
    markStepUpFor(t.app, c, Date.now());
    expect((await c.req('PUT', '/api/admin/signin/github', { clientId: 'Ov23liSignIn0001', clientSecret: 'short' })).status).toBe(400);
    expect((await c.req('PUT', '/api/admin/signin/github', { clientId: 'Ov23liSignIn0001', clientSecret: 'a'.repeat(40) })).status).toBe(200);
    expect((await new Client(t.app).get('/api/auth/options')).json.github).toBe(true);

    // Invite only: a stranger can't make an account.
    expect(await github(new Client(t.app))).toContain('error=no_account');
    await c.patch('/api/admin/signup', { mode: 'open' });

    // Throwaway domains (built-in and the admin's own) are refused.
    expect(isThrowaway(t.app.hive, 'x@mailinator.com')).toBe(true);
    expect(isThrowaway(t.app.hive, 'x@eu.yopmail.com')).toBe(true);
    expect(isThrowaway(t.app.hive, 'x@acme.in')).toBe(false);
    expect((await c.req('PUT', '/api/admin/signin/safety', { blockThrowaway: true, extraDomains: ['@acme.in', 'not a domain'], newDays: 7, newDailyFree: 30 })).json.safety.extraDomains).toEqual(['acme.in']);
    expect(await github(new Client(t.app))).toContain('error=throwaway');
    await c.req('PUT', '/api/admin/signin/safety', { blockThrowaway: true, extraDomains: [], newDays: 7, newDailyFree: 30 });

    // In, with the verified primary email; the next time it finds the same account.
    const k = new Client(t.app);
    expect(await github(k)).toContain('url=/?welcome=1');
    const me = (await k.get('/api/auth/me')).json.user;
    expect(me).toMatchObject({ email: 'kiran@acme.in', username: 'kiran' });
    expect(await github(new Client(t.app))).toContain('url=/');

    // Banned: the linked GitHub account and the email can't come back.
    await c.post(`/api/admin/users/${me.id}/ban`, { reason: 'abuse' });
    expect(await github(new Client(t.app))).toContain('error=banned');
    gh.id = 78; // a fresh GitHub account with the same email
    expect(await github(new Client(t.app))).toContain('error=banned');
    gh.id = 77;

    // With approval: GitHub sign-ups wait too.
    await c.patch('/api/admin/signup', { mode: 'approval' });
    gh.id = 79; gh.email = 'lee@acme.in'; gh.login = 'lee';
    expect(await github(new Client(t.app))).toContain('/sign-in?waiting=1');
    expect(await github(new Client(t.app))).toContain('error=waiting');
  });

  it('new accounts get a small daily allowance on Hive free', async () => {
    t = await makeApp({}, { fetch: fake });
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'nia');
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    expect(houseCap(t.app.hive, ownerId)).toBeNull(); // the owner is never capped
    const add = (n: number) => t.app.hive.db.insert(ledger).values(Array.from({ length: n }, () => ({ userId: m.id, provider: 'house', model: 'x', purpose: 'chat', status: 'ok' as const }))).run();
    add(3);
    expect(houseCap(t.app.hive, m.id)).toMatchObject({ used: 3, limit: 30 });
    await c.req('PUT', '/api/admin/signin/safety', { blockThrowaway: true, extraDomains: [], newDays: 7, newDailyFree: 0 });
    expect(houseCap(t.app.hive, m.id)).toBeNull(); // 0 = no cap
    await c.req('PUT', '/api/admin/signin/safety', { blockThrowaway: true, extraDomains: [], newDays: 7, newDailyFree: 3 });
    const { sourcesFor } = await import('../src/chat/chat.js');
    const house = (await sourcesFor(t.app.hive, m.id)).find((s) => s.kind === 'house');
    expect(house && 'capped' in house && house.capped).toMatchObject({ used: 3, limit: 3 });
    // An account older than the window is not capped.
    t.app.hive.db.update(users).set({ createdAt: Date.now() - 8 * 864e5 }).where(eq(users.id, m.id)).run();
    expect(houseCap(t.app.hive, m.id)).toBeNull();
  });
});
