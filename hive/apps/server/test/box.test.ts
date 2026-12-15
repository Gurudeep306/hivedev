import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { boxTiming } from '../src/box/box.js';
import { bridges } from '../src/db/schema.js';
import type { PlanInfo } from '../src/bridge/protocol.js';
import { BOX_CLIENT, BOX_SECRET_VALUE, FakeGitHub, GH_API } from './fake-github.js';
import { FakeBridge, pair } from './fake-bridge.js';
import { invite, makeApp, setupOwner, type Client } from './helpers.js';
import { markStepUpFor } from './step-up.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let gh: FakeGitHub;
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));
const PLAN: PlanInfo = { id: 'claude-1a2b3c4d', cli: 'claude', label: 'Work', installed: true, signedIn: 'yes', version: '2.1.0', detail: null, limits: [], limitsAt: null };
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  gh = new FakeGitHub();
  t = await makeApp({ githubApi: GH_API, githubWeb: GH_API, gitBase: gh.gitBase }, { fetch: gh.fetch });
  boxTiming.wakeMs = 3000; boxTiming.pollMs = 20;
});
afterEach(async () => { await t?.cleanup(); });

async function ownerSetsUp(c: Client) {
  markStepUpFor(t.app, c, Date.now());
  const r = await c.req('PUT', '/api/admin/box', { clientId: BOX_CLIENT, clientSecret: BOX_SECRET_VALUE, repo: 'acme/hive', ref: 'main' });
  expect(r.status).toBe(200);
}
async function connect(c: Client) {
  const { url } = (await c.post('/api/box/github')).json;
  const state = new URL(url).searchParams.get('state')!;
  return t.app.inject({ method: 'GET', url: `/api/box/github/callback?code=box-code&state=${state}` });
}

describe('Cloud box', () => {
  it('only an owner sets up the OAuth app, after confirming it is them; the secret never comes back', async () => {
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mia');
    expect((await m.c.get('/api/box')).json.available).toBe(false);
    expect((await m.c.req('PUT', '/api/admin/box', { clientId: BOX_CLIENT, clientSecret: BOX_SECRET_VALUE, repo: 'acme/hive', ref: 'main' })).status).toBe(403);
    markStepUpFor(t.app, c, 0);
    expect((await c.req('PUT', '/api/admin/box', { clientId: BOX_CLIENT, clientSecret: BOX_SECRET_VALUE, repo: 'acme/hive', ref: 'main' })).json.error).toBe('step_up_required');
    await ownerSetsUp(c);
    const a = (await c.get('/api/admin/box')).json;
    expect(a).toMatchObject({ configured: true, clientId: BOX_CLIENT, repo: 'acme/hive', ref: 'main', callback: 'https://hive.test/api/box/github/callback' });
    expect(JSON.stringify(a)).not.toContain(BOX_SECRET_VALUE);
    // Changing the branch keeps the sealed secret.
    expect((await c.req('PUT', '/api/admin/box', { clientId: BOX_CLIENT, repo: 'acme/hive', ref: 'box' })).status).toBe(200);
    expect((await m.c.get('/api/box')).json.available).toBe(true);
  });

  it('connects GitHub with the codespace scope through a single-use state', async () => {
    const { c } = await setupOwner(t);
    await ownerSetsUp(c);
    const m = await invite(c, 'member', 'mia');
    const { url } = (await m.c.post('/api/box/github')).json;
    const u = new URL(url);
    expect(u.searchParams.get('scope')).toBe('codespace');
    expect(u.searchParams.get('client_id')).toBe(BOX_CLIENT);
    const state = u.searchParams.get('state')!;
    const r = await t.app.inject({ method: 'GET', url: `/api/box/github/callback?code=box-code&state=${state}` });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('/keyring?box=connected');
    expect((await t.app.inject({ method: 'GET', url: `/api/box/github/callback?code=box-code&state=${state}` })).statusCode).toBe(403);
    expect((await m.c.get('/api/box')).json.github.login).toBe('box-user');
    // The owner (another person) has no GitHub here.
    expect((await c.get('/api/box')).json.github).toBeNull();
    // Without the scope, nothing is kept.
    gh.boxScope = 'read:user';
    expect((await connect(c)).statusCode).toBe(403);
    expect((await c.get('/api/box')).json.github).toBeNull();
  });

  it('makes the box with a sealed pair code, pairs it, wakes it for a plan chat, then stops and deletes it', async () => {
    const { c } = await setupOwner(t);
    await ownerSetsUp(c);
    await connect(c);

    markStepUpFor(t.app, c, 0);
    expect((await c.post('/api/box')).json.error).toBe('step_up_required');
    markStepUpFor(t.app, c, Date.now());
    const made = await c.post('/api/box');
    expect(made.status).toBe(200);
    const cs = [...gh.codespaces.values()][0]!;
    expect(cs).toMatchObject({ repo: 'acme/hive', ref: 'main', devcontainer: '.devcontainer/hive-box/devcontainer.json', machine: 'basicLinux32gb', idle: 30 });
    expect((await c.post('/api/box')).status).toBe(409); // one per person

    // The secret holds this Hive's address and a fresh code, only for this repository.
    const secret = (await gh.openSecret('HIVE_PAIR'))!;
    expect(gh.codespaceSecrets.get('HIVE_PAIR')!.repos).toEqual([555]);
    const [origin, code] = secret.split(' ');
    expect(origin).toBe('https://hive.test');
    // A normal pair code made later doesn't cancel the box's.
    await c.post('/api/bridges/pair-code');
    const p = await pair(t.app, code!, 'Hive cloud box');
    await tick();
    expect(gh.codespaceSecrets.has('HIVE_PAIR')).toBe(false); // used up, so taken off GitHub
    let box = (await c.get('/api/box')).json.box;
    expect(box).toMatchObject({ bridgeId: p.bridgeId, state: 'Starting', online: false });

    // The box's Bridge reports a plan account, then the box goes to sleep.
    const first = await new FakeBridge(t.app, p).connect({ plans: [PLAN] });
    first.close();
    await first.until(() => !t.app.hive.bridges.isOnline(p.bridgeId));
    const src = `plan:${p.bridgeId}:${PLAN.id}`;
    expect(((await c.get('/api/chat/sources')).json.sources ?? []).map((s: { id: string }) => s.id)).toContain(src);

    // Picking it wakes the box: GitHub starts it, its Bridge connects, the plan answers.
    gh.codespaces.get(cs.name)!.state = 'Shutdown';
    gh.onCodespaceStart = () => {
      void new FakeBridge(t.app, p).connect({ plans: [PLAN] }).then((b) => {
        b.handlers['plan.ask'] = (cmd) => {
          const askId = (cmd.args as { askId: string }).askId;
          setTimeout(() => { b.send({ t: 'event', event: { kind: 'text', sessionId: askId, text: 'Hello from your box.' } }); b.send({ t: 'event', event: { kind: 'stop', sessionId: askId, stopReason: 'end_turn' } }); }, 10);
          return {};
        };
      });
    };
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: src }));
    expect(ev.find((e) => e.t === 'waking')?.source).toBe('Claude · Work');
    expect(ev.find((e) => e.t === 'done')?.message.text).toBe('Hello from your box.');
    expect(gh.calls).toContain(`POST /user/codespaces/${cs.name}/start`);

    expect((await c.post('/api/box/stop')).status).toBe(200);
    expect(gh.codespaces.get(cs.name)!.state).toBe('Shutdown');

    // Pair again puts a new code on GitHub.
    markStepUpFor(t.app, c, Date.now());
    expect((await c.post('/api/box/pair')).status).toBe(200);
    expect(await gh.openSecret('HIVE_PAIR')).toMatch(/^https:\/\/hive\.test [A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Delete: the box goes from GitHub, its Bridge is removed here.
    expect((await c.del('/api/box')).status).toBe(200);
    expect(gh.codespaces.size).toBe(0);
    expect(gh.codespaceSecrets.has('HIVE_PAIR')).toBe(false);
    expect(t.app.hive.db.select().from(bridges).where(eq(bridges.id, p.bridgeId)).get()!.revokedAt).not.toBeNull();
    box = (await c.get('/api/box')).json.box;
    expect(box).toBeNull();
  });

  it('says so when the box does not wake in time, and forgets a box deleted on GitHub', async () => {
    const { c } = await setupOwner(t);
    await ownerSetsUp(c);
    await connect(c);
    markStepUpFor(t.app, c, Date.now());
    await c.post('/api/box');
    const code = (await gh.openSecret('HIVE_PAIR'))!.split(' ')[1]!;
    const p = await pair(t.app, code);
    const b = await new FakeBridge(t.app, p).connect({ plans: [PLAN] });
    b.close();
    await b.until(() => !t.app.hive.bridges.isOnline(p.bridgeId));
    boxTiming.wakeMs = 200;
    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: `plan:${p.bridgeId}:${PLAN.id}` }));
    expect(ev.at(-1)).toMatchObject({ t: 'error' });
    expect(ev.at(-1).message).toContain('cloud box');

    gh.codespaces.clear(); // deleted on github.com
    expect((await c.get('/api/box')).json.box).toBeNull();
    expect(t.app.hive.db.select().from(bridges).where(eq(bridges.id, p.bridgeId)).get()!.revokedAt).not.toBeNull();
  });
});
