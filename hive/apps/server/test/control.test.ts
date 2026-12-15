import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { backups, sessions } from '../src/db/schema.js';
import { Client, invite, makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(() => t.cleanup());

const fakeGithub = (calls: string[]): typeof fetch => (async (url: string) => {
  calls.push(String(url));
  return new Response(JSON.stringify({ id: 42, slug: 'hive-hive-test', owner: { login: 'acme' }, html_url: 'https://github.com/apps/hive-hive-test', client_id: 'Iv1.x', client_secret: 'cs', webhook_secret: 'whsec-123', pem: '-----BEGIN RSA PRIVATE KEY-----\nx\n-----END RSA PRIVATE KEY-----' }), { status: 201 });
}) as unknown as typeof fetch;

describe('GitHub App (manifest flow)', () => {
  it('creates the app from a single-use state, stores its secrets sealed, and checks webhook signatures', async () => {
    const calls: string[] = [];
    t = await makeApp({}, { fetch: fakeGithub(calls) });
    const { c } = await setupOwner(t);
    const m = await c.post('/api/admin/github/manifest', {});
    expect(m.status).toBe(200);
    expect(m.json.manifest.redirect_url).toBe('https://hive.test/api/github/callback');
    expect(m.json.manifest.default_permissions.administration).toBeUndefined();
    const state = new URL(m.json.action).searchParams.get('state')!;
    const anon = new Client(t.app); // GitHub's redirect arrives without our Strict cookie
    expect((await anon.get(`/api/github/callback?code=abc123&state=wrong-state-value`)).status).toBe(403);
    const m2 = await c.post('/api/admin/github/manifest', {});
    const state2 = new URL(m2.json.action).searchParams.get('state')!;
    void state;
    const cb = await anon.get(`/api/github/callback?code=abc123&state=${state2}`);
    expect(cb.status).toBe(302);
    expect(calls[0]).toBe('https://api.github.com/app-manifests/abc123/conversions');
    expect((await anon.get(`/api/github/callback?code=abc123&state=${state2}`)).status).toBe(403); // single use
    expect((await c.get('/api/admin/github')).json).toMatchObject({ connected: true, slug: 'hive-hive-test' });
    expect(JSON.stringify(t.app.hive.db.$client.prepare("select value from settings where key='github.app'").get())).not.toContain('whsec-123');

    const body = JSON.stringify({ action: 'opened', repository: { full_name: 'acme/hivedev' } });
    const send = (sig: string) => t.app.inject({ method: 'POST', url: '/api/github/webhook', payload: body, headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-hub-signature-256': sig } });
    expect((await send('sha256=00')).statusCode).toBe(403);
    expect((await send('sha256=' + createHmac('sha256', 'whsec-123').update(body).digest('hex'))).statusCode).toBe(200);
  });
  it('only the owner can start it', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const a = await invite(c, 'admin', 'adi');
    expect((await a.c.post('/api/admin/github/manifest', {})).status).toBe(403);
  });
});

describe('backups', () => {
  it('makes an encrypted backup, verifies it, and lets a token pull it', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const b = (await c.post('/api/admin/backups')).json.backup;
    const file = join(t.dir, 'backups', b.file);
    expect(readFileSync(file).includes(Buffer.from('SQLite format'))).toBe(false);
    expect((await c.post(`/api/admin/backups/${b.id}/verify`)).json).toMatchObject({ ok: true, integrity: 'ok', users: 1 });
    const { token } = (await c.post('/api/admin/backups/pull-token')).json;
    expect((await t.app.inject({ url: '/api/backups/latest', headers: { authorization: 'Bearer nope' } })).statusCode).toBe(401);
    const pulled = await t.app.inject({ url: '/api/backups/latest', headers: { authorization: `Bearer ${token}` } });
    expect(pulled.statusCode).toBe(200);
    expect(pulled.rawPayload.equals(readFileSync(file))).toBe(true);
    // Tampering is caught by the restore test.
    const buf = readFileSync(file); buf[buf.length - 1]! ^= 1; writeFileSync(file, buf);
    expect((await c.post(`/api/admin/backups/${b.id}/verify`)).json.ok).toBe(false);
  });
  it('keeps at most 5 manual backups and needs step-up', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    for (let i = 0; i < 7; i++) await c.post('/api/admin/backups');
    expect(t.app.hive.db.select().from(backups).all()).toHaveLength(5);
    expect(readdirSync(join(t.dir, 'backups')).filter((f) => f.endsWith('.hivebak'))).toHaveLength(5);
    t.app.hive.db.update(sessions).set({ stepUpAt: 0 }).run();
    expect((await c.post('/api/admin/backups')).json.error).toBe('step_up_required');
  });
});

describe('Control Room', () => {
  it('reports health with the hosting countdown and the ₹0 guard', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const h = (await c.get('/api/admin/health')).json;
    expect(h.hosting).toMatchObject({ endsOn: '', daysLeft: null, showReminder: false });
    expect(typeof h.memory.used).toBe('number');
    expect(h.cost).toMatchObject({ allowPaid: false, paidSourcesOn: 0, spentMonthUsd: 0 });
    const m = await invite(c, 'member', 'mia');
    expect((await m.c.get('/api/admin/health')).status).toBe(403);
  });
  it('break-glass signs everyone else out and pauses runs', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    expect((await c.post('/api/admin/break-glass')).json.sessionsEnded).toBe(1);
    expect((await m.c.get('/api/auth/me')).status).toBe(401);
    expect((await c.get('/api/auth/me')).status).toBe(200);
    expect((await c.get('/api/admin/settings')).json.runsPaused).toBe(true);
  });
  it('break-glass also stops runs, blocks new ones, and revokes temporary tokens; resume lifts the pause', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    const db = t.app.hive.db.$client;
    const now = Date.now();
    db.prepare("insert into projects (id, owner_id, name, repo, installation_id, default_branch, rules, created_at) values ('p1', (select id from users where username = 'owner'), 'shop', 'acme/shop', 1, 'main', '{}', ?)").run(now);
    db.prepare("insert into work_orders (id, version, project_id, user_id, title, body, hash, created_at) values ('wo1', 1, 'p1', (select id from users where username = 'owner'), 'T', '{}', 'h', ?)").run(now);
    db.prepare("insert into runs (id, work_order_id, version, project_id, user_id, kind, title, stage, state, branch, memo, turns, started_at, updated_at) values ('r1', 'wo1', 1, 'p1', (select id from users where username = 'owner'), 'work', 'T', 'ci', 'waiting', 'hive/r1', '{}', 0, ?, ?)").run(now, now);
    expect((await m.c.post('/api/bridges/pair-code')).status).toBe(200);
    await c.post('/api/admin/backups/pull-token');
    expect(t.app.hive.db.$client.prepare("select count(*) n from challenges where kind = 'bridge'").get()).toMatchObject({ n: 1 });

    const bg = (await c.post('/api/admin/break-glass')).json;
    expect(bg).toMatchObject({ ok: true, runsStopped: 1, pairingCodes: 1, pullToken: 1 });
    expect(db.prepare("select state from runs where id = 'r1'").get()).toMatchObject({ state: 'cancelled' });
    expect(db.prepare("select count(*) n from challenges where kind = 'bridge'").get()).toMatchObject({ n: 0 });
    expect((await c.get('/api/admin/backups')).json.pullToken).toBe(false);
    // Nothing new starts, from any door.
    expect(() => t.app.hive.engine.create('x', { id: 'wo1', version: 1, projectId: 'p1', title: 'T' } as never, { bridgeId: null, folderId: null })).toThrow(/paused after break-glass/);
    // Resume needs a fresh check, then runs may start again.
    expect((await c.post('/api/admin/resume')).json.ok).toBe(true);
    expect((await c.get('/api/admin/settings')).json.runsPaused).toBe(false);
  });
});
