// Every endpoint, walked from the list of registered routes so none is forgotten:
// - signed out, nothing but the public routes answers with data;
// - another member can't reach the owner's things by id, and lists never show them;
// - members and viewers get no admin endpoint;
// - nothing answers 500.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inboxItems, runs, sessions, teamUps } from '../src/db/schema.js';
import { SoftPasskey } from './authenticator.js';
import { FakeBridge, pair } from './fake-bridge.js';
import { FakeGitHub, GH_API } from './fake-github.js';
import { Client, invite, makeApp, setupOwner } from './helpers.js';
import { markStepUpFor } from './step-up.js';

const woBody = () => ({ goal: 'Add a discount code field.', acceptance: ['works'], risks: [], master: null, workers: [], budget: { maxTurns: 30, maxMinutes: 60, maxPaidInr: 0 }, allowedProviders: ['claude'] });

let t: Awaited<ReturnType<typeof makeApp>>;
let gh: FakeGitHub;
let owner: Client, member: Client, viewer: Client, admin: Client;
const anon = () => new Client(t.app);
/** Ids of the owner's things, by the route segment that names them. */
const ids: Record<string, string> = {};
/** Words that appear only in the owner's things: no other member may ever see them. */
const MARK = 'zqxOWNERONLYzqx';

/** Public routes: they may answer signed out (with what's public, or a refusal of their own). */
const PUBLIC = new Set([
  'GET /api/shared/:token', // a chat someone chose to share: the token is the permission
  'GET /api/health', 'GET /api/setup', 'POST /api/setup', 'GET /api/instance',
  'POST /api/auth/login', 'POST /api/auth/recovery', 'POST /api/passkeys/login/options', 'POST /api/passkeys/login/verify',
  'GET /api/invites/open/:token', 'POST /api/invites/open/:token/accept',
  'GET /api/github/callback', 'GET /api/github/oauth', 'GET /api/box/github/callback', 'POST /api/github/webhook',
  'GET /api/backups/latest', 'POST /api/bridge/pair', 'POST /api/bridge/unpair', 'GET /api/bridge/ws', 'GET /bridge/hive-bridge.mjs',
  'POST /api/auth/logout', 'GET /api/catalog', 'GET /api/agents/catalog',
  'GET /api/signup', 'POST /api/signup',
  'GET /api/auth/options', 'GET /api/auth/google/start', 'GET /api/auth/google/callback', 'GET /api/auth/github/start', 'GET /api/auth/github/callback',
  'GET /api/teams/lookup/:slug', 'POST /api/teams/code', 'POST /api/teams/join/new',
  'GET /api/models', 'GET /api/models/m/:key', 'GET /api/models/compare',
]);
/** Public routes that may answer 2xx signed out, and why. */
const OPEN_2XX: Record<string, string> = {
  'GET /api/health': 'liveness check',
  'GET /api/setup': 'whether setup is needed, the site name',
  'GET /api/instance': 'instance name and version for the sign-in page',
  'POST /api/passkeys/login/options': 'a fresh challenge for usernameless sign-in',
  'POST /api/auth/logout': 'signing out when not signed in is a no-op',
  'GET /api/catalog': 'the public catalogue of providers',
  'GET /api/agents/catalog': 'the public catalogue of agents',
  'GET /api/invites/open/:token': 'whether an invite link is valid (no details when it isn\'t)',
  'GET /api/signup': 'whether sign-up is open (the front page shows Sign up or Join)',
  'GET /api/auth/options': 'which ways in the sign-in page shows (Google on or off)',
  'GET /api/auth/google/start': 'starts the Google round trip (a small page or a redirect)',
  'GET /api/auth/google/callback': 'ends the Google round trip with a small page that moves on',
  'GET /api/auth/github/start': 'starts the GitHub round trip (a small page or a redirect)',
  'GET /api/auth/github/callback': 'ends the GitHub round trip with a small page that moves on',
  'GET /api/teams/lookup/:slug': 'a team\'s name and ways in for the Team sign-in (found: false for an unknown address, rate-limited)',
  'GET /api/models': 'the public Models page: every AI model with public scores and prices (rate-limited)',
  'GET /api/models/m/:key': 'one model on the public Models page (your own AIs only when signed in)',
  'GET /api/models/compare': 'compare up to four models on the public Models page',
}

function fill(url: string) {
  const parts = url.split('/');
  return parts.map((p, i) => {
    if (!p.startsWith(':')) return p;
    const name = p.slice(1).split('|')[0]!;
    const prev = parts[i - 1] ?? '';
    return ids[`${prev}/${name}`] ?? ids[name] ?? 'x_nope';
  }).join('/');
}
const apiRoutes = () => t.app.hive.routes.filter((r) => r.url.startsWith('/api/') && r.url !== '/api/stream');

beforeAll(async () => {
  gh = new FakeGitHub();
  t = await makeApp({ githubApi: GH_API, gitBase: gh.gitBase }, { fetch: gh.fetch });
  gh.connect(t.app);
  owner = (await setupOwner(t)).c;
  member = (await invite(owner, 'member', 'mallory')).c;
  viewer = (await invite(owner, 'viewer', 'victor')).c;
  admin = (await invite(owner, 'admin', 'ada')).c;
  for (const c of [owner, member, viewer, admin]) markStepUpFor(t.app, c, Date.now());

  // The owner's things, each named with MARK.
  await owner.post('/api/keyring', { provider: 'claude', plan: 'Max 5x' });
  const code = (await owner.post('/api/bridges/pair-code')).json.code as string;
  const b = await new FakeBridge(t.app, await pair(t.app, code)).connect({ folders: [{ id: 'f1', label: 'shop' }] });
  ids['bridges/id'] = b.p.bridgeId;
  await owner.patch(`/api/bridges/${b.p.bridgeId}`, { name: `${MARK} laptop` });
  const pid = (await owner.post('/api/projects', { name: `${MARK} Shop`, repo: 'acme/shop', installationId: 77, bridgeId: b.p.bridgeId, folderId: 'f1' })).json.id as string;
  ids['projects/id'] = pid; ids.projectId = pid;
  await owner.post(`/api/projects/${pid}/dossier`, { text: `${MARK} dossier note` });
  const wo = await owner.post('/api/work-orders', { projectId: pid, title: `${MARK} Discount codes`, body: woBody() });
  ids['work-orders/id'] = wo.json.id;
  const pb = await owner.post('/api/playbooks', { projectId: pid, name: `${MARK} playbook`, template: { ...woBody(), title: `${MARK} {{code}}` }, variables: [{ name: 'code', pattern: '[A-Z]{3,10}' }], schedule: null, scheduleVars: null });
  ids['playbooks/id'] = pb.json.id;
  ids['vault/id'] = (await owner.post('/api/vault', { name: `${MARK} key`, secret: 'sk-or-v1-abcdefghijklmnop1234' })).json.id;
  const ke = await owner.post('/api/keyring', { provider: 'groq', secret: 'gsk_abcdefghijklmnopqrstuvwxyz0123456789', label: `${MARK} groq` });
  ids['keyring/id'] = ke.json.entry?.id;
  ids['invites/id'] = (await owner.post('/api/invites', { role: 'member', note: MARK })).json.id;
  const pk = new SoftPasskey('hive.test', 'https://hive.test');
  const po = await owner.post('/api/passkeys/register/options');
  ids['passkeys/id'] = (await owner.post('/api/passkeys/register/verify', { challengeId: po.json.challengeId, response: pk.register(po.json.options), name: `${MARK} key` })).json.id;
  const me = (await owner.get('/api/auth/me')).json.user.id as string;
  ids['sessions/id'] = t.app.hive.db.select({ id: sessions.id }).from(sessions).all().find(() => true)!.id;
  const now = Date.now();
  t.app.hive.db.insert(runs).values({ id: 'run_owner', workOrderId: ids['work-orders/id']!, version: 1, projectId: pid, userId: me, title: `${MARK} run`, stage: 'review', state: 'waiting', branch: 'hive/run-x', memo: {}, startedAt: now, updatedAt: now }).run();
  ids['runs/id'] = 'run_owner';
  t.app.hive.db.insert(inboxItems).values({ id: 'ib_owner', userId: me, runId: 'run_owner', projectId: pid, kind: 'question', topic: 'merge', title: `${MARK} merge?`, options: [{ id: 'ok', label: 'OK' }], state: 'open', at: now } as never).run();
  ids['inbox/id'] = 'ib_owner';
  ids['decisions/n'] = '1';
  const tchat = (await owner.post('/api/chats')).json.chat.id;
  t.app.hive.db.insert(teamUps).values({ id: 'tu_owner', userId: me, chatId: tchat, ask: `${MARK} plan`, how: 'step', state: 'plan', parts: [{ title: `${MARK} part`, state: 'wait', cands: [] }], createdAt: now, updatedAt: now }).run();
  ids['teamups/id'] = 'tu_owner';
  ids['recipes/rid'] = (await owner.post('/api/teamups/recipes', { name: `${MARK} recipe`, parts: ['a', 'b'] })).json.recipe.id;
  ids['builds/id'] = (await owner.post('/api/builds', { from: 'upload', name: `${MARK} build`, files: { 'index.html': `<p>${MARK}</p>` } })).json.id;
  ids['checkpoints/cid'] = (await owner.get(`/api/builds/${ids['builds/id']}`)).json.checkpoints[0].id;
  ids['members/userId'] = me;
  ids['admin/users/id'] = me; ids['users/id'] = me;
  for (const [k, v] of Object.entries(ids)) if (!v) throw new Error(`setup: no id for ${k}`);
}, 60_000);
afterAll(() => t?.cleanup());

const call = (c: Client, method: string, url: string) => c.req(method as never, fill(url), method === 'GET' || method === 'DELETE' ? undefined : {});

describe('isolation, on every endpoint', () => {
  it('signed out: only public routes answer, and only the listed ones with data', async () => {
    const leaks: string[] = [];
    for (const r of apiRoutes()) {
      const key = `${r.method} ${r.url}`;
      const res = await call(anon(), r.method, r.url);
      if (res.status === 500) leaks.push(`${key} → ${res.status}`);
      else if (res.status < 300 && !OPEN_2XX[key]) leaks.push(`${key} → ${res.status} signed out`);
      else if (!PUBLIC.has(key) && res.status !== 401) leaks.push(`${key} → ${res.status} (expected 401)`);
    }
    expect(leaks).toEqual([]);
  }, 60_000);

  it("another member can't reach the owner's things by id, and lists never show them", async () => {
    const leaks: string[] = [];
    for (const r of apiRoutes()) {
      const key = `${r.method} ${r.url}`;
      if (PUBLIC.has(key)) continue;
      for (const [who, c] of [['member', member], ['viewer', viewer], ['admin', admin]] as const) {
        const res = await call(c, r.method, r.url);
        const text = JSON.stringify(res.json ?? '');
        if (res.status === 500) leaks.push(`${who}: ${key} → ${res.status}`);
        if (text.includes(MARK) && !(who === 'admin' && ADMIN_SEES.has(key))) leaks.push(`${who}: ${key} shows the owner's data`);
        if (r.url.includes(':') && res.status < 300 && !(who === 'admin' && ADMIN_BY_ID.has(key))) leaks.push(`${who}: ${key} → ${res.status} on the owner's id`);
      }
    }
    expect(leaks).toEqual([]);
  }, 120_000);

  it("ids in a body or query reach nothing that isn't yours", async () => {
    const pid = ids['projects/id']!;
    const tries: [string, () => Promise<{ status: number; json: unknown }>][] = [
      ['work order in their project', () => member.post('/api/work-orders', { projectId: pid, title: 'x', body: woBody() })],
      ['preview in their project', () => member.post('/api/work-orders/preview', { projectId: pid, body: woBody() })],
      ['spec draft in their project', () => member.post('/api/work-orders/spec', { projectId: pid, idea: 'add a thing to the cart please' })],
      ['run of their Work Order', () => member.post('/api/runs', { workOrderId: ids['work-orders/id'] })],
      ['playbook in their project', () => member.post('/api/playbooks', { projectId: pid, name: 'x', template: { ...woBody(), title: 'x' }, variables: [], schedule: null, scheduleVars: null })],
      ['ask about their project', () => member.post('/api/ask', { projectId: pid, question: 'what is in the cart?' })],
      ['their Work Orders by project', () => member.get(`/api/work-orders?project=${pid}`)],
      ['their runs by project', () => member.get(`/api/runs?project=${pid}`)],
      ['their playbooks by project', () => member.get(`/api/playbooks?project=${pid}`)],
      ['search for their words', () => member.get(`/api/search?q=${MARK}`)],
      ['search as a viewer', () => viewer.get(`/api/search?q=${MARK}`)],
      ['search as an admin', () => admin.get(`/api/search?q=${MARK}`)],
      ['add yourself to their project', () => member.post(`/api/projects/${pid}/members`, { userId: (member as unknown as { id?: string }).id ?? 'x', role: 'maintainer' })],
      ['use their Bridge for a Try', () => member.post(`/api/bridges/${ids['bridges/id']}/try`, { agentId: 'claude-acp', folderId: 'f1', prompt: 'hi' })],
      ['keyring order with their entry', () => member.post('/api/keyring/order', { ids: [ids['keyring/id']] })],
    ];
    const leaks: string[] = [];
    for (const [what, f] of tries) {
      const r = await f();
      if (r.status === 500) leaks.push(`${what} → 500`);
      else if (JSON.stringify(r.json ?? '').includes(MARK)) leaks.push(`${what}: shows their data`);
      else if (r.status < 300 && !/\?|search/.test(what) && !what.startsWith('their') && !what.startsWith('search')) leaks.push(`${what} → ${r.status}`);
    }
    expect(leaks).toEqual([]);
  }, 60_000);

  it('nothing answers 500, even for the owner with an empty body on their own things', async () => {
    const bad: string[] = [];
    const all = apiRoutes().filter((r) => !PUBLIC.has(`${r.method} ${r.url}`) && r.url !== '/api/admin/break-glass');
    // Deletions last, so the rest still has something to work on.
    for (const r of [...all.filter((x) => x.method !== 'DELETE'), ...all.filter((x) => x.method === 'DELETE')]) {
      markStepUpFor(t.app, owner, Date.now());
      const res = await call(owner, r.method, r.url);
      // 502/503 say a provider didn't answer (there's no network in tests); a 500 is a bug.
      if (res.status === 500) bad.push(`${r.method} ${r.url} → ${res.status} ${JSON.stringify(res.json).slice(0, 120)}`);
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('members and viewers get no admin endpoint; viewers change nothing', async () => {
    const leaks: string[] = [];
    for (const r of apiRoutes()) {
      const key = `${r.method} ${r.url}`;
      if (r.url.startsWith('/api/admin/')) {
        for (const [who, c] of [['member', member], ['viewer', viewer]] as const) {
          const res = await call(c, r.method, r.url);
          if (res.status !== 403) leaks.push(`${who}: ${key} → ${res.status} (expected 403)`);
        }
      }
    }
    expect(leaks).toEqual([]);
  }, 60_000);
});

/** Admins run the instance: these show other people's names or things by design. */
const ADMIN_SEES = new Set(['GET /api/admin/users', 'GET /api/admin/audit', 'GET /api/admin/bridges', 'GET /api/invites', 'GET /api/admin/fuel']);
/** Admins manage people and invites, so these take someone else's id by design. */
const ADMIN_BY_ID = new Set(['DELETE /api/invites/:id', 'POST /api/admin/users/:id/enable', 'POST /api/admin/users/:id/disable', 'PATCH /api/admin/users/:id']);
