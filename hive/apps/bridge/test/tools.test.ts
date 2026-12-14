// The worktree tools API agents use: a symlink in a repository can't lead outside the work folder.
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { wtRead, wtWrite } from '../src/tools.js';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('worktree tools and symlinks', () => {
  it('refuses to read or write through a link that points outside', () => {
    const base = mkdtempSync(join(tmpdir(), 'hive-tools-')); dirs.push(base);
    const root = join(base, 'wt'); mkdirSync(root);
    writeFileSync(join(base, 'id_rsa'), 'PRIVATE');
    mkdirSync(join(base, 'outside'));
    symlinkSync(join(base, 'id_rsa'), join(root, 'key'));         // a committed link to a secret
    symlinkSync(join(base, 'outside'), join(root, 'out'));        // a link to a folder outside
    writeFileSync(join(root, 'ok.txt'), 'fine');
    expect(wtRead(root, 'ok.txt').content).toBe('fine');
    expect(() => wtRead(root, 'key')).toThrow(/outside the work folder/);
    expect(() => wtRead(root, 'out/x')).toThrow(/outside the work folder/);
    expect(() => wtWrite(root, 'key', 'x', false)).toThrow(/outside the work folder/);
    expect(() => wtWrite(root, 'out/new.txt', 'x', false)).toThrow(/outside the work folder/);
    expect(readFileSync(join(base, 'id_rsa'), 'utf8')).toBe('PRIVATE');
  });
});
