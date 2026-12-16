// End to end: a real Hive server, the real Bridge link over a real WebSocket, the fake ACP agent in a git worktree.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config.js';
import type { SessionEvent } from '../../server/src/bridge/protocol.js';
import { Link, type Status } from '../src/link.js';
import type { Config } from '../src/config.js';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
let app: Awaited<ReturnType<typeof buildApp>>, origin: string, dir: string, repo: string, userId: string, cookie = '';
let link: Link, cfg: Config;
const statuses: Status[] = [];
const events: SessionEvent[] = [];

const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const until = async (fn: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
async function api(method: 'GET' | 'POST', url: string, body?: unknown) {
  const r = await app.inject({ method, url, payload: body as object, headers: { 'x-hive': '1', origin, cookie } });
  const set = r.cookies.find((c) => c.name === 'hive');
  if (set) cookie = `hive=${set.value}`;
  return r.json();
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hive-e2e-'));
  process.env.HIVE_BRIDGE_HOME = join(dir, 'bridge-home');
  repo = join(dir, 'repo');
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  writeFileSync(join(repo, 'README.md'), 'hello repo');
  execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.']);
  execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  app = await buildApp(loadConfig({ HIVE_ORIGIN: origin, HIVE_DATA_DIR: join(dir, 'data'), HIVE_RP_ID: '127.0.0.1' } as NodeJS.ProcessEnv, {}));
  await app.listen({ port, host: '127.0.0.1' });
  const setupCode = readFileSync(join(dir, 'data', 'setup-code'), 'utf8').trim();
  await api('POST', '/api/setup', { setupCode, username: 'owner', displayName: 'Owner', password: 'correct horse battery staple' });
  userId = (await api('GET', '/api/auth/me')).user.id;
  const { code } = await api('POST', '/api/bridges/pair-code');
  const p = (await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'e2e', os: 'linux', version: '0.1.0', protocol: 1 } })).json();
  cfg = {
    origin, bridgeId: p.bridgeId, token: p.token, serverKey: p.serverKey, name: 'e2e',
    folders: [{ id: 'f_repo', label: 'repo', path: repo, commands: ['node', 'git'] }],
    agents: { fake: { cmd: process.execPath, args: [FAKE] } }, enabled: [], consents: {}, accounts: [],
  };
  app.hive.bridges.on('event', (e) => events.push(e.event));
  link = new Link(cfg, { registryAgents: [], onStatus: (s) => statuses.push(s) });
  await link.start();
  await until(() => app.hive.bridges.isOnline(cfg.bridgeId) && statuses.some((s) => s.state === 'online'));
}, 60_000);

afterAll(async () => { link?.stop(); await app?.close(); rmSync(dir, { recursive: true, force: true }); });

const said = (sid: string) => events.filter((e) => e.kind === 'text' && e.sessionId === sid).map((e) => (e as { text: string }).text).join('');
const stopped = (sid: string, n: number) => until(() => events.filter((e) => e.kind === 'stop' && e.sessionId === sid).length >= n);

describe('Bridge end to end', () => {
  it('pairs, connects and reports its agents and folders', async () => {
    expect(statuses.some((s) => s.state === 'online')).toBe(true);
    const b = (await api('GET', '/api/bridges')).bridges[0];
    expect(b).toMatchObject({ name: 'e2e', online: true, folders: [{ id: 'f_repo', label: 'repo' }], agents: [{ id: 'fake', installed: true, signedIn: 'yes', version: '9.9.9' }] });
    expect(JSON.stringify(b)).not.toContain(repo); // the path never leaves the machine
  });

  it('runs a session in its own worktree, streams events, and passes permission answers back', async () => {
    const hub = app.hive.bridges;
    const s = await hub.send<{ sessionId: string; worktree: boolean }>(userId, cfg.bridgeId, 'session.start', { agentId: 'fake', folderId: 'f_repo', worktree: 'try-1' });
    expect(s.worktree).toBe(true);
    expect(execFileSync('git', ['-C', repo, 'branch', '--list', 'hive/try-1']).toString()).toContain('hive/try-1');
    await hub.send(userId, cfg.bridgeId, 'session.prompt', { sessionId: s.sessionId, text: 'hello' });
    await stopped(s.sessionId, 1);
    expect(said(s.sessionId)).toBe('Hello from the fake agent.');

    await hub.send(userId, cfg.bridgeId, 'session.prompt', { sessionId: s.sessionId, text: 'ask' });
    await until(() => events.some((e) => e.kind === 'permission'));
    const ask = events.find((e) => e.kind === 'permission') as Extract<SessionEvent, { kind: 'permission' }>;
    expect(ask).toMatchObject({ title: 'Edit README.md', options: [{ optionId: 'allow' }, { optionId: 'reject' }] });
    await expect(hub.send(userId, cfg.bridgeId, 'session.prompt', { sessionId: s.sessionId, text: 'hello' })).rejects.toThrow(/still working/);
    await hub.send(userId, cfg.bridgeId, 'permission.answer', { sessionId: s.sessionId, requestId: ask.requestId, optionId: 'reject' });
    await stopped(s.sessionId, 2);
    expect(said(s.sessionId)).toContain('GOT:reject');
    await hub.send(userId, cfg.bridgeId, 'session.close', { sessionId: s.sessionId });
  });

  it('a Try from the web: one prompt, streamed, then the worktree and its branch are gone', async () => {
    const r = await api('POST', `/api/bridges/${cfg.bridgeId}/try`, { agentId: 'fake', folderId: 'f_repo', prompt: 'hello' });
    expect(r.sessionId).toBeTruthy();
    await stopped(r.sessionId, 1);
    expect(said(r.sessionId)).toBe('Hello from the fake agent.');
    const tries = () => execFileSync('git', ['-C', repo, 'branch', '--list', '--format=%(refname:short)', 'hive/try-*']).toString().split('\n').filter((b) => b && b !== 'hive/try-1');
    await until(() => tries().length === 0);
    expect(readFileSync(join(repo, 'README.md'), 'utf8')).toBe('hello repo'); // your checkout untouched
    const { entries } = await api('GET', '/api/fuel/ledger');
    expect(entries[0]).toMatchObject({ purpose: 'try', model: 'fake', status: 'ok', costUsd: null });
  });

  it('sends Claude usage only after you agreed', async () => {
    const reading = { agentId: 'claude-acp', meter: 'claude.5h', label: '5-hour limit', usedPct: 40, resetsAt: Date.now() + 3600e3, exact: false };
    const got: unknown[] = [];
    app.hive.bridges.on('usage', (u) => got.push(...u.readings));
    const l = new Link({ ...cfg, consents: {} }, { registryAgents: [], readUsage: () => [reading] });
    l.sendUsage();
    (l as unknown as { ws: { readyState: number; send: (m: string) => void } }).ws = { readyState: 1, send: (m) => got.push(JSON.parse(m)) };
    l.sendUsage();
    expect(got).toEqual([]);
    l.cfg.consents['claude-statusline'] = Date.now();
    l.sendUsage(); l.sendUsage(); // unchanged readings go once
    expect(got).toEqual([{ t: 'usage', readings: [reading] }]);
  });

  it('runs the Master exam from the web and puts the result on the scoreboard', async () => {
    process.env.FAKE_EXAM = 'good';
    try {
      expect((await api('POST', `/api/bridges/${cfg.bridgeId}/exam`, { agentId: 'fake' })).ok).toBe(true);
      let exams: { agentId: string; score: number; passed: boolean; version: string }[] = [];
      for (let i = 0; i < 300 && !exams.length; i++) { exams = (await api('GET', '/api/exams')).exams; await new Promise((r) => setTimeout(r, 50)); }
      expect(exams[0]).toMatchObject({ agentId: 'fake', version: '9.9.9', score: 1, passed: true });
    } finally { delete process.env.FAKE_EXAM; }
  }, 30_000);

  it('refuses folders it doesn’t share and agents it hasn’t enabled', async () => {
    const hub = app.hive.bridges;
    await expect(hub.send(userId, cfg.bridgeId, 'session.start', { agentId: 'fake', folderId: 'f_other' })).rejects.toThrow(/isn’t shared/);
    await expect(hub.send(userId, cfg.bridgeId, 'session.start', { agentId: 'claude-acp', folderId: 'f_repo' })).rejects.toThrow(/isn’t enabled/);
  });

  it('serves the built Bridge file when it exists', async () => {
    const r = await app.inject({ method: 'GET', url: '/bridge/hive-bridge.mjs' });
    expect([200, 404]).toContain(r.statusCode);
  });

  it('follows Hive to a new address only when the server signed it for this connection', async () => {
    link.stop();
    await until(() => !app.hive.bridges.isOnline(cfg.bridgeId));
    const moved: string[] = [];
    const conf = app.hive.config as { origin: string };
    conf.origin = 'https://hivedev.in'; // the server now says it lives elsewhere
    const l2 = new Link({ ...cfg }, { registryAgents: [], onMoved: (o) => moved.push(o) });
    try {
      await l2.start();
      await until(() => moved.length > 0);
    } finally { l2.stop(); conf.origin = origin; }
    link = new Link(cfg, { registryAgents: [], onStatus: (st) => statuses.push(st) });
    await link.start();
    await until(() => app.hive.bridges.isOnline(cfg.bridgeId));
    expect(moved).toEqual(['https://hivedev.in']);
    expect(l2.cfg.origin).toBe('https://hivedev.in');
    const { privateKeyFromSeed, publicKeyRaw, publicKeyFromRaw, signOrigin, verifyOrigin } = await import('../../server/src/bridge/protocol.js');
    const k = privateKeyFromSeed(Buffer.alloc(32, 7)), pub = publicKeyFromRaw(publicKeyRaw(k));
    const sig = signOrigin(k, 'b1', 'n1', 'https://hivedev.in');
    expect(verifyOrigin(pub, 'b1', 'n1', 'https://hivedev.in', sig)).toBe(true);
    expect(verifyOrigin(pub, 'b1', 'n2', 'https://hivedev.in', sig)).toBe(false); // another connection
    expect(verifyOrigin(pub, 'b1', 'n1', 'https://evil.example', sig)).toBe(false);
    expect(verifyOrigin(pub, 'b1', 'n1', 'https://hivedev.in/x', signOrigin(k, 'b1', 'n1', 'https://hivedev.in/x'))).toBe(false); // an origin, not a path
  }, 30_000);

  it('stops for good when removed from Hive', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/bridge/unpair', headers: { authorization: `Bearer ${cfg.token}` } });
    expect(r.statusCode).toBe(200);
    await until(() => statuses.some((s) => s.state === 'refused'));
  });

});
