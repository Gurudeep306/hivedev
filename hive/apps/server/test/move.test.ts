// Hive moving to a new address (the cut-over): passkeys from the old address, the GitHub webhook, the Control Room card.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { syncWebhook } from '../src/github/addresses.js';
import { lockKeys, passkeys, vaultItems } from '../src/db/schema.js';
import { SoftPasskey } from './authenticator.js';
import { FakeGitHub } from './fake-github.js';
import { Client, PASSWORD } from './helpers.js';
import { readFileSync } from 'node:fs';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function boot(dir: string, origin: string, fetch?: typeof globalThis.fetch) {
  return buildApp(loadConfig({ HIVE_ORIGIN: origin, HIVE_DATA_DIR: dir } as NodeJS.ProcessEnv, {}), { fetch });
}
const client = (app: Awaited<ReturnType<typeof boot>>, origin: string) => {
  const c = new Client(app);
  const req = c.req.bind(c);
  c.req = (m, u, b, h = {}) => req(m, u, b, { origin, ...h });
  return c;
};

describe('moving Hive to a new address', () => {
  it('keeps old passkeys listed but unusable, asks for a new one, and password sign-in still works', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hive-move-')); dirs.push(dir);
    // 1. On the preview address: set up, add a passkey.
    let app = await boot(dir, 'https://new.hivedev.in');
    let c = client(app, 'https://new.hivedev.in');
    const setupCode = readFileSync(join(dir, 'setup-code'), 'utf8').trim();
    expect((await c.post('/api/setup', { setupCode, username: 'gurudeep', displayName: 'Gurudeep', password: PASSWORD })).status).toBe(200);
    const old = new SoftPasskey('new.hivedev.in', 'https://new.hivedev.in');
    const o = await c.post('/api/passkeys/register/options');
    expect((await c.post('/api/passkeys/register/verify', { challengeId: o.json.challengeId, response: old.register(o.json.options) })).status).toBe(200);
    // A passkey lock made with it, with nothing locked yet.
    const uid = (await c.get('/api/auth/me')).json.user.id as string;
    app.hive.db.insert(lockKeys).values({ userId: uid, passkeyId: Buffer.from(old.id).toString('base64url'), salt: Buffer.alloc(32), wrapped: Buffer.alloc(60) } as never).run();
    expect(app.hive.db.select().from(passkeys).get()!.rpId).toBe('new.hivedev.in');
    await app.close();

    // 2. The same data under hivedev.in.
    app = await boot(dir, 'https://hivedev.in');
    c = client(app, 'https://hivedev.in');
    const signIn = await c.post('/api/auth/login', { username: 'gurudeep', password: PASSWORD });
    expect(signIn.status).toBe(200);
    const me = (await c.get('/api/auth/me')).json;
    expect(me).toMatchObject({ passkeys: 0, oldPasskeys: 1, site: 'hivedev.in' });
    const list = (await c.get('/api/passkeys')).json;
    expect(list.site).toBe('hivedev.in');
    expect(list.passkeys[0]).toMatchObject({ site: 'new.hivedev.in', here: false });
    // The old passkey can't sign in here, and says why.
    const lo = await c.post('/api/passkeys/login/options');
    const bad = await c.post('/api/passkeys/login/verify', { challengeId: lo.json.challengeId, response: old.assert(lo.json.options, 'https://hivedev.in') });
    expect(bad.status).toBe(401);
    expect(bad.json.message).toContain('made for new.hivedev.in');
    // Step-up by passkey isn't offered; the lock made only with the old passkey (nothing locked) is gone.
    expect((await c.post('/api/passkeys/stepup/options')).json.message).toContain('another address');
    expect(app.hive.db.select().from(lockKeys).all()).toHaveLength(0);
    // A new passkey for hivedev.in works.
    const fresh = new SoftPasskey('hivedev.in', 'https://hivedev.in');
    const ro = await c.post('/api/passkeys/register/options');
    expect((await c.post('/api/passkeys/register/verify', { challengeId: ro.json.challengeId, response: fresh.register(ro.json.options) })).status).toBe(200);
    expect((await c.get('/api/auth/me')).json).toMatchObject({ passkeys: 1, oldPasskeys: 1 });
    const c2 = client(app, 'https://hivedev.in');
    const lo2 = await c2.post('/api/passkeys/login/options');
    expect((await c2.post('/api/passkeys/login/verify', { challengeId: lo2.json.challengeId, response: fresh.assert(lo2.json.options, 'https://hivedev.in') })).status).toBe(200);
    await app.close();
  });

  it('keeps a lock that still guards locked keys', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hive-move-')); dirs.push(dir);
    let app = await boot(dir, 'https://new.hivedev.in');
    const c = client(app, 'https://new.hivedev.in');
    const setupCode = readFileSync(join(dir, 'setup-code'), 'utf8').trim();
    await c.post('/api/setup', { setupCode, username: 'gurudeep', displayName: 'Gurudeep', password: PASSWORD });
    const pk = new SoftPasskey('new.hivedev.in', 'https://new.hivedev.in');
    const o = await c.post('/api/passkeys/register/options');
    await c.post('/api/passkeys/register/verify', { challengeId: o.json.challengeId, response: pk.register(o.json.options) });
    const uid = (await c.get('/api/auth/me')).json.user.id as string;
    app.hive.db.insert(lockKeys).values({ userId: uid, passkeyId: Buffer.from(pk.id).toString('base64url'), salt: Buffer.alloc(32), wrapped: Buffer.alloc(60) } as never).run();
    app.hive.db.insert(vaultItems).values({ id: 'v1', userId: uid, kind: 'api-key', name: 'x', sealed: Buffer.alloc(40), locked: true, updatedAt: Date.now() }).run();
    await app.close();
    app = await boot(dir, 'https://hivedev.in');
    expect(app.hive.db.select().from(lockKeys).all()).toHaveLength(1); // never thrown away while something depends on it
    await app.close();
  });

  it('moves the GitHub webhook to the new address and shows the two callbacks to change', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hive-move-')); dirs.push(dir);
    const gh = new FakeGitHub();
    const app = await buildApp(loadConfig({ HIVE_ORIGIN: 'https://hivedev.in', HIVE_DATA_DIR: join(dir, 'data'), HIVE_GITHUB_API: 'https://api.github.test' } as NodeJS.ProcessEnv, {}), { fetch: gh.fetch });
    gh.connect(app);
    const c = client(app, 'https://hivedev.in');
    const setupCode = readFileSync(join(dir, 'data', 'setup-code'), 'utf8').trim();
    await c.post('/api/setup', { setupCode, username: 'gurudeep', displayName: 'Gurudeep', password: PASSWORD });
    expect((await syncWebhook(app.hive))).toMatchObject({ webhook: 'fixed', was: 'https://new.hivedev.in/api/github/webhook' });
    expect(gh.hookUrl).toBe('https://hivedev.in/api/github/webhook');
    expect((await c.post('/api/admin/github/addresses')).json.check).toMatchObject({ webhook: 'ok' });
    const card = (await c.get('/api/admin/github')).json;
    expect(card.addresses).toEqual({ webhook: 'https://hivedev.in/api/github/webhook', setupUrl: 'https://hivedev.in/api/github/callback', callbackUrl: 'https://hivedev.in/api/github/oauth' });
    expect(card.settingsUrl).toBe('https://github.com/settings/apps/hive-test');
    await app.close();
  });
});
