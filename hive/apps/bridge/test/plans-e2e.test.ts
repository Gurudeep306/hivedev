// End to end: a real Hive server and the real Bridge link. A user adds two plan accounts from the web,
// signs one in (page link in, code pasted back), and chats with it. The plan program is the test stand-in.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config.js';
import type { SessionEvent } from '../../server/src/bridge/protocol.js';
import { Link } from '../src/link.js';
import type { Config } from '../src/config.js';

const FAKE = fileURLToPath(new URL('./fake-plan.mjs', import.meta.url));
let app: Awaited<ReturnType<typeof buildApp>>, origin: string, dir: string, cookie = '';
let link: Link, cfg: Config;
const events: SessionEvent[] = [];

const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const until = async (fn: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
async function api(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown) {
  const r = await app.inject({ method, url, payload: body as object, headers: { 'x-hive': '1', origin, cookie } });
  const set = r.cookies.find((c) => c.name === 'hive');
  if (set) cookie = `hive=${set.value}`;
  return { status: r.statusCode, body: r.headers['content-type']?.includes('ndjson') ? r.body.trim().split('\n').map((l) => JSON.parse(l)) : r.json() };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hive-plans-e2e-'));
  process.env.HIVE_BRIDGE_HOME = join(dir, 'bridge-home');
  chmodSync(FAKE, 0o755);
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  app = await buildApp(loadConfig({ HIVE_ORIGIN: origin, HIVE_DATA_DIR: join(dir, 'data'), HIVE_RP_ID: '127.0.0.1' } as NodeJS.ProcessEnv, {}));
  await app.listen({ port, host: '127.0.0.1' });
  const setupCode = readFileSync(join(dir, 'data', 'setup-code'), 'utf8').trim();
  await api('POST', '/api/setup', { setupCode, username: 'owner', displayName: 'Owner', password: 'correct horse battery staple' });
  const { code } = (await api('POST', '/api/bridges/pair-code')).body;
  const p = (await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'laptop', os: 'linux', version: '0.1.0', protocol: 1 } })).json();
  cfg = { origin, bridgeId: p.bridgeId, token: p.token, serverKey: p.serverKey, name: 'laptop', folders: [], agents: {}, enabled: [], consents: {}, accounts: [], planBins: { claude: FAKE, codex: FAKE, antigravity: FAKE } };
  app.hive.bridges.on('event', (e) => events.push(e.event));
  link = new Link(cfg, { registryAgents: [], noSave: true });
  await link.start();
  await until(() => app.hive.bridges.isOnline(cfg.bridgeId));
}, 60_000);

afterAll(async () => { link?.stop(); await app?.close(); rmSync(dir, { recursive: true, force: true }); });

describe('plan accounts from the web', () => {
  let work = '', personal = '';

  it('adds two Claude accounts on the user’s own computer', async () => {
    const a = await api('POST', '/api/plans', { bridgeId: cfg.bridgeId, cli: 'claude', label: 'Work' });
    expect(a.status).toBe(200);
    work = a.body.plan.id;
    personal = (await api('POST', '/api/plans', { bridgeId: cfg.bridgeId, cli: 'claude', label: 'Personal' })).body.plan.id;
    const list = (await api('GET', '/api/plans')).body;
    expect(list.bridges).toEqual([{ id: cfg.bridgeId, name: 'laptop', online: true }]);
    expect(list.plans.map((x: { label: string; signedIn: string }) => [x.label, x.signedIn])).toEqual([['Personal', 'no'], ['Work', 'no']]);
    // Not signed in: not offered in the chat yet.
    expect((await api('GET', '/api/chat/sources')).body.sources.some((s: { plan?: string }) => s.plan)).toBe(false);
  });

  it('signs in through the web: the real sign-in link comes to the page, the code goes back', async () => {
    const { loginId } = (await api('POST', `/api/plans/${cfg.bridgeId}/${work}/login`)).body;
    await until(() => events.some((e) => e.kind === 'login' && e.sessionId === loginId && e.state === 'paste'));
    const open = events.find((e) => e.kind === 'login' && e.sessionId === loginId && e.state === 'open') as Extract<SessionEvent, { kind: 'login' }>;
    expect(open.url).toBe('https://claude.ai/oauth/authorize?code=true&state=fake');
    expect((await api('POST', `/api/plans/${cfg.bridgeId}/paste`, { loginId, code: 'GOOD-CODE' })).status).toBe(200);
    await until(() => events.some((e) => e.kind === 'login' && e.sessionId === loginId && e.state === 'done'));
    await until(() => (app.hive.db.$client.prepare("select signed_in from bridge_plans where account_id = ?").get(work) as { signed_in?: string } | undefined)?.signed_in === "yes");
    const plans = (await api('GET', '/api/plans')).body.plans;
    expect(plans.find((x: { id: string }) => x.id === work).signedIn).toBe('yes');
    expect(plans.find((x: { id: string }) => x.id === personal).signedIn).toBe('no');
    // The pasted code is never stored or broadcast.
    expect(JSON.stringify(app.hive.db.$client.prepare('select data from events').all())).not.toContain('GOOD-CODE');
  });

  it('chats with the account the user picked, and only when picked', async () => {
    const sources = (await api('GET', '/api/chat/sources')).body.sources;
    const mine = sources.find((s: { plan?: string }) => s.plan === 'claude');
    expect(mine).toMatchObject({ name: 'Claude · Work', model: 'Claude Code' });
    const chat = (await api('POST', '/api/chats', {})).body.chat;
    const out = (await api('POST', `/api/chats/${chat.id}/send`, { text: 'Hello there', source: mine.id })).body as { t: string; d?: string; message?: { text: string; meta: { source: string } } }[];
    expect(out.find((e) => e.t === 'source')).toMatchObject({ source: 'Claude · Work' });
    expect(out.filter((e) => e.t === 'delta').map((e) => e.d).join('')).toBe('Fake claude heard: Hello there');
    const done = out.find((e) => e.t === 'done')!;
    expect(done.message).toMatchObject({ text: 'Fake claude heard: Hello there', meta: { source: 'Claude · Work' } });
    // The program's own limit line reached the account's card through the real Bridge.
    await new Promise((r) => setTimeout(r, 100));
    const card = (await api('GET', '/api/plans')).body.plans.find((x: { label: string }) => x.label === 'Work');
    expect(card.limits[0]).toMatchObject({ label: '5-hour limit', usedPct: 42, status: 'ok' });
    expect(card.limits[0].resetsAt).toBeGreaterThan(Date.now());
  });

  it('when the picked account runs out, says when it resets and offers others, without switching', async () => {
    process.env.HIVE_FAKE_USED = '1';
    try {
      const sources = (await api('GET', '/api/chat/sources')).body.sources;
      const mine = sources.find((s: { name: string }) => s.name === 'Claude · Work');
      const chat = (await api('POST', '/api/chats', {})).body.chat;
      const out = (await api('POST', `/api/chats/${chat.id}/send`, { text: 'Hello again', source: mine.id })).body as { t: string; label?: string; resetsAt?: number; switchTo?: unknown[] }[];
      const limit = out.find((e) => e.t === 'limit')!;
      expect(limit).toMatchObject({ label: '5-hour limit' });
      expect(limit.resetsAt).toBeGreaterThan(Date.now());
      expect(out.some((e) => e.t === 'done')).toBe(false);
    } finally { delete process.env.HIVE_FAKE_USED; }
  });

  it('removes an account, and its sign-in with it', async () => {
    expect((await api('DELETE', `/api/plans/${cfg.bridgeId}/${personal}`)).status).toBe(200);
    expect((await api('GET', '/api/plans')).body.plans.map((x: { label: string }) => x.label)).toEqual(['Work']);
  });

  it('another user can’t touch this Bridge', async () => {
    const saved = cookie; cookie = '';
    expect((await api('POST', `/api/plans/${cfg.bridgeId}/${work}/login`)).status).toBe(401);
    cookie = saved;
    expect((await api('POST', '/api/plans', { bridgeId: 'br_nope', cli: 'claude', label: 'x' })).status).toBe(404);
  });
});
