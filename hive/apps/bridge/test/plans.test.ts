// Plan accounts on the Bridge: many accounts per program, each signed in in its own folder, chat only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../src/config.js';
import { accountDir, dropAccount, newAccount, planAsk, PlanLogin, planState, readAskLine, readLoginLine, type LoginEvent } from '../src/plans.js';

const FAKE = fileURLToPath(new URL('./fake-plan.mjs', import.meta.url));
let dir: string, cfg: Config;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'hive-plans-'));
  process.env.HIVE_BRIDGE_HOME = dir;
  chmodSync(FAKE, 0o755);
  cfg = { origin: 'http://127.0.0.1', bridgeId: 'b', token: 't', serverKey: 'k', name: 'n', folders: [], agents: {}, enabled: [], consents: {}, accounts: [], planBins: { claude: FAKE, codex: FAKE, antigravity: FAKE } };
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const login = (a: ReturnType<typeof newAccount>) => {
  const seen: LoginEvent[] = [];
  let l!: PlanLogin;
  const ended = new Promise<LoginEvent>((res) => { l = new PlanLogin(cfg, a, (e) => { seen.push(e); if (e.state === 'done' || e.state === 'failed') res(e); }); });
  l.start();
  return { l, seen, ended };
};
const until = async (fn: () => boolean) => { const end = Date.now() + 5000; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

describe('plan accounts', () => {
  it('keeps each account in its own folder, and two accounts of one program apart', async () => {
    const work = newAccount('claude', 'Work'), home = newAccount('claude', 'Home');
    expect(work.id).toMatch(/^claude-[0-9a-f]{8}$/);
    expect(accountDir(work.id)).not.toBe(accountDir(home.id));
    expect(await planState(cfg, work)).toMatchObject({ installed: true, signedIn: 'no', version: '1.2.3' });

    // Claude Code: the page link goes to Hive, the code comes back pasted.
    const s = login(work);
    await until(() => s.seen.some((e) => e.state === 'paste'));
    expect(s.seen.find((e) => e.state === 'open')?.url).toBe('https://claude.ai/oauth/authorize?code=true&state=fake');
    s.l.paste('GOOD-CODE');
    expect((await s.ended).state).toBe('done');
    expect((await planState(cfg, work)).signedIn).toBe('yes');
    expect((await planState(cfg, home)).signedIn).toBe('no'); // the other account is still its own

    let streamed = '';
    const r = await planAsk(cfg, work, 'User: hi\n\nSay hello', (d) => { streamed += d; });
    expect(r).toEqual({ ok: true, text: 'Fake claude heard: Say hello', error: undefined });
    expect(streamed).toBe('Fake claude heard: Say hello');

    const out = await planAsk(cfg, home, 'hello', () => undefined);
    expect(out.ok).toBe(false);
    expect(out.error).toContain('Not logged in');
    dropAccount(home.id);
    expect(existsSync(accountDir(home.id))).toBe(false);
  });

  it('a wrong pasted code fails, and bad input is refused', async () => {
    const a = newAccount('antigravity', 'Google');
    const s = login(a);
    await until(() => s.seen.some((e) => e.state === 'paste'));
    expect(() => s.l.paste('two\nlines')).toThrow();
    s.l.paste('WRONG');
    const end = await s.ended;
    expect(end.state).toBe('failed');
    expect(end.text).toContain('Invalid code');
    expect(() => dropAccount('../../etc')).toThrow();
  });

  it('Codex signs in with a device code and answers', async () => {
    const a = newAccount('codex', 'Plus');
    const s = login(a);
    expect((await s.ended).state).toBe('done');
    const open = s.seen.filter((e) => e.state === 'open');
    expect(open.at(-1)).toMatchObject({ url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' });
    const r = await planAsk(cfg, a, 'What is 2+2?', () => undefined);
    expect(r.text).toBe('Fake codex heard: What is 2+2?');
  });

  it('Antigravity answers once signed in', async () => {
    const a = newAccount('antigravity', 'Pro');
    const s = login(a);
    await until(() => s.seen.some((e) => e.state === 'paste'));
    s.l.paste('GOOD-CODE');
    await s.ended;
    expect((await planAsk(cfg, a, 'ping', () => undefined)).text).toBe('Fake antigravity heard: ping');
  });

  it('says so when a program is not installed', async () => {
    const a = newAccount('codex', 'X');
    const st = await planState({ ...cfg, planBins: { codex: join(dir, 'nope') } }, a);
    expect(st).toMatchObject({ installed: false });
    expect(st.detail).toContain('npm install -g @openai/codex');
  });

  it('reads output lines without trusting them', () => {
    const seen = {};
    expect(readLoginLine('\x1b[2m   https://auth.openai.com/codex/device\x1b[0m', seen)).toMatchObject({ state: 'open', url: 'https://auth.openai.com/codex/device' });
    expect(readLoginLine('http://evil.test/x', {})).toBeNull(); // only https pages are passed on
    expect(readAskLine('claude', 'not json')).toBeNull();
    expect(readAskLine('codex', '{"type":"turn.failed","error":{"message":"usage limit reached"}}')).toEqual({ error: 'usage limit reached' });
    expect(readAskLine('claude', '{"type":"result","is_error":true,"result":"Claude AI usage limit reached"}')).toEqual({ error: 'Claude AI usage limit reached' });
  });
});
