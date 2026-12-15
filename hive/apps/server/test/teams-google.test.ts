import { afterEach, describe, expect, it } from 'vitest';
import { Client, makeApp, PASSWORD, setupOwner } from './helpers.js';
import { markStepUpFor } from './step-up.js';
import { GOOGLE_TOKEN, GOOGLE_USERINFO } from '../src/auth/google.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());

/** A stand-in for Google: any code works; the person is whoever `who` says. */
function fakeGoogle(who: { sub: string; email: string; hd?: string }) {
  const fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u === GOOGLE_TOKEN) return new Response(JSON.stringify({ access_token: 'at', id_token: 'x' }), { status: 200 });
    if (u === GOOGLE_USERINFO) return new Response(JSON.stringify({ ...who, email_verified: true, name: 'Asha K' }), { status: 200 });
    return new Response('{}', { status: 404 });
  }) as typeof globalThis.fetch;
  return fetch;
}

async function roundTrip(c: Client, query = '') {
  const s = await c.get(`/api/auth/google/start${query}`);
  if (s.status !== 302) return { status: s.status, body: s.res.body };
  const state = new URL(String(s.res.headers.location)).searchParams.get('state')!;
  const cb = await c.get(`/api/auth/google/callback?state=${state}&code=abc`);
  return { status: cb.status, body: cb.res.body };
}

describe('Google sign-in and teams', () => {
  it('works end to end: setup, team domain join, join code, link, refusals', async () => {
    const who = { sub: 'g-1', email: 'asha@acme.in', hd: 'acme.in' };
    t = await makeApp({}, { fetch: fakeGoogle(who) });
    const { c } = await setupOwner(t);
    // Off until the owner adds a client.
    expect((await new Client(t.app).get('/api/auth/options')).json.google).toBe(false);
    expect((await roundTrip(new Client(t.app))).body).toContain('error=google_off');
    markStepUpFor(t.app, c, Date.now());
    expect((await c.req('PUT', '/api/admin/signin/google', { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'secret-value-1' })).status).toBe(200);

    // Team with a domain; free mail domains refused.
    const made = await c.post('/api/teams', { name: 'Acme', slug: 'acme' });
    expect(made.json.joinCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect((await c.patch('/api/teams/acme', { googleDomain: 'gmail.com' })).status).toBe(400);
    expect((await c.patch('/api/teams/acme', { googleDomain: 'acme.in' })).status).toBe(200);
    expect((await new Client(t.app).get('/api/teams/lookup/acme')).json).toMatchObject({ found: true, name: 'Acme', google: { domain: 'acme.in' } });
    const miss = await new Client(t.app).get('/api/teams/lookup/no-such-team');
    expect(miss.status).toBe(200);
    expect(miss.json).toMatchObject({ found: false });

    // Sign-up closed: a stranger can't get in through plain Google…
    expect((await roundTrip(new Client(t.app))).body).toContain('error=no_account');
    // …but can through the team whose domain they're at.
    const asha = new Client(t.app);
    expect((await roundTrip(asha, '?team=acme')).body).toContain('/teams/acme');
    expect((await asha.get('/api/auth/me')).json.user.email).toBe('asha@acme.in');
    expect((await asha.get('/api/teams')).json.teams[0]).toMatchObject({ slug: 'acme', role: 'member' });
    // A second Google sign-in finds the same account.
    expect((await roundTrip(new Client(t.app))).body).toContain('url=/');

    // State must match this browser.
    const s = await new Client(t.app).get('/api/auth/google/start');
    const state = new URL(String(s.res.headers.location)).searchParams.get('state')!;
    expect((await new Client(t.app).get(`/api/auth/google/callback?state=${state}&code=x`)).res.body).toContain('google_expired');

    // Join code: a new account with a password.
    const code = (await c.get('/api/teams/acme')).json.joinCode;
    const bo = new Client(t.app);
    expect((await bo.post('/api/teams/join/new', { code, username: 'bo', displayName: 'Bo', password: PASSWORD })).json.slug).toBe('acme');
    expect((await bo.post('/api/teams/join/new', { code: 'AAAA-AAAA', username: 'cy', displayName: 'Cy', password: PASSWORD })).status).toBe(400);
    // Members can't manage; a new code stops the old one.
    expect((await bo.post('/api/teams/acme/code')).status).toBe(403);
    await c.post('/api/teams/acme/code');
    expect((await new Client(t.app).post('/api/teams/code', { code })).status).toBe(400);
    // The last owner can't leave.
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    expect((await c.del(`/api/teams/acme/members/${ownerId}`)).status).toBe(400);
  });
});
