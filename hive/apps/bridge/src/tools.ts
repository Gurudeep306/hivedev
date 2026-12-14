// Worktree tools for agents that run on Hive's server (API sources), not on this machine.
// Same rules as an ACP agent: only inside the run's worktree, only the folder's allowed programs, nothing written when read-only.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { Blocked, cleanEnv, mustBeAllowed, mustBeInside, readOnlyGit } from './policy.js';

const MAX_READ = 200 * 1024;
const MAX_WRITE = 1024 * 1024;
const MAX_OUT = 64 * 1024;
const MAX_LIST = 2000;
const RUN_MS = 10 * 60_000;

/** A path the model gave, relative to the worktree, checked to stay inside it. */
function at(root: string, p: unknown, verb: string) {
  const s = String(p ?? '').trim() || '.';
  if (isAbsolute(s) || s.includes('\0')) throw new Blocked(`${verb} ${s.slice(0, 200)} (give a path inside the work folder)`);
  const full = resolve(root, s);
  mustBeInside(root, full, verb);
  if (/(^|[\\/])\.git([\\/]|$)/.test(full.slice(root.length))) throw new Blocked(`${verb} inside .git`);
  return full;
}

function exec(cmd: string, args: string[], cwd: string, ms = RUN_MS) {
  return new Promise<{ code: number | null; out: string; truncated: boolean }>((res) => {
    let out = '', truncated = false;
    const child = spawn(cmd, args, { cwd, env: cleanEnv(), shell: false, windowsHide: true });
    const add = (d: Buffer) => { out += d.toString(); if (out.length > MAX_OUT) { out = out.slice(-MAX_OUT); truncated = true; } };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => { out += `\n(stopped after ${Math.round(ms / 60_000)} minutes)`; child.kill(); }, ms);
    child.on('error', (e) => { clearTimeout(timer); res({ code: 127, out: `${out}\n${e.message}`, truncated }); });
    child.on('close', (code) => { clearTimeout(timer); res({ code, out, truncated }); });
  });
}

export async function wtList(root: string, path: unknown) {
  const dir = at(root, path, 'listing');
  const r = await exec('git', ['ls-files', '-co', '--exclude-standard', '--', '.'], dir, 60_000);
  const files = r.out.split('\n').filter(Boolean);
  return { files: files.slice(0, MAX_LIST), truncated: files.length > MAX_LIST };
}

export function wtRead(root: string, path: unknown) {
  const f = at(root, path, 'reading');
  if (statSync(f).size > MAX_READ * 4) return { content: readFileSync(f, 'utf8').slice(0, MAX_READ), truncated: true };
  const content = readFileSync(f, 'utf8');
  return { content: content.slice(0, MAX_READ), truncated: content.length > MAX_READ };
}

export function wtWrite(root: string, path: unknown, content: unknown, readOnly: boolean) {
  if (readOnly) throw new Blocked(`writing ${String(path).slice(0, 200)} (this step is read-only)`);
  const f = at(root, path, 'writing');
  const text = String(content ?? '');
  if (text.length > MAX_WRITE) throw new Blocked(`writing ${String(path).slice(0, 200)} (over 1 MB)`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
  return { bytes: Buffer.byteLength(text) };
}

export async function wtRun(root: string, command: unknown, args: unknown, allowed: string[], readOnly: boolean) {
  const cmd = String(command ?? '');
  const argv = Array.isArray(args) ? args.slice(0, 100).map((a) => String(a).slice(0, 2000)) : [];
  mustBeAllowed(cmd, allowed);
  if (readOnly && !(cmd === 'git' && readOnlyGit(argv))) throw new Blocked(`running ${cmd} ${argv.join(' ')} (this step is read-only)`.slice(0, 200));
  const r = await exec(cmd, argv, root);
  return { exitCode: r.code, output: r.out, truncated: r.truncated };
}
