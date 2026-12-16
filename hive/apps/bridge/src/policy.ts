import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export class Blocked extends Error { constructor(public what: string) { super(`Blocked by your Bridge: ${what}`); } }

/** The real path, resolving symlinks, even for a file that doesn't exist yet (its nearest existing parent is resolved). */
function real(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) { const up = dirname(cur); if (up === cur) break; tail.unshift(basename(cur)); cur = up; }
  return resolve(realpathSync(cur), ...tail);
}

/** True when `p` is `root` or inside it, after resolving symlinks (so a link can't point an agent outside). */
export function inside(root: string, p: string): boolean {
  if (!isAbsolute(p)) return false;
  const r = relative(real(root), real(p));
  return r === '' || (!r.startsWith('..') && !isAbsolute(r) && !r.split(sep).includes('..'));
}
export function mustBeInside(root: string, p: string, verb: string) {
  if (!inside(root, p)) throw new Blocked(`${verb} outside the work folder (${p})`);
}

/** Programs are allowed by bare name only (no paths, no shells), from the folder's list. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'env', 'sudo', 'su', 'doas']);
export function allowedCommand(cmd: string, allowed: string[]): boolean {
  if (!cmd || cmd.includes('/') || cmd.includes('\\')) return false;
  const name = cmd.toLowerCase().replace(/\.exe$/, '');
  if (SHELLS.has(name) || SHELLS.has(cmd.toLowerCase())) return false;
  return allowed.map((a) => a.toLowerCase()).includes(name);
}
export function mustBeAllowed(cmd: string, allowed: string[]) {
  if (!allowedCommand(cmd, allowed)) throw new Blocked(`running “${cmd}” (not in this folder’s allowed commands)`);
}

/** Environment for agent terminals: no Hive or Bridge secrets, ever. */
export function cleanEnv(extra: { name: string; value: string }[] = []) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^HIVE_/i.test(k)) env[k] = v;
  for (const e of extra) if (!/^HIVE_/i.test(e.name)) env[e.name] = e.value;
  return env;
}

/** In a read-only session (planning, review), only these git subcommands run, and nothing is written. */
const READ_ONLY_GIT = ['log', 'diff', 'show', 'status', 'grep', 'ls-files', 'blame', 'rev-parse'];
export const readOnlyGit = (args: string[]) => READ_ONLY_GIT.includes(args[0] ?? '') && !args.some((a) => /^(--output|-O|--open-files-in-pager|--ext-diff)/.test(a));
