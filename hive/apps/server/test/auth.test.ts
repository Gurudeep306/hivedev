import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { sessions, users } from '../src/db/schema.js';
import { SoftPasskey } from './authenticator.js';
import { Client, invite, makeApp, ORIGIN, PASSWORD, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t.cleanup());

const expireStepUp = () => t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 11 * 60_000 }).run();

async function addPasskey(c: Client) {
  const pk = new SoftPasskey('hive.test', ORIGIN);
  const o = await c.post('/api/passkeys/register/options');
  expect(o.status).toBe(200);
  const v = await c.post('/api/passkeys/register/verify', { challengeId: o.json.challengeId, response: pk.register(o.json.options), name: 'Test key' });
  expect(v.status).toBe(200);
  return pk;
}
async function passkeyLogin(c: Client, pk: SoftPasskey, origin?: string) {
  const o = await c.post('/api/passkeys/login/options');
  return c.post('/api/passkeys/login/verify', { challengeId: o.json.challengeId, response: pk.assert(o.json.options, origin) });
}

describe('first-run setup', () => {
  it('needs the setup code, creates the owner once, then removes the code', async () => {
    const c = new Client(t.app);
    expect((await c.get('/api/setup')).json.needsSetup).toBe(true);
    const bad = await c.post('/api/setup', { setupCode: 'not-the-code-at-all', username: 'x1', displayName: 'X', password: PASSWORD });
    expect(bad.status).toBe(403);
    const { c: owner, recoveryCodes } = await setupOwner(t);
    expect(recoveryCodes).toHaveLength(10);
    expect((await owner.get('/api/auth/me')).json.user.role).toBe('owner');
    expect(existsSync(join(t.dir, 'setup-code'))).toBe(false);
    expect((await c.get('/api/setup')).json.needsSetup).toBe(false);
    const again = await c.post('/api/setup', { setupCode: 'anything-long-enough', username: 'x2', displayName: 'X', password: PASSWORD });
    expect(again.status).toBe(403);
  });
  it('rejects weak passwords with a clear message', async () => {
    const r = await new Client(t.app).post('/api/setup', { setupCode: 'whatever-whatever', username: 'gd', displayName: 'G', password: 'short' });
    expect(r.status).toBe(400);
    expect(r.json.issues[0].message).toMatch(/12 characters/);
  });
});

describe('passwords and sessions', () => {
  it('signs in, signs out, and refuses wrong passwords', async () => {
    await setupOwner(t);
    const c = new Client(t.app);
    expect((await c.post('/api/auth/login', { username: 'owner', password: 'wrong password here' })).status).toBe(401);
    expect((await c.post('/api/auth/login', { username: 'nobody', password: PASSWORD })).status).toBe(401);
    expect((await c.post('/api/auth/login', { username: 'OwNer', password: PASSWORD })).status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(200);
    await c.post('/api/auth/logout');
    expect((await c.get('/api/auth/me')).status).toBe(401);
  });
  it('signs in with an email too, never when two accounts share it', async () => {
    const { c: owner } = await setupOwner(t);
    const db = t.app.hive.db;
    db.update(users).set({ email: 'Owner@Example.test' }).where(eq(users.username, 'owner')).run();
    const c = new Client(t.app);
    expect((await c.post('/api/auth/login', { username: 'owner@example.test', password: 'wrong password here' })).status).toBe(401);
    expect((await c.post('/api/auth/login', { username: ' OWNER@example.test ', password: PASSWORD })).status).toBe(200);
    // A second account with the same email: neither signs in by email; usernames still work.
    const m = await invite(owner, 'member', 'maya');
    db.update(users).set({ email: 'owner@example.test' }).where(eq(users.id, m.id)).run();
    expect((await new Client(t.app).post('/api/auth/login', { username: 'owner@example.test', password: PASSWORD })).status).toBe(401);
    expect((await new Client(t.app).post('/api/auth/login', { username: 'owner', password: PASSWORD })).status).toBe(200);
  });

  it('rate-limits password guessing', async () => {
    await setupOwner(t);
    const c = new Client(t.app);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await c.post('/api/auth/login', { username: 'owner', password: 'nope nope nope' })).status);
    expect(codes).toContain(429);
  });
  it('lists and revokes your own sessions', async () => {
    const { c } = await setupOwner(t);
    const other = new Client(t.app);
    await other.post('/api/auth/login', { username: 'owner', password: PASSWORD });
    const list = (await c.get('/api/sessions')).json.sessions;
    expect(list).toHaveLength(2);
    const notMe = list.find((s: any) => !s.current);
    expect((await c.del(`/api/sessions/${notMe.id}`)).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
  });
});

describe('passkeys', () => {
  it('registers a passkey and signs in with it (usernameless)', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const fresh = new Client(t.app);
    expect((await passkeyLogin(fresh, pk)).status).toBe(200);
    const me = (await fresh.get('/api/auth/me')).json;
    expect(me.user.username).toBe('owner');
    expect(me.passkeys).toBe(1);
  });
  it('refuses a passkey answer made for another site, and challenge reuse', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    expect((await passkeyLogin(new Client(t.app), pk, 'https://evil.example')).status).toBe(401);
    const fresh = new Client(t.app);
    const o = await fresh.post('/api/passkeys/login/options');
    const resp = pk.assert(o.json.options);
    expect((await fresh.post('/api/passkeys/login/verify', { challengeId: o.json.challengeId, response: resp })).status).toBe(200);
    expect((await fresh.post('/api/passkeys/login/verify', { challengeId: o.json.challengeId, response: resp })).status).toBe(400);
  });
  it('steps up with a passkey and protects the last sign-in method', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    expireStepUp();
    expect((await c.post('/api/auth/recovery-codes')).json.error).toBe('step_up_required');
    const o = await c.post('/api/passkeys/stepup/options');
    expect((await c.post('/api/passkeys/stepup/verify', { challengeId: o.json.challengeId, response: pk.assert(o.json.options) })).status).toBe(200);
    expect((await c.post('/api/auth/recovery-codes')).json.recoveryCodes).toHaveLength(10);
    expect((await c.del('/api/auth/password')).status).toBe(200);
    const id = (await c.get('/api/passkeys')).json.passkeys[0].id;
    expect((await c.del(`/api/passkeys/${encodeURIComponent(id)}`)).json.error).toBe('last_method');
  });
});

describe('recovery codes and step-up', () => {
  it('a recovery code signs you in once', async () => {
    const { recoveryCodes } = await setupOwner(t);
    const a = new Client(t.app);
    expect((await a.post('/api/auth/recovery', { username: 'owner', code: recoveryCodes[0]!.toLowerCase() })).status).toBe(200);
    expect((await new Client(t.app).post('/api/auth/recovery', { username: 'owner', code: recoveryCodes[0] })).status).toBe(401);
    expect((await a.get('/api/auth/me')).json.recoveryCodesLeft).toBe(9);
  });
  it('sensitive actions need a fresh check; a password check renews it', async () => {
    const { c } = await setupOwner(t);
    expireStepUp();
    expect((await c.post('/api/auth/password', { password: 'another long password' })).status).toBe(403);
    expect((await c.post('/api/auth/stepup/password', { password: 'wrong wrong wrong' })).status).toBe(401);
    expect((await c.post('/api/auth/stepup/password', { password: PASSWORD })).status).toBe(200);
    expect((await c.post('/api/auth/password', { password: 'another long password' })).status).toBe(200);
  });
});

describe('invites and roles', () => {
  it('owner invites; links work once; members cannot invite', async () => {
    const { c: owner } = await setupOwner(t);
    const inv = await owner.post('/api/invites', { role: 'member' });
    const tok = inv.json.url.split('/invite/')[1];
    expect((await new Client(t.app).get(`/api/invites/open/${tok}`)).json).toMatchObject({ valid: true, role: 'member' });
    const m = new Client(t.app);
    expect((await m.post(`/api/invites/open/${tok}/accept`, { username: 'asha', displayName: 'Asha' })).status).toBe(200);
    expect((await new Client(t.app).post(`/api/invites/open/${tok}/accept`, { username: 'ravi', displayName: 'Ravi' })).status).toBe(400);
    expect((await m.get('/api/auth/me')).json.user.role).toBe('member');
    expect((await m.post('/api/invites', { role: 'member' })).status).toBe(403);
    expect((await m.get('/api/admin/users')).status).toBe(403);
  });
  it('admins manage members but not admins; disabling ends sessions', async () => {
    const { c: owner } = await setupOwner(t);
    const admin = await invite(owner, 'admin', 'adi');
    const member = await invite(owner, 'member', 'mia');
    const admin2 = await invite(owner, 'admin', 'ana');
    expect((await admin.c.post('/api/invites', { role: 'admin' })).status).toBe(403);
    expect((await admin.c.patch(`/api/admin/users/${admin2.id}`, { role: 'member' })).status).toBe(403);
    expect((await admin.c.patch(`/api/admin/users/${member.id}`, { role: 'viewer' })).status).toBe(200);
    expect((await admin.c.post(`/api/admin/users/${member.id}/disable`)).status).toBe(200);
    expect((await member.c.get('/api/auth/me')).status).toBe(401);
    expect((await new Client(t.app).post('/api/auth/login', { username: 'mia', password: PASSWORD })).status).toBe(401);
    const users = (await owner.get('/api/admin/users')).json.users;
    expect(users).toHaveLength(4);
  });
  it('expired and revoked invites are refused', async () => {
    const { c: owner } = await setupOwner(t);
    const inv = await owner.post('/api/invites', { role: 'viewer' });
    await owner.del(`/api/invites/${inv.json.id}`);
    const tok = inv.json.url.split('/invite/')[1];
    expect((await new Client(t.app).get(`/api/invites/open/${tok}`)).json.valid).toBe(false);
  });
});

describe('sign-up', () => {
  it('is invite only until the owner opens it; open sign-up makes members only', async () => {
    const { c: owner } = await setupOwner(t);
    const stranger = new Client(t.app);
    expect((await stranger.get('/api/signup')).json).toMatchObject({ open: false, mode: 'invite' });
    expect((await stranger.post('/api/signup', { username: 'sam', displayName: 'Sam', password: PASSWORD })).status).toBe(403);

    // Only the owner opens it, with a fresh check.
    const { c: admin } = await invite(owner, 'admin', 'ada');
    expect((await admin.patch('/api/admin/signup', { open: true })).status).toBe(403);
    expireStepUp();
    expect((await owner.patch('/api/admin/signup', { open: true })).json.error).toBe('step_up_required');
    await owner.post('/api/auth/stepup/password', { password: PASSWORD });
    expect((await owner.patch('/api/admin/signup', { open: true })).json).toEqual({ open: true, mode: 'open' });

    const r = await stranger.post('/api/signup', { username: 'sam', displayName: 'Sam', password: PASSWORD, role: 'owner' });
    expect(r.status).toBe(200);
    expect((await stranger.get('/api/auth/me')).json.user).toMatchObject({ username: 'sam', role: 'member' });
    expect((await new Client(t.app).post('/api/signup', { username: 'sam', displayName: 'Sam 2', password: PASSWORD })).status).toBe(400);

    // Closing it again needs no extra check.
    expect((await owner.patch('/api/admin/signup', { open: false })).json).toEqual({ open: false, mode: 'invite' });
    expect((await new Client(t.app).post('/api/signup', { username: 'kim', displayName: 'Kim', password: PASSWORD })).status).toBe(403);
  });
});
