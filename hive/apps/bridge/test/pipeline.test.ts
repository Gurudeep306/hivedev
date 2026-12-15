// The pipeline end to end: a real Hive server, the real Bridge, the fake ACP agent and a fake GitHub
// backed by real git repositories. No AI and no github.com.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config.js';
import { examResults } from '../../server/src/db/schema.js';
import { schedulePlaybooks } from '../../server/src/pipeline/playbooks.js';
import { FakeGitHub, GH_API } from '../../server/test/fake-github.js';
import { fakeModel } from './fake-model.js';
import { Link } from '../src/link.js';
import type { Config } from '../src/config.js';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
let app: Awaited<ReturnType<typeof buildApp>>, origin: string, dir: string, clone: string, cookie = '';
let link: Link, cfg: Config, gh: FakeGitHub, projectId: string, userId: string;
const KIMI_KEY = 'sk-kimi-test-key-1234567890';
const kimi = fakeModel('api.moonshot.ai', KIMI_KEY);

const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const until = async (fn: () => boolean | Promise<boolean>, ms = 20_000) => { const end = Date.now() + ms; while (!(await fn())) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 25)); } };
async function api(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, body?: unknown) {
  const r = await app.inject({ method, url, payload: body as object, headers: { 'x-hive': '1', origin, cookie } });
  const set = r.cookies.find((c) => c.name === 'hive');
  if (set) cookie = `hive=${set.value}`;
  return r.json();
}
const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).trim();

const body = (over: Record<string, unknown> = {}) => ({
  goal: 'Add discount codes to the cart total.', acceptance: ['discount(10, "TEN") is 9'], risks: [], master: null, workers: [],
  budget: { maxTurns: 30, maxMinutes: 60, maxPaidInr: 0 }, allowedProviders: ['claude', 'codex'], ...over,
});
async function startRun(title: string, b = body()) {
  const wo = await api('POST', '/api/work-orders', { projectId, title, body: b });
  if (!wo.id) throw new Error(JSON.stringify(wo));
  const v = (await api('GET', `/api/work-orders/${wo.id}`)).versions[0];
  const s = await api('POST', `/api/work-orders/${wo.id}/sign`, { version: v.version, hash: v.hash });
  if (!s.ok) throw new Error(JSON.stringify(s));
  const r = await api('POST', '/api/runs', { workOrderId: wo.id });
  if (!r.id) throw new Error(JSON.stringify(r));
  return r.id as string;
}
const run = (id: string) => api('GET', `/api/runs/${id}`);
const at = (id: string, stage: string, state?: string) => until(async () => { app.hive.engine.poll(); const r = (await run(id)).run; return r.stage === stage && (!state || r.state === state); });
const ended = (id: string) => until(async () => { app.hive.engine.poll(); return ['done', 'failed', 'cancelled'].includes((await run(id)).run.state); });
const rules = async (patch: Record<string, unknown>) => { const p = (await api('GET', `/api/projects/${projectId}`)).project; await app.inject({ method: 'PATCH', url: `/api/projects/${projectId}`, payload: { rules: { ...p.rules, ...patch } }, headers: { 'x-hive': '1', origin, cookie } }); };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hive-pipe-'));
  process.env.HIVE_BRIDGE_HOME = join(dir, 'bridge-home');
  gh = new FakeGitHub();
  clone = join(dir, 'shop');
  execFileSync('git', ['clone', '-q', gh.bare('acme/shop'), clone]);
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  app = await buildApp(loadConfig({ HIVE_ORIGIN: origin, HIVE_DATA_DIR: join(dir, 'data'), HIVE_RP_ID: '127.0.0.1' } as NodeJS.ProcessEnv, { githubApi: GH_API, gitBase: gh.gitBase, githubWeb: GH_API }), { fetch: (async (u: RequestInfo | URL, i?: RequestInit) => (await kimi.fetch(u, i)) ?? gh.fetch(u, i)) as typeof fetch });
  await app.listen({ port, host: '127.0.0.1' });
  gh.connect(app);
  const setupCode = readFileSync(join(dir, 'data', 'setup-code'), 'utf8').trim();
  await api('POST', '/api/setup', { setupCode, username: 'owner', displayName: 'Owner', password: 'correct horse battery staple' });
  userId = (await api('GET', '/api/auth/me')).user.id;
  await api('POST', '/api/keyring', { provider: 'claude', plan: 'Max 5x' });
  await api('POST', '/api/keyring', { provider: 'codex', plan: 'Plus' });
  const { code } = await api('POST', '/api/bridges/pair-code');
  const p = (await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'laptop', os: 'linux', version: '0.1.0', protocol: 1 } })).json();
  cfg = {
    origin, bridgeId: p.bridgeId, token: p.token, serverKey: p.serverKey, name: 'laptop',
    folders: [{ id: 'f_shop', label: 'shop', path: clone, commands: ['node', 'git'] }],
    agents: { 'claude-acp': { cmd: process.execPath, args: [FAKE] }, 'codex-acp': { cmd: process.execPath, args: [FAKE] } }, enabled: [], consents: {}, accounts: [],
  };
  link = new Link(cfg, { registryAgents: [], onStatus: () => undefined });
  await link.start();
  await until(() => app.hive.bridges.isOnline(cfg.bridgeId));
  await api('POST', `/api/bridges/${cfg.bridgeId}/check`);
  // Both agents passed the Master exam (the exam itself is tested elsewhere).
  for (const agentId of ['claude-acp', 'codex-acp']) app.hive.db.insert(examResults).values({ userId, bridgeId: cfg.bridgeId, agentId, version: '9.9.9', score: 1, passed: true, tasks: [], at: Date.now() }).run();
  projectId = (await api('POST', '/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77, bridgeId: cfg.bridgeId, folderId: 'f_shop' })).id;
}, 60_000);

afterAll(async () => { link?.stop(); await app?.close(); rmSync(dir, { recursive: true, force: true }); rmSync(gh.root, { recursive: true, force: true }); });

describe('pipeline: plan → build → evidence → push', () => {
  it('plans read-only, builds with commits, records evidence and decisions, pushes with a repo-limited token', async () => {
    const id = await startRun('Discount codes');
    await at(id, 'merge', 'paused');
    const r = await run(id);
    expect(r.run.masterAgent).toBe('claude-acp');
    expect(r.run.plan.map((p: { content: string }) => p.content)).toEqual(['Add discount() to src/cart.js', 'Test it']);
    // The plan stage couldn't write.
    const ev = (await api('GET', `/api/runs/${id}/events`)).events;
    expect(ev.some((e: { kind: string; data: { what?: string } }) => e.kind === 'blocked' && e.data.what?.includes('read-only'))).toBe(true);
    // Evidence: a commit with a real diff, then a push.
    const commit = r.evidence.find((e: { kind: string }) => e.kind === 'commit').data;
    expect(commit.files).toBe(2);
    expect(commit.commits).toBeGreaterThanOrEqual(1);
    const pushed = gh.sha('acme/shop', r.run.branch);
    expect(pushed).toBe(r.run.headSha);
    expect(git(gh.bare('acme/shop'), 'show', `${r.run.branch}:src/cart.js`)).toContain('discount');
    expect(gh.tokensIssued.every((t) => JSON.stringify(t.repos) === '["shop"]' || JSON.stringify(t.permissions) === '{"metadata":"read"}')).toBe(true);
    // The token never touched the clone's config.
    expect(readFileSync(join(clone, '.git', 'config'), 'utf8')).not.toContain('ghs_');
    // Decisions from the Master's last message.
    const d = (await api('GET', `/api/projects/${projectId}/decisions`)).decisions;
    expect(d[0]).toMatchObject({ number: 1, title: 'Round to paise', runId: id });
    // Steps timeline.
    expect(r.steps.map((s: { stage: string; status: string }) => `${s.stage}:${s.status}`).slice(0, 5)).toEqual(['plan:ok', 'build:ok', 'integrate:ok', 'evidence:ok', 'push:ok']);
    // The user's own checkout was never touched.
    expect(git(clone, 'status', '--porcelain')).toBe('');
    expect(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    await api('POST', `/api/runs/${id}/cancel`);
  }, 60_000);

  it('a worker that touches read-only files is sent back, then its branch is merged in', async () => {
    const id = await startRun('Discount docs', body({ workers: [{ agentId: 'codex-acp', task: 'Document discount codes [fake:readonly]', ownership: { owns: ['docs/'], mayEdit: [], readOnly: ['src/'] } }] }));
    await at(id, 'merge', 'paused');
    const r = await run(id);
    const own = r.evidence.filter((e: { kind: string }) => e.kind === 'ownership').map((e: { data: unknown }) => e.data);
    expect(own[0]).toMatchObject({ worker: 1, refused: ['src/cart.js'] });
    expect(own.at(-1)).toMatchObject({ worker: 1, refused: [] });
    const files = git(gh.bare('acme/shop'), 'ls-tree', '-r', '--name-only', r.run.branch);
    expect(files).toContain('docs/discount.md');
    expect(git(gh.bare('acme/shop'), 'show', `${r.run.branch}:src/cart.js`)).not.toContain('worker was here');
    await api('POST', `/api/runs/${id}/cancel`);
  }, 60_000);

  it('the agent’s questions become Inbox cards; your answer goes back to the agent', async () => {
    const id = await startRun('Discount with a question', body({ goal: 'Add discount codes to the cart total. [fake:ask]' }));
    let card: { id: string; options: { id: string }[] } | undefined;
    await until(async () => { card = (await api('GET', '/api/inbox')).items.find((i: { runId: string; topic: string }) => i.runId === id && i.topic === 'permission'); return !!card; });
    expect(card!.options.map((o) => o.id)).toEqual(['yes', 'no']);
    expect((await api('POST', `/api/inbox/${card!.id}/answer`, { optionId: 'nope' })).error).toBe('option');
    expect((await api('POST', `/api/inbox/${card!.id}/answer`, { optionId: 'yes' })).ok).toBe(true);
    expect((await api('POST', `/api/inbox/${card!.id}/answer`, { optionId: 'yes' })).error).toBe('answered');
    await at(id, 'merge', 'paused');
    await api('POST', `/api/runs/${id}/cancel`);
  }, 60_000);

  it('no changes is not "done": sent back once, then the run fails with the reason', async () => {
    const id = await startRun('Nothing to do', body({ goal: 'Add discount codes to the cart total. [fake:noop]' }));
    await until(async () => (await run(id)).run.state === 'failed');
    const r = await run(id);
    expect(r.run.note).toContain('made no changes');
    expect(r.steps.filter((s: { stage: string }) => s.stage === 'build').length).toBe(2);
  }, 60_000);

  it('CI failures go back to the Master with the annotations, then CI passes', async () => {
    gh.ciPlan = [[{ name: 'test', conclusion: 'failure', title: '1 test failed', summary: 'discount.test.js: expected 9, got 9.000001', annotations: [{ path: 'src/cart.js', line: 2, message: 'Rounding error' }] }], [{ name: 'test', conclusion: 'success', title: 'Coverage: 91%' }]];
    try {
      const id = await startRun('CI loop');
      await at(id, 'merge', 'paused');
      const r = await run(id);
      expect(r.run.ci).toMatchObject({ rounds: 1, checks: [{ name: 'test', conclusion: 'success' }] });
      const fix = (await api('GET', `/api/runs/${id}/events`)).events.find((e: { kind: string; data: { label?: string } }) => e.kind === 'turn' && e.data.label?.startsWith('Master fixes CI'));
      expect(fix).toBeTruthy();
      expect(r.steps.map((s: { stage: string }) => s.stage)).toEqual(['plan', 'build', 'integrate', 'evidence', 'push', 'ci', 'evidence', 'push', 'ci', 'guard', 'review', 'pr', 'merge']);
      expect(r.run.guard.coverage).toBe(91);
      expect(gh.sha('acme/shop', r.run.branch)).toBe(r.run.headSha);
      await api('POST', `/api/runs/${id}/cancel`);
    } finally { gh.ciPlan = [[{ name: 'test', conclusion: 'success' }]]; }
  }, 60_000);

  it('the test guard stops a skipped test until you decide', async () => {
    const id = await startRun('Skip guard', body({ goal: 'Add discount codes to the cart total. [fake:skip]' }));
    await at(id, 'guard', 'paused');
    let r = await run(id);
    expect(r.run.guard.hits).toEqual([{ kind: 'skip', file: 'test/discount.test.js', detail: '1 skip or focus marker added' }]);
    const card = r.inbox.find((i: { topic: string }) => i.topic === 'guard');
    expect(card.kind).toBe('review');
    // Undo: the Master puts the test back, and the guard is clean on the next pass.
    await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'undo' });
    await at(id, 'merge', 'paused');
    r = await run(id);
    expect(r.run.guard.hits).toEqual([]);
    expect(git(gh.bare('acme/shop'), 'show', `${r.run.branch}:test/discount.test.js`)).not.toContain('it.skip');
    await api('POST', `/api/runs/${id}/cancel`);

    // Approve: the run goes on, and the dossier says who allowed it.
    const id2 = await startRun('Skip guard approve', body({ goal: 'Add discount codes, keep it short. [fake:skip]' }));
    await at(id2, 'guard', 'paused');
    const c2 = (await run(id2)).inbox.find((i: { topic: string }) => i.topic === 'guard');
    await api('POST', `/api/inbox/${c2.id}/answer`, { optionId: 'approve', note: 'flaky on CI, tracked' });
    await at(id2, 'merge', 'paused');
    expect((await run(id2)).run.guard.approved).toBe(true);
    const dossier = (await api('GET', `/api/projects/${projectId}/dossier`)).entries;
    expect(dossier.some((d: { text: string }) => d.text.includes('approved') && d.text.includes('flaky on CI'))).toBe(true);
    await api('POST', `/api/runs/${id2}/cancel`);
  }, 90_000);

  it('a secret is never pushed: the Master removes it and the branch is squashed', async () => {
    const id = await startRun('Secret', body({ goal: 'Add discount codes to the cart total. [fake:secret]' }));
    await at(id, 'merge', 'paused');
    const r = await run(id);
    const ev = r.evidence.filter((e: { kind: string }) => e.kind === 'secrets').map((e: { data: unknown }) => e.data);
    expect(ev[0]).toMatchObject({ blocked: true, items: [{ kind: 'AWS access key', file: 'config.js' }] });
    expect(ev.at(-1)).toMatchObject({ squashed: true });
    const pushed = git(gh.bare('acme/shop'), 'log', '-p', `main..${r.run.branch}`);
    expect(pushed).not.toContain('AKIA');
    expect(pushed).toContain('discount');
    await api('POST', `/api/runs/${id}/cancel`);
  }, 60_000);

  it('another family reviews; the PR carries the evidence; you merge from the card; the deploy watch stays green', async () => {
    await rules({ healthUrl: 'https://shop.test/health' });
    app.hive.engine.timing.deployEveryMs = 20; app.hive.engine.timing.deployForMs = 150;
    try {
      const id = await startRun('Ship it');
      await at(id, 'merge', 'paused');
      let r = await run(id);
      expect(r.run.masterAgent).toBe('claude-acp');
      expect(r.run.review).toMatchObject({ reviewer: 'codex-acp', findings: [{ severity: 'low', file: 'src/cart.js' }] });
      expect(r.run.readiness.score).toBe(100);
      const pull = gh.pulls.get('acme/shop')!.find((p) => p.number === r.run.prNumber)!;
      expect(pull).toMatchObject({ head: r.run.branch, base: 'main', state: 'open' });
      expect(pull.body).toContain('### Evidence');
      expect(pull.body).toContain('Merge-readiness:** 100/100');
      expect(pull.body).toContain('D-');
      const card = r.inbox.find((i: { topic: string }) => i.topic === 'merge');
      expect(card.options.map((o: { id: string }) => o.id)).toEqual(['merge', 'changes', 'close']);
      // The Review Deck's diff, from the Bridge, and Home's morning edition.
      const diff = await api('GET', `/api/runs/${id}/diff`);
      expect(diff.source).toBe('bridge');
      expect(diff.files.map((f: { path: string }) => f.path).sort()).toEqual(['src/cart.js', 'test/discount.test.js']);
      expect(diff.files.find((f: { path: string }) => f.path === 'test/discount.test.js')).toMatchObject({ status: 'added', added: 4, removed: 0 });
      // Names, not IDs.
      expect(r.run.masterName).toBe('Claude Code on laptop');
      expect(r.run.review.reviewerName).toBe('Codex on laptop');
      expect(pull.body).toContain('Codex on laptop');
      // With the laptop away, the Review Deck reads the change from the pull request.
      link.stop();
      await until(() => !app.hive.bridges.isOnline(cfg.bridgeId));
      const away = await api('GET', `/api/runs/${id}/diff`);
      expect(away.source).toBe('github');
      expect(away.files.map((f: { path: string }) => f.path).sort()).toEqual(['src/cart.js', 'test/discount.test.js']);
      expect(away.files.find((f: { path: string }) => f.path === 'test/discount.test.js')).toMatchObject({ status: 'added', added: 4, removed: 0 });
      expect(away.files.find((f: { path: string }) => f.path === 'src/cart.js').patch).toMatch(/^@@/);
      link = new Link(cfg, { registryAgents: [], onStatus: () => undefined });
      await link.start();
      await until(() => app.hive.bridges.isOnline(cfg.bridgeId));
      const home = await api('GET', '/api/home');
      expect(home.needs.some((i: { id: string }) => i.id === card.id)).toBe(true);
      expect(home.live.some((x: { id: string }) => x.id === id)).toBe(true);
      await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'merge' });
      await ended(id);
      r = await run(id);
      expect(r.run.state).toBe('done');
      expect(r.run.note).toContain('healthy');
      expect(git(gh.bare('acme/shop'), 'show', 'main:src/cart.js')).toContain('discount');
      expect(r.run.mergeSha).toBe(gh.sha('acme/shop', 'main'));
      expect(r.receipt).toMatchObject({ result: 'Done', pr: `https://github.test/acme/shop/pull/${r.run.prNumber}` });
      expect(r.receipt.turns).toBeGreaterThanOrEqual(3);
      await until(() => gh.comments.some((x) => x.n === r.run.prNumber && x.body.startsWith('**Hive receipt**')));
    } finally { await rules({ healthUrl: null }); }
  }, 90_000);

  it('a high finding goes back to the Master once; a failing health check opens a revert you can merge', async () => {
    await rules({ healthUrl: 'https://shop.test/health' });
    app.hive.engine.timing.deployEveryMs = 20; app.hive.engine.timing.deployForMs = 60_000;
    try {
      const id = await startRun('Risky', body({ goal: 'Add discount codes, carefully. [fake:high]' }));
      await at(id, 'merge', 'paused');
      let r = await run(id);
      expect(r.steps.filter((s: { stage: string }) => s.stage === 'review').length).toBe(2);
      expect(r.run.readiness.score).toBeLessThan(100);
      expect(r.run.readiness.reasons.some((x: { text: string }) => x.text.includes('high-severity'))).toBe(true);
      const before = gh.sha('acme/shop', 'main');
      gh.health = 503;
      await api('POST', `/api/inbox/${r.inbox.find((i: { topic: string }) => i.topic === 'merge').id}/answer`, { optionId: 'merge' });
      await at(id, 'deploy', 'paused');
      r = await run(id);
      const rev = r.inbox.find((i: { topic: string }) => i.topic === 'deploy');
      expect(rev.title).toContain('broke the health check');
      await api('POST', `/api/inbox/${rev.id}/answer`, { optionId: 'revert' });
      await ended(id);
      r = await run(id);
      expect(r.run.state).toBe('failed');
      expect(r.run.note).toContain('Reverted');
      expect(git(gh.bare('acme/shop'), 'diff', before!, 'main', '--stat')).toBe('');
    } finally { gh.health = 200; await rules({ healthUrl: null }); }
  }, 90_000);

  it('the auto rule merges small, reviewed, green changes without asking', async () => {
    await rules({ merge: { mode: 'auto', maxLines: 400 } });
    try {
      const id = await startRun('Auto merge', body({ goal: 'Add discount codes, auto. ' }));
      await ended(id);
      const r = await run(id);
      expect(r.run.state).toBe('done');
      expect(r.inbox.filter((i: { topic: string }) => i.topic === 'merge')).toEqual([]);
      expect(r.evidence.find((e: { kind: string }) => e.kind === 'merge').data.by).toBe('the auto rule');
    } finally { await rules({ merge: { mode: 'hold' } }); }
  }, 90_000);

  it('merging from the Inbox needs a fresh check', async () => {
    const id = await startRun('Step-up', body({ goal: 'Add discount codes, step-up.' }));
    await at(id, 'merge', 'paused');
    const card = (await run(id)).inbox.find((i: { topic: string }) => i.topic === 'merge');
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60_000;
    try { expect((await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'merge' })).error).toBe('step_up_required'); }
    finally { Date.now = realNow; }
    await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'close' });
    await ended(id);
    expect((await run(id)).run.note).toContain('without merging');
  }, 60_000);

  it('Playbooks: signed once, run with checked values, and on their schedule', async () => {
    const tpl = { title: 'Discount {{code}}', ...body({ goal: 'Add the discount code {{code}} to the cart total.' }) };
    const pb = await api('POST', '/api/playbooks', { projectId, name: 'Discounts', template: tpl, variables: [{ name: 'code', pattern: '[A-Z]{3,10}' }], schedule: { every: 'day', at: '09:00', tz: 'Asia/Kolkata' }, scheduleVars: { code: 'DAILY' } });
    expect(pb.id).toBeTruthy();
    expect((await api('POST', `/api/playbooks/${pb.id}/run`, { values: { code: 'TEN' } })).error).toBe('unsigned');
    let got = (await api('GET', `/api/playbooks/${pb.id}`)).playbook;
    expect(got.uses).toEqual(['code']);
    const signed = await api('POST', `/api/playbooks/${pb.id}/sign`, { hash: got.hash });
    expect(signed.nextRunAt).toBeGreaterThan(Date.now());
    expect((await api('POST', `/api/playbooks/${pb.id}/run`, { values: { code: 'ten; rm -rf /' } })).message).toContain("doesn't match");
    const now = await api('POST', `/api/playbooks/${pb.id}/run`, { values: { code: 'TEN' } });
    await at(now.runId, 'merge', 'paused');
    const wo = (await api('GET', `/api/work-orders/${now.workOrderId}`)).versions[0];
    expect(wo).toMatchObject({ title: 'Discount TEN', playbookId: pb.id });
    expect(wo.signedAt).toBeTruthy();
    expect(wo.body.goal).toBe('Add the discount code TEN to the cart total.');
    await api('POST', `/api/runs/${now.runId}/cancel`);
    // Its time comes: the scheduler starts a run with the schedule's values, and sets the next time.
    schedulePlaybooks(app.hive, signed.nextRunAt + 1000);
    got = (await api('GET', `/api/playbooks/${pb.id}`)).playbook;
    expect(got.lastRunId).not.toBe(now.runId);
    expect(got.nextRunAt - signed.nextRunAt).toBe(24 * 3600_000);
    expect((await run(got.lastRunId)).run.title).toBe('Discount DAILY');
    await api('POST', `/api/runs/${got.lastRunId}/cancel`);
    // Changing it takes the signature away.
    await api('PUT', `/api/playbooks/${pb.id}`, { name: 'Discounts', template: { ...tpl, risks: ['rounding'] }, variables: [{ name: 'code', pattern: '[A-Z]{3,10}' }], schedule: null, scheduleVars: null });
    got = (await api('GET', `/api/playbooks/${pb.id}`)).playbook;
    expect(got.signedAt).toBeNull();
    expect(got.nextRunAt).toBeNull();
  }, 90_000);

  it('an API source leads: Hive’s own loop works through the Bridge, inside the worktree, under the same rules', async () => {
    const k = await api('POST', '/api/keyring', { provider: 'kimi', secret: KIMI_KEY });
    const kimiId = k.entry.id as string;
    await api('PATCH', `/api/keyring/${kimiId}`, { model: 'kimi-k2' });
    await rules({ allowedProviders: ['claude', 'codex', 'kimi'] });
    const before = kimi.calls.length;
    const id = await startRun('Kimi leads', body({ allowedProviders: ['kimi', 'codex'], master: { bridgeId: cfg.bridgeId, agentId: `api:${kimiId}` } }));
    await at(id, 'merge', 'paused');
    let r = await run(id);
    expect(r.run.masterAgent).toBe(`api:${kimiId}`);
    expect(r.run.masterName).toBe('Kimi (Moonshot) · Main (kimi-k2)');
    expect(r.run.planText).toContain('Add discount()');
    expect(r.run.review).toMatchObject({ reviewer: 'codex-acp', reviewerName: 'Codex on laptop' });
    expect(git(gh.bare('acme/shop'), 'show', `${r.run.branch}:src/cart.js`)).toContain('discount');
    expect(git(gh.bare('acme/shop'), 'log', '--format=%an', `main..${r.run.branch}`)).toContain('Kimi');
    // Every model call went to the key's model, with the tool protocol, and is in the ledger against this run.
    const calls = kimi.calls.slice(before);
    expect(calls.every((x) => x.model === 'kimi-k2' && x.messages[0]!.role === 'system')).toBe(true);
    const rows = app.hive.db.$client.prepare("select purpose, status, run_id from ledger where entry_id = ?").all(kimiId) as { purpose: string; status: string; run_id: string }[];
    expect(rows.length).toBe(calls.length);
    expect(rows.every((x) => x.purpose === 'run' && x.status === 'ok' && x.run_id === id)).toBe(true);
    // The Bridge held the line: no writes while planning, no shells, nothing outside the worktree.
    const blocked = (app.hive.db.$client.prepare("select data from run_events where run_id = ? and kind = 'blocked'").all(id) as { data: string }[]).map((x) => JSON.parse(x.data).what as string);
    expect(blocked.some((w) => w.includes('PLAN.md') && w.includes('read-only'))).toBe(true);
    expect(blocked.some((w) => w.includes('“bash”'))).toBe(true);
    expect(blocked.some((w) => w.includes('outside the work folder'))).toBe(true);
    expect(git(gh.bare('acme/shop'), 'ls-tree', '-r', '--name-only', r.run.branch)).not.toContain('PLAN.md');
    const card = r.inbox.find((i: { topic: string }) => i.topic === 'merge');
    await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'close' });
    await ended(id);
    r = await run(id);
    expect(['done', 'cancelled', 'failed']).toContain(r.run.state);
  }, 90_000);

  it('with no other family on the Bridge, an API source reviews from the diff alone', async () => {
    const kimiId = (await api('GET', '/api/keyring')).entries.find((e: { provider: string }) => e.provider === 'kimi').id as string;
    const before = kimi.calls.length;
    const id = await startRun('Claude, reviewed by Kimi', body({ allowedProviders: ['claude', 'kimi'] }));
    await at(id, 'merge', 'paused');
    const r = await run(id);
    expect(r.run.masterAgent).toBe('claude-acp');
    expect(r.run.review).toMatchObject({ reviewer: `api:${kimiId}`, reviewerName: 'Kimi (Moonshot) · Main (kimi-k2)', findings: [{ severity: 'low', file: 'src/cart.js' }] });
    expect(r.run.review.summary).toContain('cart.js changed');
    const calls = kimi.calls.slice(before);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.messages).toHaveLength(1);
    expect(calls[0]!.messages[0]!.content).toContain('You see only the diff below');
    expect(r.run.readiness.score).toBeGreaterThanOrEqual(80);
    await api('POST', `/api/runs/${id}/cancel`);
  }, 90_000);

  it('Copilot’s cloud agent leads: started as you, fixed by @copilot comments, checked and reviewed like any run, reverted by GitHub when the laptop is away', async () => {
    const t = app.hive.engine.timing;
    Object.assign(t, { copilotPollMs: 20, copilotQuietMs: 120, deployEveryMs: 20, deployForMs: 60_000 });
    gh.ciPlan = [[{ name: 'test', conclusion: 'failure', title: '1 test failed', summary: 'discount.test.js: expected 9', annotations: [{ path: 'src/cart.js', line: 2, message: 'Rounding error' }] }], [{ name: 'test', conclusion: 'success' }]];
    gh.copilot.secret = true;
    try {
      // Connect your own GitHub account through Hive's GitHub App.
      expect((await api('GET', '/api/github/account')).account).toBeNull();
      const { url } = await api('POST', '/api/github/account/connect');
      expect(url).toMatch(new RegExp(`^${GH_API}/login/oauth/authorize\\?`));
      const state = new URL(url).searchParams.get('state')!;
      const cb = await app.inject({ method: 'GET', url: `/api/github/oauth?code=good-code&state=${state}` });
      expect(cb.statusCode).toBe(302);
      expect(cb.headers.location).toBe('/settings?github=connected');
      expect((await app.inject({ method: 'GET', url: `/api/github/oauth?code=good-code&state=${state}` })).statusCode).toBe(403); // single use
      expect((await api('GET', '/api/github/account')).account).toMatchObject({ login: 'owner' });
      await api('POST', '/api/keyring', { provider: 'copilot', plan: 'Pro' });
      await rules({ allowedProviders: ['claude', 'codex', 'kimi', 'copilot'], healthUrl: 'https://shop.test/health' });

      const id = await startRun('Copilot leads', body({ allowedProviders: ['copilot', 'codex'], master: { bridgeId: '', agentId: 'copilot-cloud' } }));
      await at(id, 'merge', 'paused');
      let r = await run(id);
      expect(r.run.masterName).toBe('Copilot cloud agent');
      const issue = gh.issues.at(-1)!;
      expect(issue).toMatchObject({ repo: 'acme/shop', assignees: ['copilot-swe-agent[bot]'], by: 'owner', agentAssignment: { target_repo: 'acme/shop', base_branch: 'main' } });
      expect(issue.body).toContain('Add discount codes');
      const pull = gh.pulls.get('acme/shop')!.find((p) => p.number === r.run.prNumber)!;
      expect(pull).toMatchObject({ user: 'Copilot', head: r.run.branch });
      expect(r.run.branch).toBe(`copilot/fix-${issue.number}`);
      // CI failed once and the secret was found: both went back to Copilot as your @copilot comments.
      const asks = gh.comments.filter((x) => x.n === r.run.prNumber && x.body.startsWith('@copilot'));
      expect(asks.map((x) => x.body)).toEqual([expect.stringContaining('Rounding error'), expect.stringContaining('looks like a secret')]);
      expect(r.run.ci).toMatchObject({ rounds: 1, checks: [{ conclusion: 'success' }] });
      expect(r.run.guard.secrets).toEqual([]);
      expect(git(gh.bare('acme/shop'), 'ls-tree', '-r', '--name-only', r.run.branch)).not.toContain('config.js');
      expect(r.evidence.some((e: { kind: string; data: { onGitHub?: boolean } }) => e.kind === 'secrets' && e.data.onGitHub)).toBe(true);
      // Reviewed by another family on your Bridge, from the diff alone. Copilot's description stays; Hive's evidence is a comment.
      expect(r.run.review).toMatchObject({ reviewer: 'codex-acp', reviewerName: 'Codex on laptop' });
      expect(pull.body).toContain(`Fixes #${issue.number}`);
      expect(gh.comments.some((x) => x.n === r.run.prNumber && x.body.includes('### Evidence'))).toBe(true);
      // The laptop goes away; the merge and the revert don't need it.
      link.stop();
      await until(() => !app.hive.bridges.isOnline(cfg.bridgeId));
      gh.health = 503;
      const mainBefore = gh.sha('acme/shop', 'main')!;
      const card = r.inbox.find((i: { topic: string }) => i.topic === 'merge');
      await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'merge' });
      await at(id, 'deploy', 'paused');
      r = await run(id);
      expect(git(gh.bare('acme/shop'), 'diff', '--stat', mainBefore, 'main')).toContain('src/cart.js');
      const rv = r.evidence.find((e: { kind: string }) => e.kind === 'revert').data;
      const revert = gh.pulls.get('acme/shop')!.find((p) => p.number === rv.number)!;
      expect(revert.title).toBe('Revert “Copilot leads”');
      await api('POST', `/api/inbox/${r.inbox.find((i: { topic: string }) => i.topic === 'deploy').id}/answer`, { optionId: 'revert' });
      await ended(id);
      r = await run(id);
      expect(r.run.note).toContain('Reverted');
      expect(git(gh.bare('acme/shop'), 'diff', mainBefore, 'main', '--', 'src/cart.js', 'test/discount.test.js')).toBe('');
      // Disconnecting forgets the token.
      await app.inject({ method: 'DELETE', url: '/api/github/account', headers: { 'x-hive': '1', origin, cookie } });
      expect((await api('GET', '/api/github/account')).account).toBeNull();
    } finally {
      gh.ciPlan = [[{ name: 'test', conclusion: 'success' }]]; gh.copilot.secret = false; gh.health = 200;
      await rules({ healthUrl: null });
      if (!app.hive.bridges.isOnline(cfg.bridgeId)) { link = new Link(cfg, { registryAgents: [], onStatus: () => undefined }); await link.start(); await until(() => app.hive.bridges.isOnline(cfg.bridgeId)); }
    }
  }, 120_000);

  it('only signed Work Orders run, one run at a time, from your own clone', async () => {
    const wo = await api('POST', '/api/work-orders', { projectId, title: 'Unsigned', body: body() });
    expect((await api('POST', '/api/runs', { workOrderId: wo.id })).error).toBe('unsigned');
    const v = (await api('GET', `/api/work-orders/${wo.id}`)).versions[0];
    await api('POST', `/api/work-orders/${wo.id}/sign`, { version: v.version, hash: v.hash });
    const r1 = await api('POST', '/api/runs', { workOrderId: wo.id });
    expect((await api('POST', '/api/runs', { workOrderId: wo.id })).error).toBe('running');
    await api('POST', `/api/runs/${r1.id}/cancel`);
    expect((await run(r1.id)).run.state).toBe('cancelled');
  }, 60_000);

  it('drafts a Work Order from an idea, read-only', async () => {
    const d = await api('POST', '/api/work-orders/spec', { projectId, idea: 'let shoppers use discount codes' });
    expect(d).toMatchObject({ title: 'Discount codes', acceptance: ['total() applies a 10% code'], by: 'claude-acp' });
  }, 60_000);

  it('search finds runs, decisions and Inbox cards; ask answers from the code without changing it', async () => {
    const s = await api('GET', `/api/search?q=${encodeURIComponent('Ship it')}`);
    expect(s.hits.some((h: { kind: string; href: string }) => h.kind === 'run' && h.href.startsWith('/runs/r_'))).toBe(true);
    expect(s.hits.some((h: { kind: string }) => h.kind === 'work')).toBe(true);
    const shop = await api('GET', '/api/search?q=acme%2Fshop');
    expect(shop.hits[0]).toMatchObject({ kind: 'project', title: 'Shop', href: `/projects/${projectId}` });
    expect((await api('GET', '/api/search?q=%25')).hits).toEqual([]);
    const dec = await api('GET', '/api/search?q=D-');
    expect(Array.isArray(dec.hits)).toBe(true);
    const before = git(clone, 'status', '--porcelain');
    const a = await api('POST', '/api/ask', { projectId, question: 'Where is the cart total worked out?' });
    expect(a.answer).toContain('src/cart.js');
    expect(a.by).toBe('Claude Code on laptop');
    expect(git(clone, 'status', '--porcelain')).toBe(before);
    const fuel = app.hive.db.$client.prepare("select count(*) n from ledger where purpose = 'ask'").get() as { n: number };
    expect(fuel.n).toBe(1);
  }, 60_000);
});

describe('Scout: you ask, it runs the work, you merge', () => {
  type Msg = { id: string; role: string; text: string; ref: { runId?: string; choices?: { id: string; label: string }[]; tone?: string } | null };
  const msgs = async (): Promise<Msg[]> => (await api('GET', '/api/scout')).messages;
  /** Sends a message and waits for Scout's own reply (not a progress step). */
  const ask = async (text: string, extra: Record<string, string> = {}) => {
    const n = (await msgs()).length;
    const r = await app.inject({ method: 'POST', url: '/api/scout', payload: { text, ...extra }, headers: { 'x-hive': '1', origin, cookie } });
    expect(r.statusCode).toBe(202);
    let reply: Msg | undefined;
    await until(async () => { reply = (await msgs()).slice(n).find((m) => m.role === 'scout'); return !!reply; }, 30_000);
    return reply!;
  };
  const lines = async (runId: string) => (await msgs()).filter((m) => m.ref?.runId === runId).map((m) => m.text);

  it('stays quiet until you turn it on, and turning it on needs a fresh check', async () => {
    expect((await ask('add discount codes')).text).toContain('switched off');
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60_000;
    try { expect((await api('PATCH', '/api/scout/settings', { on: true })).error).toBe('step_up_required'); }
    finally { Date.now = realNow; }
    expect((await api('PATCH', '/api/scout/settings', { on: true })).settings).toMatchObject({ on: true, autoStart: true, maxActive: 2 });
    // Lowering a limit is always allowed.
    expect((await api('PATCH', '/api/scout/settings', { maxActive: 1 })).settings.maxActive).toBe(1);
  }, 60_000);

  it('answers a question by reading the code, without changing it', async () => {
    const before = git(clone, 'status', '--porcelain');
    const a = await ask('where is the cart total worked out?');
    expect(a.text).toContain('src/cart.js');
    expect(git(clone, 'status', '--porcelain')).toBe(before);
  }, 60_000);

  it('starts a run from one sentence, fixes CI on its own, and stops for you at merge', async () => {
    // CI fails three times (the Master's own three rounds), and once more: Scout lets it keep going, once.
    const fail = [{ name: 'test', conclusion: 'failure' as const, title: '1 test failed' }];
    gh.ciPlan = [fail, fail, fail, fail, [{ name: 'test', conclusion: 'success' }]];
    try {
      const a = await ask('let shoppers use discount codes');
      expect(a.text).toContain('I started');
      const id = a.ref!.runId!;
      const r0 = await run(id);
      expect(app.hive.engine.get(id)!.memo.scout).toBe(true);
      const wo = app.hive.db.$client.prepare('select body from work_orders where id = ?').get(r0.run.workOrderId) as { body: string };
      expect(JSON.parse(wo.body).budget.maxPaidInr).toBe(0); // the ₹0 guard holds for Scout too
      await at(id, 'merge', 'paused');
      const r = await run(id);
      expect(r.run.ci.rounds).toBe(4);
      // The CI question was answered by Scout, not by you; the merge card is still yours.
      const ciCard = app.hive.db.$client.prepare("select answer, note from inbox_items where run_id = ? and topic = 'ci'").get(id) as { answer: string; note: string } | undefined;
      expect(ciCard).toEqual({ answer: 'more', note: 'Answered by Scout' });
      expect(r.inbox.find((i: { topic: string }) => i.topic === 'merge')).toBeTruthy();
      const said = await lines(id);
      expect(said.some((t) => t.includes('is planning'))).toBe(true);
      expect(said.some((t) => t.includes('Tests failed on GitHub'))).toBe(true);
      expect(said.some((t) => t.includes('let the builder keep fixing'))).toBe(true);
      expect(said.at(-1)).toContain('ready to merge');
      const audit = app.hive.db.$client.prepare("select action from audit_log where action like 'scout.%'").all() as { action: string }[];
      expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(['scout.wrote_work_order', 'scout.started_run', 'scout.answered']));

      // Your limit: one run at a time, so a second request waits.
      expect((await ask('add gift cards')).text).toContain('your limit is 1');
      // Stop it in words.
      expect((await ask('stop the discount run')).text).toContain('Stopping');
      await ended(id);
      expect((await run(id)).run.state).toBe('cancelled');
    } finally { gh.ciPlan = [[{ name: 'test', conclusion: 'success' }]]; }
  }, 120_000);

  it('a weakened test is never Scout’s call: it comes to you', async () => {
    const a = await ask('add discount codes to the total [fake:skip]');
    const id = a.ref!.runId!;
    await at(id, 'guard', 'paused');
    const card = (await run(id)).inbox.find((i: { topic: string }) => i.topic === 'guard');
    expect(card.answer).toBeFalsy();
    await until(async () => (await lines(id)).some((t) => t.includes('needs you')));
    await api('POST', `/api/runs/${id}/cancel`);
    await ended(id);
  }, 60_000);

  it('a found secret is removed and you are told; it never reaches GitHub', async () => {
    const a = await ask('add discount codes to the total [fake:secret]');
    const id = a.ref!.runId!;
    await at(id, 'merge', 'paused');
    const r = await run(id);
    expect(git(gh.bare('acme/shop'), 'log', '-p', `main..${r.run.branch}`)).not.toContain('AKIA');
    expect((await lines(id)).some((t) => t.includes('looked like a secret'))).toBe(true);
    // Merging stays yours.
    expect(r.inbox.find((i: { topic: string }) => i.topic === 'merge').answer).toBeFalsy();
    await api('POST', `/api/runs/${id}/cancel`);
    await ended(id);
  }, 60_000);

  it('the ₹0 guard wins: asking Scout to spend money still spends nothing', async () => {
    const a = await ask('add gift cards, use paid models and spend up to 500 rupees');
    const id = a.ref?.runId as string;
    expect(id, a.text).toBeTruthy();
    {
      const wo = app.hive.db.$client.prepare('select body from work_orders where id = (select work_order_id from runs where id = ?)').get(id) as { body: string };
      expect(JSON.parse(wo.body).budget.maxPaidInr).toBe(0);
      await api('POST', `/api/runs/${id}/cancel`);
      await ended(id);
    }
    const spent = app.hive.db.$client.prepare("select count(*) n from ledger where cost_usd > 0 and status = 'ok'").get() as { n: number } | undefined;
    expect(spent?.n ?? 0).toBe(0);
  }, 60_000);

  it('schedules repeat work as a signed Playbook', async () => {
    const a = await ask('tidy the code every day');
    expect(a.text).toContain('every day at 09:00');
    const pb = (await api('GET', `/api/playbooks?project=${projectId}`)).playbooks?.find((p: { name: string }) => p.name === 'Daily tidy');
    expect(pb?.signedAt).toBeTruthy();
    expect(pb?.nextRunAt).toBeGreaterThan(Date.now());
  }, 60_000);

  it('asks which project when it isn’t clear, then goes on with your choice', async () => {
    gh.installations[0]!.repos.push('acme/blog'); gh.createRepo('acme/blog');
    const blog = await api('POST', '/api/projects', { name: 'Blog', repo: 'acme/blog', installationId: 77, bridgeId: cfg.bridgeId, folderId: 'f_shop' });
    expect(blog.id, JSON.stringify(blog)).toBeTruthy();
    const q = await ask('what does the code do?');
    expect(q.text).toBe('Which project is this for?');
    expect(q.ref!.choices!.map((c) => c.label).sort()).toEqual(['Blog', 'Shop']);
    const a = await ask('', { replyTo: q.id, projectId });
    expect(a.text).toContain('src/cart.js');
    // Named in the message: no question.
    expect((await ask('in shop, where is the total?')).text).toContain('src/cart.js');
  }, 60_000);

  it('off means off: nothing new starts', async () => {
    await api('PATCH', '/api/scout/settings', { on: false });
    expect((await ask('add more things')).text).toContain('switched off');
    expect(app.hive.scout.activeRuns(userId)).toEqual([]);
  }, 30_000);
});
