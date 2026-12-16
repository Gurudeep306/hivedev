import { afterEach, describe, expect, it } from 'vitest';
import { invite, makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
afterEach(async () => t?.cleanup());

/** A project with a Work Order and a finished run, owned by `userId`. */
function seedWork(userId: string) {
  const db = t.app.hive.db.$client, now = Date.now();
  db.prepare("insert into projects (id, owner_id, name, repo, installation_id, default_branch, rules, created_at) values ('p1', ?, 'shop', 'acme/shop', 1, 'main', '{}', ?)").run(userId, now);
  db.prepare("insert into project_members (project_id, user_id, role, added_at) values ('p1', ?, 'owner', ?)").run(userId, now);
  db.prepare("insert into work_orders (id, version, project_id, user_id, title, body, hash, created_at, signed_by, signed_at) values ('wo1', 1, 'p1', ?, 'T', '{}', 'h', ?, ?, ?)").run(userId, now, userId, now);
  db.prepare("insert into runs (id, work_order_id, version, project_id, user_id, kind, title, stage, state, branch, memo, turns, started_at, ended_at, updated_at) values ('r1', 'wo1', 1, 'p1', ?, 'work', 'T', 'done', 'done', 'hive/r1', '{}', 0, ?, ?, ?)").run(userId, now, now, now);
}

describe('admin: people', () => {
  it('lists anyone’s sessions and ends one; admins can’t touch the owner', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const mia = await invite(c, 'member', 'mia');
    const ada = await invite(c, 'admin', 'ada');
    const list = (await c.get(`/api/admin/users/${mia.id}/sessions`)).json.sessions;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ method: expect.any(String), current: false });
    expect((await c.del(`/api/admin/users/${mia.id}/sessions/${list[0].id}`)).json.ok).toBe(true);
    expect((await mia.c.get('/api/auth/me')).status).toBe(401);
    // An admin can neither see nor end the owner's sessions.
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    expect((await ada.c.get(`/api/admin/users/${ownerId}/sessions`)).status).toBe(403);
    const ownerSessions = (await c.get(`/api/admin/users/${ownerId}/sessions`)).json.sessions;
    expect((await ada.c.del(`/api/admin/users/${ownerId}/sessions/${ownerSessions[0].id}`)).status).toBe(403);
    // Members see none of it.
    expect((await (await invite(c, 'member', 'bo')).c.get(`/api/admin/users/${ownerId}/sessions`)).status).toBe(403);
  });

  it('exports one person as JSON, with secrets named but not included', async () => {
    t = await makeApp({}, { fetch: fakeProviders().fetch });
    const { c } = await setupOwner(t);
    const mia = await invite(c, 'member', 'mia');
    expect((await mia.c.post('/api/keyring', { provider: 'groq', secret: GOOD, label: 'mine' })).status).toBe(200);
    const r = await c.get(`/api/admin/users/${mia.id}/export`);
    expect(r.status).toBe(200);
    expect(r.res.headers['content-disposition']).toContain('hive-mia-export.json');
    const text = JSON.stringify(r.json);
    expect(r.json.person).toMatchObject({ username: 'mia', role: 'member' });
    expect(r.json.tables.users[0].password_hash).toBe('[not exported]');
    expect(r.json.tables.keyring_entries).toHaveLength(1);
    expect(r.json.tables.vault_items[0].sealed).toBe('[not exported]');
    expect(text).not.toContain(GOOD);
    expect((await mia.c.get(`/api/admin/users/${mia.id}/export`)).status).toBe(403);
  });

  it('deletes a person after handing their projects, Work Orders and runs to someone you pick', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const mia = await invite(c, 'member', 'mia');
    const bo = await invite(c, 'member', 'bo');
    const viewer = await invite(c, 'viewer', 'vi');
    seedWork(mia.id);
    expect((await c.req('DELETE', `/api/admin/users/${mia.id}`, { handTo: viewer.id })).status).toBe(400); // a viewer can't take over
    const r = await c.req('DELETE', `/api/admin/users/${mia.id}`, { handTo: bo.id });
    expect(r.json).toMatchObject({ ok: true, handedTo: 'bo', projects: 1, workOrders: 1, runs: 1 });
    const db = t.app.hive.db.$client;
    expect(db.prepare("select owner_id from projects where id = 'p1'").get()).toEqual({ owner_id: bo.id });
    expect(db.prepare("select user_id, signed_by from work_orders where id = 'wo1'").get()).toEqual({ user_id: bo.id, signed_by: bo.id });
    expect(db.prepare("select user_id from runs where id = 'r1'").get()).toEqual({ user_id: bo.id });
    expect(db.prepare("select role from project_members where project_id = 'p1' and user_id = ?").get(bo.id)).toEqual({ role: 'owner' });
    expect(db.prepare('select count(*) n from users where id = ?').get(mia.id)).toEqual({ n: 0 });
    expect((await mia.c.get('/api/auth/me')).status).toBe(401);
    const log = (await c.get('/api/admin/audit?action=user.deleted')).json.entries;
    expect(log[0]).toMatchObject({ action: 'user.deleted', target: mia.id });
    // Nobody deletes the owner, or themselves.
    const ownerId = (await c.get('/api/auth/me')).json.user.id;
    expect((await c.req('DELETE', `/api/admin/users/${ownerId}`, { handTo: bo.id })).status).toBe(400);
  });

  it('filters the audit log by date', async () => {
    t = await makeApp();
    const { c } = await setupOwner(t);
    const today = new Date().toISOString().slice(0, 10);
    expect((await c.get(`/api/admin/audit?from=${today}&to=${today}`)).json.entries.length).toBeGreaterThan(0);
    expect((await c.get('/api/admin/audit?to=2000-01-01')).json.entries).toEqual([]);
    expect((await c.get('/api/admin/audit?from=yesterday')).status).toBe(400);
  });

  it('shows the running version against the newest on the branch', async () => {
    const env = { ...process.env };
    Object.assign(process.env, { HIVE_COMMIT: 'a'.repeat(40), HIVE_REPO: 'https://github.com/acme/hive.git', HIVE_BRANCH: 'main', HIVE_ROOT: '/nonexistent' });
    try {
      const fake = (async (url: string) => {
        expect(url).toBe('https://api.github.com/repos/acme/hive/commits/main');
        return new Response(JSON.stringify({ sha: 'b'.repeat(40), commit: { message: 'Faster runs\n\nmore', committer: { date: '2026-12-15T08:00:00Z' } } }), { status: 200 });
      }) as typeof fetch;
      t = await makeApp({}, { fetch: fake });
      const { c } = await setupOwner(t);
      const v = (await c.get('/api/admin/version')).json;
      expect(v).toMatchObject({ running: 'a'.repeat(40), branch: 'main', repo: 'acme/hive', state: 'pending', newest: { sha: 'b'.repeat(40), message: 'Faster runs' } });
    } finally { process.env = env; }
  });
});
