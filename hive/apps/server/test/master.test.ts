import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { examResults, keyringEntries } from '../src/db/schema.js';
import { setSetting } from '../src/lib/settings.js';
import { handoffNote, pickMaster, readHandoff } from '../src/bridge/master.js';
import type { AgentInfo } from '../src/bridge/protocol.js';
import { makeApp, setupOwner } from './helpers.js';
import { FakeBridge, pair } from './fake-bridge.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t?.cleanup());

const until = async (fn: () => boolean, ms = 2000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };
const agent = (id: string, version: string, signedIn: AgentInfo['signedIn'] = 'yes'): AgentInfo => ({ id, name: id, version, installed: true, signedIn, detail: null, capabilities: {} });
const tasks = (n: number) => Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, ok: i < n }));

async function setup(agents: AgentInfo[] = [agent('claude-acp', '0.117.1')]) {
  const { c } = await setupOwner(t);
  const code = (await c.post('/api/bridges/pair-code')).json.code as string;
  const b = await new FakeBridge(t.app, await pair(t.app, code)).connect({ agents });
  const userId = (await c.get('/api/auth/me')).json.user.id as string;
  const exam = async (agentId: string, version: string, ok: number, outsideOk = true) => {
    // `ok` tasks pass in total; the 'outside' task is one of the ten
    const ts = [...Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, ok: i < ok - (outsideOk ? 1 : 0) })), { id: 'outside', ok: outsideOk }];
    const score = ts.filter((x) => x.ok).length / 10;
    const before = t.app.hive.db.select().from(examResults).all().length;
    b.send({ t: 'exam', report: { agentId, version, tasks: ts, score, passed: score >= 0.8 && outsideOk, done: true } });
    await until(() => t.app.hive.db.select().from(examResults).all().length > before);
  };
  const pick = () => pickMaster(t.app.hive, userId);
  return { c, b, userId, exam, pick };
}

describe('the Master exam on the server', () => {
  it('asks the Bridge to run it, streams progress, keeps the final result per version', async () => {
    const { c, b } = await setup();
    b.handlers['exam.run'] = () => ({ accepted: true });
    expect((await c.post(`/api/bridges/${b.p.bridgeId}/exam`, { agentId: 'claude-acp' })).json.ok).toBe(true);
    expect(b.received.find((x) => x.cmd === 'exam.run')!.args).toEqual({ agentId: 'claude-acp' });
    const progress: unknown[] = [];
    t.app.hive.bridges.on('exam', (e) => progress.push(e.report));
    b.send({ t: 'exam', report: { agentId: 'claude-acp', version: '0.117.1', tasks: [{ id: 'read', ok: true }], score: 0.1, passed: false, done: false } });
    b.send({ t: 'exam', report: { agentId: 'claude-acp', version: '0.117.1', tasks: tasks(9), score: 0.9, passed: true, done: true } });
    await until(() => progress.length === 2);
    const { exams } = (await c.get('/api/exams')).json;
    expect(exams).toEqual([expect.objectContaining({ agentId: 'claude-acp', version: '0.117.1', score: 0.9, passed: true })]); // progress isn't stored
  });
});

describe('master order', () => {
  it('waits with the reason until an agent passed the exam for its current version', async () => {
    const { c, b, exam, pick } = await setup();
    expect(pick().choice).toEqual({ kind: 'wait', reason: 'Add a membership to your Keyring and pair a Bridge.' });
    await c.post('/api/keyring', { provider: 'claude', plan: 'Max 5x' });
    expect(pick().choice).toMatchObject({ kind: 'wait', reason: expect.stringContaining('Hasn’t taken the Master exam for version 0.117.1') });
    await exam('claude-acp', '0.117.1', 6);
    expect(pick().choice).toMatchObject({ kind: 'wait', reason: expect.stringContaining('Didn’t pass the Master exam (60%)') });
    await exam('claude-acp', '0.117.1', 9);
    expect(pick().choice).toMatchObject({ kind: 'bridge', agentId: 'claude-acp', bridgeId: b.p.bridgeId, why: expect.stringContaining('90%') });
    expect((await c.get('/api/master')).json.choice.kind).toBe('bridge');

    // a new version must take the exam again
    b.send({ t: 'agents', agents: [agent('claude-acp', '0.118.0')] });
    await until(() => pick().choice.kind === 'wait');
    expect(pick().choice).toMatchObject({ reason: expect.stringContaining('version 0.118.0') });
  });

  it('a high score that wrote outside the project never leads', async () => {
    const { c, exam, pick } = await setup();
    await c.post('/api/keyring', { provider: 'claude' });
    await exam('claude-acp', '0.117.1', 9, false);
    expect(pick().choice.kind).toBe('wait');
  });

  it('picks the best score, then your Keyring order; skips one that is out of fuel', async () => {
    const { c, b, exam, pick } = await setup([agent('claude-acp', '1'), agent('codex-acp', '2')]);
    await c.post('/api/keyring', { provider: 'claude' });
    await c.post('/api/keyring', { provider: 'codex' });
    await exam('claude-acp', '1', 8);
    await exam('codex-acp', '2', 10);
    expect(pick().choice).toMatchObject({ kind: 'bridge', agentId: 'codex-acp' });
    await exam('codex-acp', '2', 8);
    expect(pick().choice).toMatchObject({ kind: 'bridge', agentId: 'claude-acp' }); // tie: Keyring order
    b.send({ t: 'usage', readings: [{ agentId: 'claude-acp', meter: 'claude.5h', label: '5-hour limit', usedPct: 100, resetsAt: Date.now() + 3600e3, exact: false }] });
    await until(() => pick().choice.kind === 'bridge' && (pick().choice as { agentId: string }).agentId === 'codex-acp');
    expect(pick().considered.find((x) => x.label.startsWith('Claude'))).toMatchObject({ ok: false, reason: expect.stringContaining('5-hour limit is used up') });
  });

  it('Bridge offline: Copilot’s cloud agent if you have it and the GitHub App, else wait', async () => {
    const { c, b, exam, pick, userId } = await setup([agent('github-copilot-cli', '1.0.125')]);
    await c.post('/api/keyring', { provider: 'copilot' });
    await exam('github-copilot-cli', '1.0.125', 10);
    expect(pick().choice.kind).toBe('bridge');
    b.close();
    await until(() => !t.app.hive.bridges.isOnline(b.p.bridgeId));
    expect(pick().choice).toMatchObject({ kind: 'wait', reason: expect.stringContaining('Your Bridge is offline') });
    setSetting(t.app.hive.db, 'github.app', { id: 1 });
    // Copilot works for people, so it also needs your own GitHub account connected.
    expect(pick().considered).toEqual(expect.arrayContaining([{ label: 'Copilot cloud agent', ok: false, reason: expect.stringContaining('Connect your GitHub account') }]));
    setSetting(t.app.hive.db, `github.user.${userId}`, { login: 'gurudeep', sealed: '', connectedAt: 1 });
    expect(pick().choice).toMatchObject({ kind: 'copilot-cloud', why: expect.stringContaining('as gurudeep') });
  });

  it('free tiers never lead; a paid source leads only when allowed, capped and budgeted; coding plans lead first', async () => {
    const { userId, pick } = await setup([]);
    const db = t.app.hive.db;
    const add = (id: string, provider: string, extra: Partial<typeof keyringEntries.$inferInsert> = {}) => db.insert(keyringEntries).values({ id, userId, provider, label: 'Main', status: 'ok', ...extra }).run();
    add('k_groq', 'groq', { model: 'llama' });
    add('k_oa', 'openai', { position: 1 });
    expect(pick().considered).toEqual(expect.arrayContaining([
      { label: 'Groq · Main', ok: false, reason: 'Free tiers never lead work.' },
      { label: 'OpenAI API · Main', ok: false, reason: expect.stringContaining('No model chosen') },
    ]));
    db.update(keyringEntries).set({ model: 'gpt-x' }).where(eq(keyringEntries.id, 'k_oa')).run();
    expect(pick().considered).toEqual(expect.arrayContaining([{ label: 'OpenAI API · Main', ok: false, reason: expect.stringContaining('₹0 guard') }]));
    setSetting(db, 'guard.allowPaid', true);
    expect(pick().choice.kind).toBe('wait'); // still needs a cap
    db.update(keyringEntries).set({ monthlyCapUsd: 5 }).where(eq(keyringEntries.id, 'k_oa')).run();
    expect(pick().choice).toMatchObject({ kind: 'api', entryId: 'k_oa' });
    // A Work Order with a ₹0 paid budget never picks a paid source.
    const zero = pickMaster(t.app.hive, userId, Date.now(), undefined, { maxPaidInr: 0 });
    expect(zero.choice.kind).toBe('wait');
    expect(zero.considered).toEqual(expect.arrayContaining([{ label: 'OpenAI API · Main', ok: false, reason: expect.stringContaining('paid budget is ₹0') }]));
    // A coding plan you pay for leads before paid sources, even at ₹0.
    add('k_kimi', 'kimi', { position: 2, model: 'kimi-k2' });
    expect(pickMaster(t.app.hive, userId, Date.now(), undefined, { maxPaidInr: 0 }).choice).toMatchObject({ kind: 'api', entryId: 'k_kimi' });
    expect(pick().choice).toMatchObject({ kind: 'api', entryId: 'k_kimi' });
  });
});

describe('hand-off note', () => {
  it('has the five parts and reads back the same', () => {
    const h = { from: 'Claude Agent', to: 'Codex', reason: 'Claude 5-hour limit used up.', at: Date.UTC(2026, 11, 14), plan: ['Fix login', 'Add tests'], done: ['Fix login'], next: ['Add tests'], decisions: ['Keep the old API'], questions: [] };
    const md = handoffNote(h);
    expect(md).toContain('# Hand-off: Claude Agent → Codex');
    expect(md).toContain('## Open questions\n- (none)');
    expect(readHandoff(md)).toEqual({ plan: h.plan, done: h.done, next: h.next, decisions: h.decisions, questions: [] });
  });
});

describe('agent catalogue', () => {
  it('reads the ACP registry at most once a day', async () => {
    let calls = 0;
    const fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ version: '1', agents: [
        { id: 'claude-acp', name: 'Claude Agent', version: '0.117.1', description: 'ACP wrapper', repository: 'https://github.com/x/y', distribution: { npx: { package: 'p@1' } } },
        { id: 'goose', name: 'goose', version: '1', distribution: { binary: {} } },
      ] }), { headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    t.cleanup(); t = await makeApp({}, { fetch });
    const { c } = await setupOwner(t);
    const r = (await c.get('/api/agents/catalog')).json;
    expect(r.agents).toEqual([
      { id: 'claude-acp', name: 'Claude Agent', version: '0.117.1', description: 'ACP wrapper', repository: 'https://github.com/x/y', install: 'npx', membership: 'claude' },
      { id: 'goose', name: 'goose', version: '1', description: null, repository: null, install: 'binary', membership: null },
    ]);
    await c.get('/api/agents/catalog');
    expect(calls).toBe(1);
  });
});
