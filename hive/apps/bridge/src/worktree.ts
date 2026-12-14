import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { home } from './config.js';

const exec = promisify(execFile);
const safe = (s: string) => s.replace(/[^\w.-]/g, '-').slice(0, 60);
const MAX_DIFF = 2 * 1024 * 1024;

/** Runs git with no prompts and no pager. A commit gets a fallback identity only if you haven't set one. */
async function git(cwd: string, args: string[], opts: { header?: string; maxBuffer?: number } = {}) {
  const pre: string[] = [];
  if (opts.header) pre.push('-c', `http.extraHeader=${opts.header}`);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', LC_ALL: 'C' };
  const r = await exec('git', [...pre, '-C', cwd, ...args], { env, maxBuffer: opts.maxBuffer ?? 16 * 1024 * 1024 });
  return r.stdout;
}
const tryGit = async (cwd: string, args: string[]) => { try { return (await git(cwd, args)).trim(); } catch { return ''; } };

export async function isGitRepo(path: string) {
  return (await tryGit(path, ['rev-parse', '--is-inside-work-tree'])) === 'true';
}

export const worktreeDir = (name: string) => join(home(), 'worktrees', safe(name));

/** One branch and one worktree per worker, under the Bridge's own folder, so your checkout is never touched. */
export async function addWorktree(repo: string, name: string, base = 'HEAD') {
  const dir = worktreeDir(name);
  const branch = `hive/${safe(name)}`;
  if (existsSync(dir)) return { dir, branch };
  mkdirSync(join(home(), 'worktrees'), { recursive: true, mode: 0o700 });
  await git(repo, ['worktree', 'add', '-b', branch, dir, base]);
  return { dir, branch };
}

/** Removes a worktree; with `dropBranch`, its `hive/…` branch too (a Try keeps nothing). */
export async function removeWorktree(repo: string, dir: string, dropBranch = false) {
  try { await git(repo, ['worktree', 'remove', '--force', dir]); } catch { /* already gone */ }
  if (dropBranch) try { await git(repo, ['branch', '-D', `hive/${basename(dir)}`]); } catch { /* none */ }
}

/** A worktree Hive names must belong to the shared folder's repository: no reaching into other repos. */
export async function ownWorktree(repo: string, name: string) {
  const dir = worktreeDir(name);
  if (!existsSync(dir)) throw new Error('That worktree doesn’t exist on this Bridge.');
  const common = resolve(dir, await tryGit(dir, ['rev-parse', '--git-common-dir']));
  const mine = resolve(repo, await tryGit(repo, ['rev-parse', '--git-common-dir']));
  if (realpathSync(common) !== realpathSync(mine)) throw new Error('That worktree belongs to another repository.');
  return dir;
}

export async function fetchOrigin(repo: string, header?: string) {
  await git(repo, ['fetch', '--quiet', 'origin'], { header });
}

export type Changed = { path: string; status: string; added: number; removed: number };

/** What changed on this worktree compared with `base` (committed and not). */
export async function state(dir: string, base: string) {
  const head = (await git(dir, ['rev-parse', 'HEAD'])).trim();
  const baseSha = (await git(dir, ['rev-parse', base])).trim();
  const mergeBase = (await tryGit(dir, ['merge-base', baseSha, 'HEAD'])) || baseSha;
  const files = new Map<string, Changed>();
  for (const line of (await git(dir, ['diff', '--name-status', '--no-renames', mergeBase, 'HEAD'])).split('\n').filter(Boolean)) {
    const [st, ...p] = line.split('\t');
    files.set(p.join('\t'), { path: p.join('\t'), status: st!, added: 0, removed: 0 });
  }
  for (const line of (await git(dir, ['diff', '--numstat', '--no-renames', mergeBase, 'HEAD'])).split('\n').filter(Boolean)) {
    const [a, r, ...p] = line.split('\t');
    const f = files.get(p.join('\t'));
    if (f) { f.added = Number(a) || 0; f.removed = Number(r) || 0; }
  }
  const dirty = (await git(dir, ['status', '--porcelain'])).split('\n').filter(Boolean).map((l) => l.slice(3));
  const commits = Number((await tryGit(dir, ['rev-list', '--count', `${mergeBase}..HEAD`])) || 0);
  return { head, base: baseSha, mergeBase, files: [...files.values()], dirty, commits };
}

export async function diff(dir: string, base: string, history = false) {
  const mergeBase = (await tryGit(dir, ['merge-base', base, 'HEAD'])) || base;
  // history: every commit's own patch, so a secret added and later removed still shows.
  const args = history ? ['log', '-p', '--no-color', '--no-ext-diff', '--no-renames', '--format=commit %H', `${mergeBase}..HEAD`] : ['diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3', mergeBase, 'HEAD'];
  const out = await git(dir, args, { maxBuffer: 64 * 1024 * 1024 });
  return out.length > MAX_DIFF ? { diff: out.slice(0, MAX_DIFF), truncated: true } : { diff: out, truncated: false };
}

async function identity(dir: string) {
  return (await tryGit(dir, ['config', 'user.email'])) ? [] : ['-c', 'user.name=Hive Bridge', '-c', 'user.email=bridge@hive.invalid'];
}

/** Commits anything the agent left uncommitted. Returns the new head, or null when there was nothing. */
export async function commitAll(dir: string, message: string) {
  if (!(await git(dir, ['status', '--porcelain'])).trim()) return null;
  await git(dir, ['add', '-A']);
  await git(dir, [...(await identity(dir)), 'commit', '-q', '--no-verify', '-m', message]);
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

/** Merges a worker's branch in. On a conflict nothing is left half-done: the merge is aborted and the files named. */
export async function merge(dir: string, branch: string, message: string) {
  try {
    await git(dir, [...(await identity(dir)), 'merge', '--no-ff', '-q', '-m', message, branch]);
    return { ok: true as const, head: (await git(dir, ['rev-parse', 'HEAD'])).trim() };
  } catch {
    const conflicts = (await tryGit(dir, ['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean);
    await tryGit(dir, ['merge', '--abort']);
    return { ok: false as const, conflicts };
  }
}

/** Pushes with a token in a one-off header: never in the URL, the config or on disk. */
export async function push(dir: string, remote: string, branch: string, token: string | null, force = false) {
  if (!/^https:\/\//.test(remote) && !(remote.startsWith('/') && remote.endsWith('.git'))) throw new Error('Hive can only push to an https remote.');
  const header = token ? `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` : undefined;
  await git(dir, ['push', '--quiet', ...(force ? ['--force-with-lease'] : []), remote, `HEAD:refs/heads/${branch}`], { header });
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

export async function fetchRef(dir: string, remote: string, ref: string, token: string | null) {
  const header = token ? `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` : undefined;
  await git(dir, ['fetch', '--quiet', remote, ref], { header });
  return (await git(dir, ['rev-parse', 'FETCH_HEAD'])).trim();
}

/** Folds the branch into one commit on top of the merge base (used when an earlier commit held a secret). */
export async function squash(dir: string, base: string, message: string) {
  const mergeBase = (await tryGit(dir, ['merge-base', base, 'HEAD'])) || base;
  await git(dir, ['reset', '--soft', mergeBase]);
  await git(dir, [...(await identity(dir)), 'commit', '-q', '--no-verify', '-m', message]);
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

export async function revert(dir: string, sha: string) {
  const parents = (await git(dir, ['rev-list', '--parents', '-n', '1', sha])).trim().split(' ').length - 1;
  await git(dir, [...(await identity(dir)), 'revert', '--no-edit', ...(parents > 1 ? ['-m', '1'] : []), sha]);
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}
