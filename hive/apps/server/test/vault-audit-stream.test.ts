import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessions, vaultItems } from '../src/db/schema.js';
import { Client, invite, makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t.cleanup());

describe('vault', () => {
  it('stores secrets encrypted and shows them only after a fresh check', async () => {
    const { c } = await setupOwner(t);
    const { id } = (await c.post('/api/vault', { name: 'OpenRouter', secret: 'sk-or-v1-abcdefghijklmnop1234' })).json;
    const raw = t.app.hive.db.select().from(vaultItems).get()!;
    expect(raw.sealed.toString('latin1')).not.toContain('abcdefghijkl');
    expect((await c.get('/api/vault')).json.items[0]).toMatchObject({ name: 'OpenRouter', hint: '…1234' });
    expect((await c.post(`/api/vault/${id}/reveal`)).json.secret).toBe('sk-or-v1-abcdefghijklmnop1234');
    t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 20 * 60_000 }).run();
    expect((await c.post(`/api/vault/${id}/reveal`)).json.error).toBe('step_up_required');
  });
  it('a sealed secret can’t be moved to another user or item', async () => {
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    await c.post('/api/vault', { name: 'A', secret: 'secret-number-one-xxxx' });
    const b = (await m.c.post('/api/vault', { name: 'B', secret: 'secret-number-two-yyyy' })).json.id;
    const a = t.app.hive.db.select().from(vaultItems).all().find((r) => r.name === 'A')!;
    t.app.hive.db.update(vaultItems).set({ sealed: a.sealed }).where((await import('drizzle-orm')).eq(vaultItems.id, b)).run();
    expect((await m.c.post(`/api/vault/${b}/reveal`)).status).toBe(500); // authentication tag fails; nothing leaks
  });
});

describe('tenant isolation', () => {
  it('no user can see or touch another user’s things', async () => {
    const { c: owner } = await setupOwner(t);
    const a = await invite(owner, 'member', 'asha');
    const b = await invite(owner, 'member', 'ravi');
    const item = (await a.c.post('/api/vault', { name: 'Mine', secret: 'top-secret-value-1234' })).json.id;
    expect((await b.c.get('/api/vault')).json.items).toHaveLength(0);
    expect((await owner.get('/api/vault')).json.items).toHaveLength(0); // admins can't list members' secrets either
    for (const [m, u, body] of [['POST', `/api/vault/${item}/reveal`, {}], ['PATCH', `/api/vault/${item}`, { name: 'x' }], ['DELETE', `/api/vault/${item}`, undefined]] as const) {
      expect((await b.c.req(m, u, body)).status, `${m} ${u}`).toBe(404);
      expect((await owner.req(m, u, body)).status, `owner ${m} ${u}`).toBe(404);
    }
    const aSession = (await a.c.get('/api/sessions')).json.sessions[0].id;
    expect((await b.c.del(`/api/sessions/${aSession}`)).status).toBe(404);
    expect((await b.c.get('/api/sessions')).json.sessions.every((s: any) => s.id !== aSession)).toBe(true);
    expect((await b.c.get('/api/audit/me')).json.entries.every((e: any) => e.actorId === b.id)).toBe(true);
  });
  it('viewers can’t store secrets; signed-out callers get 401 everywhere', async () => {
    const { c: owner } = await setupOwner(t);
    const v = await invite(owner, 'viewer', 'vik');
    expect((await v.c.post('/api/vault', { name: 'x', secret: 'y' })).status).toBe(403);
    const anon = new Client(t.app);
    for (const u of ['/api/auth/me', '/api/vault', '/api/sessions', '/api/passkeys', '/api/audit/me', '/api/admin/users', '/api/admin/audit', '/api/invites', '/api/stream']) expect((await anon.get(u)).status, u).toBe(401);
  });
});

describe('audit log', () => {
  it('records actions and exports safe CSV for admins only', async () => {
    const { c: owner } = await setupOwner(t);
    const m = await invite(owner, 'member', 'mia');
    await m.c.post('/api/vault', { name: '=HYPERLINK("x")', secret: 'abc-def-ghi-jkl' });
    const list = (await owner.get('/api/admin/audit?action=vault')).json.entries;
    expect(list[0]).toMatchObject({ action: 'vault.added', actor: 'mia' });
    const csv = await owner.get('/api/admin/audit?format=csv');
    expect(csv.res.headers['content-type']).toContain('text/csv');
    expect(csv.res.body).toContain('setup.complete');
    expect(csv.res.body).not.toMatch(/,=HYPERLINK/);
    expect((await m.c.get('/api/admin/audit')).status).toBe(403);
  });
});

describe('live stream', () => {
  function open(port: number, cookie: string, lastId?: number) {
    const chunks: string[] = [];
    let req!: ReturnType<typeof request>;
    const ready = new Promise<void>((resolve) => {
      req = request({ port, path: '/api/stream', headers: { cookie, ...(lastId ? { 'last-event-id': String(lastId) } : {}) } }, (res) => {
        res.setEncoding('utf8');
        res.on('data', (d: string) => { chunks.push(d); if (d.includes('event: hello')) resolve(); });
      });
      req.end();
    });
    return { ready, text: () => chunks.join(''), close: () => req.destroy() };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('delivers events to the right people and replays what was missed', async () => {
    const { c: owner } = await setupOwner(t);
    const m = await invite(owner, 'member', 'mia');
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const port = (t.app.server.address() as AddressInfo).port;
    const cookieOf = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const os = open(port, cookieOf(owner)), ms = open(port, cookieOf(m.c));
    await Promise.all([os.ready, ms.ready]);
    const mine = t.app.hive.bus.publish('run.update', { n: 1 }, { userId: m.id });
    t.app.hive.bus.publish('admin.only', { n: 2 }, 'admins');
    await wait(50);
    expect(ms.text()).toContain('event: run.update');
    expect(ms.text()).not.toContain('admin.only');
    expect(os.text()).toContain('admin.only');
    expect(os.text()).not.toContain('run.update');
    ms.close();
    t.app.hive.bus.publish('run.update', { n: 3 }, { userId: m.id });
    const again = open(port, cookieOf(m.c), mine.id);
    await again.ready; await wait(50);
    expect(again.text()).toContain('"n":3');
    expect(again.text()).not.toContain('"n":1');
    os.close(); again.close();
  });
});

