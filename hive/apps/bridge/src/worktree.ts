import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { home } from './config.js';

const git = promisify(execFile);
const safe = (s: string) => s.replace(/[^\w.-]/g, '-').slice(0, 60);

export async function isGitRepo(path: string) {
  try { const r = await git('git', ['-C', path, 'rev-parse', '--is-inside-work-tree']); return r.stdout.trim() === 'true'; } catch { return false; }
}

/** One branch and one worktree per worker, under the Bridge's own folder, so your checkout is never touched. */
export async function addWorktree(repo: string, name: string) {
  const dir = join(home(), 'worktrees', safe(name));
  const branch = `hive/${safe(name)}`;
  if (existsSync(dir)) return { dir, branch };
  mkdirSync(join(home(), 'worktrees'), { recursive: true, mode: 0o700 });
  await git('git', ['-C', repo, 'worktree', 'add', '-b', branch, dir, 'HEAD']);
  return { dir, branch };
}

/** Removes a worktree; with `dropBranch`, its `hive/…` branch too (a Try keeps nothing). */
export async function removeWorktree(repo: string, dir: string, dropBranch = false) {
  try { await git('git', ['-C', repo, 'worktree', 'remove', '--force', dir]); } catch { /* already gone */ }
  if (dropBranch) try { await git('git', ['-C', repo, 'branch', '-D', `hive/${basename(dir)}`]); } catch { /* none */ }
}
