import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SessionEvent } from '../../server/src/bridge/protocol.js';
import { AgentHost, type PermissionAsk } from '../src/acp-host.js';
import { allowedCommand, inside } from '../src/policy.js';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
const hosts: AgentHost[] = [];
const dirs: string[] = [];
afterEach(() => { hosts.splice(0).forEach((h) => h.close()); dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })); });

function folder() {
  const d = mkdtempSync(join(tmpdir(), 'hive-work-'));
  dirs.push(d);
  writeFileSync(join(d, 'README.md'), 'hello repo');
  return d;
}
async function start(opts: { auth?: string; answer?: (a: PermissionAsk) => Promise<string | null> } = {}) {
  const events: SessionEvent[] = [];
  const asks: PermissionAsk[] = [];
  if (opts.auth) process.env.FAKE_AUTH = opts.auth; else delete process.env.FAKE_AUTH;
  const h = await AgentHost.start({ cmd: process.execPath, args: [FAKE], version: '9.9.9', source: 'manual' }, {
    event: (e) => events.push(e),
    permission: async (a) => { asks.push(a); return opts.answer ? opts.answer(a) : 'allow'; },
  });
  hosts.push(h);
  const said = (sid: string) => events.filter((e) => e.kind === 'text' && e.sessionId === sid).map((e) => (e as { text: string }).text).join('');
  return { h, events, asks, said };
}

describe('ACP host', () => {
  it('starts an agent, asks if it is signed in, and runs a prompt', async () => {
    const { h, said, events } = await start();
    expect(h.init.agentInfo?.name).toBe('fake-agent');
    expect(await h.signedIn()).toEqual({ signedIn: 'yes', detail: 'Test account' });
    const sid = await h.newSession(folder(), ['node']);
    expect(await h.prompt(sid, 'hello')).toBe('end_turn');
    expect(said(sid)).toBe('Hello from the fake agent.');
    expect(events.at(-1)).toEqual({ kind: 'stop', sessionId: sid, stopReason: 'end_turn' });
  });

  it('knows when an agent is signed out, with or without auth/status', async () => {
    const a = await start({ auth: 'out' });
    expect((await a.h.signedIn())).toMatchObject({ signedIn: 'no', detail: expect.stringContaining('Sign in') });
    const b = await start({ auth: 'no-status' });
    expect((await b.h.signedIn()).signedIn).toBe('yes');
  });

  it('reads and writes inside the work folder only', async () => {
    const { h, said, events } = await start();
    const root = folder();
    const sid = await h.newSession(root, []);
    await h.prompt(sid, `read ${join(root, 'README.md')}`);
    expect(said(sid)).toContain('READ:hello repo');
    await h.prompt(sid, `write ${join(root, 'src', 'a.txt')} new file`);
    expect(readFileSync(join(root, 'src', 'a.txt'), 'utf8')).toBe('new file');
    const outside = folder();
    await h.prompt(sid, `read ${join(outside, 'README.md')}`);
    await h.prompt(sid, `write ${join(root, '..', 'escape.txt')} x`);
    // A symlink inside the folder can't be used to reach outside it.
    symlinkSync(outside, join(root, 'link'));
    await h.prompt(sid, `read ${join(root, 'link', 'README.md')}`);
    expect(said(sid)).not.toContain('READ:hello repo READ');
    expect(events.filter((e) => e.kind === 'blocked')).toHaveLength(3);
    expect(said(sid).match(/ERROR:/g)).toHaveLength(3);
  });

  it('runs only allowed programs, without a shell, in the folder', async () => {
    const { h, said, events } = await start();
    const root = folder();
    const sid = await h.newSession(root, ['node', 'git']);
    await h.prompt(sid, 'run node -e process.stdout.write(String(6*7))');
    expect(said(sid)).toContain('EXIT:0 OUT:42');
    await h.prompt(sid, 'run bash -c ls');
    await h.prompt(sid, 'run /bin/ls');
    await h.prompt(sid, 'run curl example.com');
    expect(events.filter((e) => e.kind === 'blocked').map((e) => (e as { what: string }).what)).toEqual([
      expect.stringContaining('“bash”'), expect.stringContaining('“/bin/ls”'), expect.stringContaining('“curl”'),
    ]);
  });

  it('passes permission requests to Hive; a cancel or an error is never an approval', async () => {
    const answers: (string | null | Error)[] = ['allow', 'reject', null, new Error('Hive unreachable'), 'not-an-option'];
    const { h, said, asks } = await start({ answer: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a ?? null; } });
    const sid = await h.newSession(folder(), []);
    for (let i = 0; i < 5; i++) await h.prompt(sid, 'ask');
    expect(said(sid)).toBe('GOT:allowGOT:rejectGOT:cancelledGOT:cancelledGOT:cancelled');
    expect(asks[0]).toMatchObject({ title: 'Edit README.md', options: [{ optionId: 'allow' }, { optionId: 'reject' }] });
  });

  it('reports plans and can cancel a turn', async () => {
    const { h, events } = await start();
    const sid = await h.newSession(folder(), []);
    await h.prompt(sid, 'plan');
    expect(events.find((e) => e.kind === 'plan')).toMatchObject({ entries: [{ content: 'Read the code', status: 'completed' }, { status: 'in_progress' }] });
    const p = h.prompt(sid, 'slow');
    setTimeout(() => h.cancel(sid), 30);
    expect(await p).toBe('cancelled');
  });

  it('says clearly when an agent can’t start', async () => {
    await expect(AgentHost.start({ cmd: 'hive-no-such-agent', args: [], version: null, source: 'manual' }, { event: () => undefined, permission: async () => null })).rejects.toThrow(/Couldn’t start|stopped/);
  });
});

describe('policy', () => {
  it('checks paths after resolving symlinks', () => {
    const root = folder();
    mkdirSync(join(root, 'a'));
    expect(inside(root, join(root, 'a', 'new.txt'))).toBe(true);
    expect(inside(root, root)).toBe(true);
    expect(inside(root, join(root, '..'))).toBe(false);
    expect(inside(root, 'relative/path')).toBe(false);
  });
  it('allows programs by bare name only, never shells', () => {
    expect(allowedCommand('git', ['git'])).toBe(true);
    expect(allowedCommand('git.exe', ['git'])).toBe(true);
    expect(allowedCommand('/usr/bin/git', ['git'])).toBe(false);
    expect(allowedCommand('bash', ['bash'])).toBe(false);
    expect(allowedCommand('sudo', ['sudo'])).toBe(false);
    expect(allowedCommand('rm', ['git'])).toBe(false);
  });
});
