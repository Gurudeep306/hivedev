import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { keyringEntries, ledger } from '../src/db/schema.js';
import { membershipState } from '../src/bridge/membership.js';
import { invite, makeApp, setupOwner } from './helpers.js';
import { FakeBridge, pair } from './fake-bridge.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t?.cleanup());

async function owner() {
  const { c } = await setupOwner(t);
  const code = (await c.post('/api/bridges/pair-code')).json.code as string;
  return { c, code };
}
const entry = (provider: string) => t.app.hive.db.select().from(keyringEntries).where(eq(keyringEntries.provider, provider)).get()!;
const until = async (fn: () => boolean, ms = 2000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };

describe('memberships follow the Bridge', () => {
  it('waits for a Bridge, turns ok when signed in, failing when signed out, waiting when offline', async () => {
    const { c, code } = await owner();
    await c.post('/api/keyring', { provider: 'claude', plan: 'Max 5x' });
    await c.post('/api/keyring', { provider: 'codex' });
    expect(entry('claude')).toMatchObject({ status: 'waiting', statusDetail: expect.stringContaining('Pair a Bridge') });

    const p = await pair(t.app, code);
    const b = await new FakeBridge(t.app, p).connect({ agents: [
      { id: 'claude-acp', name: 'Claude Agent', version: '0.117.1', installed: true, signedIn: 'yes', detail: 'me@example.com', capabilities: {} },
      { id: 'codex-acp', name: 'Codex', version: '2.14.1', installed: true, signedIn: 'no', detail: 'Run codex login.', capabilities: {} },
    ] });
    expect(entry('claude')).toMatchObject({ status: 'ok', statusDetail: 'Signed in on Test laptop · version 0.117.1.' });
    expect(entry('codex')).toMatchObject({ status: 'failing', statusDetail: expect.stringContaining('Not signed in on Test laptop') });

    b.send({ t: 'agents', agents: [{ id: 'claude-acp', name: 'Claude Agent', version: '0.118.0', installed: true, signedIn: 'yes', detail: null, capabilities: {} }] });
    await until(() => entry('claude').statusDetail!.includes('0.118.0'));
    expect(entry('codex')).toMatchObject({ status: 'waiting', statusDetail: expect.stringContaining('agents enable codex-acp') });

    b.close();
    await until(() => entry('claude').status === 'waiting');
    expect(entry('claude').statusDetail).toContain('is offline');
  });

  it('a membership can’t be called as an API', async () => {
    const { c } = await owner();
    await c.post('/api/keyring', { provider: 'claude' });
    const r = (await c.get('/api/fuel')).json.routing[0];
    expect(r).toMatchObject({ usable: false, reason: expect.stringContaining('only through its own agent') });
  });

  it('state rules', () => {
    const row = { bridge: 'Laptop', online: true, installed: true, signedIn: 'yes' as const, version: '1', detail: null };
    expect(membershipState('x', [{ ...row, online: false }, row], true, true).status).toBe('ok');
    expect(membershipState('x', [{ ...row, signedIn: 'unknown' }], true, true).status).toBe('unknown');
    expect(membershipState('x', [{ ...row, installed: false }], true, true).detail).toContain('agents install x');
    expect(membershipState('x', [], true, false).detail).toContain('Bridge is offline');
  });
});

describe('usage readings', () => {
  it('go to Fuel on the membership, marked as read on your machine', async () => {
    const { c, code } = await owner();
    await c.post('/api/keyring', { provider: 'claude', plan: 'Pro' });
    const b = await new FakeBridge(t.app, await pair(t.app, code)).connect();
    const resetsAt = Date.now() + 3 * 3600e3;
    b.send({ t: 'usage', readings: [
      { agentId: 'claude-acp', meter: 'claude.5h', label: '5-hour limit', usedPct: 82, resetsAt, exact: false },
      { agentId: 'unknown-agent', meter: 'x', label: 'x', usedPct: 1, resetsAt: null, exact: false },
    ] });
    let src: any;
    for (let i = 0; i < 100; i++) {
      src = (await c.get('/api/fuel')).json.sources[0];
      if (src.meters.length) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(src.meters).toEqual([expect.objectContaining({ meter: 'claude.5h', used: 82, limit: 100, unit: 'percent', pct: 82, resetsAt, exact: false, source: 'bridge' })]);
    expect((await c.get('/api/fuel')).json.alerts.map((a: any) => a.threshold).sort()).toEqual([50, 80]);
  });
});

describe('a Try session', () => {
  async function ready() {
    const { c, code } = await owner();
    await c.post('/api/keyring', { provider: 'claude' });
    const b = await new FakeBridge(t.app, await pair(t.app, code)).connect();
    b.handlers['session.start'] = () => ({ sessionId: 'sess_1', worktree: true });
    b.handlers['session.prompt'] = () => ({ accepted: true });
    return { c, b };
  }

  it('starts in a worktree, streams, asks you, closes and writes one ledger line', async () => {
    const { c, b } = await ready();
    const r = await c.post(`/api/bridges/${b.p.bridgeId}/try`, { agentId: 'claude-acp', folderId: 'f_hive', prompt: 'hello' });
    expect(r.json).toEqual({ sessionId: 'sess_1' });
    const start = b.received.find((x) => x.cmd === 'session.start')!;
    expect(start.args).toMatchObject({ agentId: 'claude-acp', folderId: 'f_hive', worktree: expect.stringMatching(/^try-/) });
    expect(b.received.find((x) => x.cmd === 'session.prompt')!.args).toEqual({ sessionId: 'sess_1', text: 'hello' });

    // a question you haven't been asked can't be answered
    expect((await c.post('/api/sessions/sess_1/answer', { requestId: 'r1', optionId: 'allow' })).status).toBe(409);
    b.send({ t: 'event', event: { kind: 'permission', sessionId: 'sess_1', requestId: 'r1', title: 'Edit README.md', options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] } });
    await until(() => t.app.hive.sessions.get(entry('claude').userId, 'sess_1').asks.has('r1'));
    expect((await c.post('/api/sessions/sess_1/answer', { requestId: 'r1', optionId: null })).json.ok).toBe(true);
    await until(() => b.received.some((x) => x.cmd === 'permission.answer'));
    expect(b.received.find((x) => x.cmd === 'permission.answer')!.args).toEqual({ sessionId: 'sess_1', requestId: 'r1', optionId: null });
    expect((await c.post('/api/sessions/sess_1/answer', { requestId: 'r1', optionId: 'allow' })).status).toBe(409); // once only

    b.send({ t: 'event', event: { kind: 'usage', sessionId: 'sess_1', used: 1000, size: 200000, costUsd: 0.0123 } });
    b.send({ t: 'event', event: { kind: 'stop', sessionId: 'sess_1', stopReason: 'end_turn' } });
    await until(() => b.received.some((x) => x.cmd === 'session.close'));
    expect(b.received.find((x) => x.cmd === 'session.close')!.args).toEqual({ sessionId: 'sess_1', discard: true });
    const line = t.app.hive.db.select().from(ledger).get()!;
    expect(line).toMatchObject({ provider: 'claude', model: 'claude-acp', purpose: 'try', status: 'ok', costUsd: null, entryId: entry('claude').id });
    expect(line.note).toContain('~$0.0123 API-equivalent');
  });

  it('is yours only, needs a shared folder, and ends when the Bridge goes offline', async () => {
    const { c, b } = await ready();
    expect((await c.post(`/api/bridges/${b.p.bridgeId}/try`, { agentId: 'claude-acp', folderId: 'f_other', prompt: 'hi' })).json.error).toBe('folder');
    await c.post(`/api/bridges/${b.p.bridgeId}/try`, { agentId: 'claude-acp', folderId: 'f_hive', prompt: 'hi' });
    const other = await invite(c, 'member', 'mo');
    expect((await other.c.post(`/api/bridges/${b.p.bridgeId}/try`, { agentId: 'claude-acp', folderId: 'f_hive', prompt: 'hi' })).status).toBe(404);
    expect((await other.c.post('/api/sessions/sess_1/cancel')).status).toBe(404);
    expect((await c.post('/api/sessions/sess_1/cancel')).json.ok).toBe(true);
    expect(b.received.some((x) => x.cmd === 'session.cancel')).toBe(true);
    b.close();
    await until(() => !!t.app.hive.db.select().from(ledger).get());
    expect(t.app.hive.db.select().from(ledger).get()).toMatchObject({ status: 'error', note: expect.stringContaining('went offline') });
  });

  it('agent check asks the Bridge and returns what it reported', async () => {
    const { c, b } = await ready();
    b.handlers['agents.check'] = () => {
      b.send({ t: 'agents', agents: [{ id: 'claude-acp', name: 'Claude Agent', version: '0.117.1', installed: true, signedIn: 'no', detail: 'Sign in with claude.', capabilities: {} }] });
      return { ok: true };
    };
    const r = await c.post(`/api/bridges/${b.p.bridgeId}/check`);
    expect(r.json.bridge.agents[0]).toMatchObject({ signedIn: 'no' });
    expect(entry('claude').status).toBe('failing');
  });
});
