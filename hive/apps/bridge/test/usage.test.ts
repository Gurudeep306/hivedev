import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as U from '../src/usage.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hb-usage-'));
  process.env.HIVE_BRIDGE_HOME = join(dir, 'bridge');
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'claude');
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.CLAUDE_CONFIG_DIR; });

const input = (extra: object = {}) => JSON.stringify({
  model: { display_name: 'Opus' }, cwd: '/secret/project', transcript_path: '/secret/t.jsonl',
  rate_limits: { five_hour: { used_percentage: 34.5, resets_at: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { used_percentage: 12, resets_at: Math.floor(Date.now() / 1000) + 5 * 86400 } },
  ...extra,
});
const runScript = (stdin: string) => spawnSync(process.execPath, [U.scriptPath()], { input: stdin, encoding: 'utf8' });
const settings = () => JSON.parse(readFileSync(U.settingsPath(), 'utf8'));

describe('Claude status line (with your agreement)', () => {
  it('shows the exact change, installs, keeps only rate_limits, and undoes cleanly', () => {
    mkdirSync(process.env.CLAUDE_CONFIG_DIR!, { recursive: true });
    writeFileSync(U.settingsPath(), JSON.stringify({ model: 'opus', permissions: { allow: ['Bash(ls)'] } }));
    const p = U.plannedChange();
    expect(p.before).toBeNull();
    expect(p.after.command).toContain('claude-statusline.mjs');

    U.install();
    expect(settings()).toMatchObject({ model: 'opus', permissions: { allow: ['Bash(ls)'] }, statusLine: { type: 'command', command: expect.stringContaining('claude-statusline.mjs') } });
    const r = runScript(input());
    expect(r.stdout).toBe('Opus · 5h 35% · 7d 12%');
    const kept = JSON.parse(readFileSync(U.usageFile(), 'utf8'));
    expect(Object.keys(kept).sort()).toEqual(['at', 'rate_limits']);
    expect(JSON.stringify(kept)).not.toContain('secret');

    const readings = U.readClaude();
    expect(readings).toEqual([
      expect.objectContaining({ agentId: 'claude-acp', meter: 'claude.5h', usedPct: 34.5, exact: false }),
      expect.objectContaining({ meter: 'claude.7d', usedPct: 12 }),
    ]);

    U.uninstall();
    expect(settings()).toEqual({ model: 'opus', permissions: { allow: ['Bash(ls)'] } });
    expect(existsSync(U.scriptPath()) || existsSync(U.usageFile())).toBe(false);
  });

  it('keeps showing your own status line, and puts it back on undo', () => {
    mkdirSync(process.env.CLAUDE_CONFIG_DIR!, { recursive: true });
    const mine = { type: 'command', command: 'echo MINE', padding: 0 };
    writeFileSync(U.settingsPath(), JSON.stringify({ statusLine: mine }));
    expect(U.plannedChange().before).toEqual(mine);
    U.install();
    U.install(); // twice is harmless: your line is not lost
    expect(U.plannedChange()).toMatchObject({ before: mine, already: true });
    expect(runScript(input()).stdout.trim()).toBe('MINE');
    expect(U.readClaude()).toHaveLength(2);
    U.uninstall();
    expect(settings()).toEqual({ statusLine: mine });
  });

  it('refuses settings that aren’t plain JSON', () => {
    mkdirSync(process.env.CLAUDE_CONFIG_DIR!, { recursive: true });
    writeFileSync(U.settingsPath(), '{ // comment\n}');
    expect(() => U.install()).toThrow(/isn’t plain JSON/);
  });

  it('reads seconds, milliseconds and ISO reset times; drops windows that already reset', () => {
    const now = Date.UTC(2026, 11, 14, 12);
    const r = U.parseClaude({ rate_limits: {
      five_hour: { used_percentage: 150, resets_at: now / 1000 + 60 },
      seven_day: { used_percentage: 5, resets_at: new Date(now + 864e5).toISOString() },
    } }, now);
    expect(r.map((x) => [x.meter, x.usedPct, x.resetsAt])).toEqual([['claude.5h', 100, now + 60_000], ['claude.7d', 5, now + 864e5]]);
    expect(U.parseClaude({ rate_limits: { five_hour: { used_percentage: 9, resets_at: now - 1 } } }, now)).toEqual([]);
    expect(U.parseClaude({ rate_limits: { seven_day: { used_percentage: 9 } } }, now)[0]!.resetsAt).toBeNull();
    expect(U.parseClaude({}, now)).toEqual([]);
    expect(U.parseClaude(null, now)).toEqual([]);
  });
});
