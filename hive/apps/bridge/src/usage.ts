import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { UsageReading } from '../../server/src/bridge/protocol.js';
import { home } from './config.js';

/**
 * Claude plan limits for Fuel, read from Claude Code's status line. Claude Code hands its status-line command a JSON
 * object that includes `rate_limits` (5-hour and 7-day use). With your agreement, the Bridge adds a small status-line
 * script that keeps only `rate_limits` and still shows your previous status line. Nothing else is read or kept.
 */
export const CONSENT = 'claude-statusline';
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
export const settingsPath = () => join(claudeDir(), 'settings.json');
export const scriptPath = () => join(home(), 'claude-statusline.mjs');
const prevPath = () => join(home(), 'claude-statusline.prev.json');
export const usageFile = () => join(home(), 'usage', 'claude.json');

type StatusLine = { type: string; command: string; padding?: number } | undefined;
const ours = (s: StatusLine) => !!s?.command?.includes('claude-statusline.mjs');
const quote = (p: string) => JSON.stringify(p);

function readSettings(): Record<string, unknown> {
  const f = settingsPath();
  if (!existsSync(f)) return {};
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { throw new Error(`${f} isn’t plain JSON, so the Bridge won’t touch it. Add the status line by hand (see hive-bridge usage claude --show).`); }
}
function writeJson(f: string, v: unknown) {
  const tmp = `${f}.hive-tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n');
  renameSync(tmp, f);
}

/** The exact change, before anything is written. */
export function plannedChange() {
  const settings = readSettings();
  const before = settings.statusLine as StatusLine;
  const after = { type: 'command', command: `node ${quote(scriptPath())}` };
  return { file: settingsPath(), before: ours(before) ? (readPrev() ?? null) : before ?? null, after, already: ours(before) };
}
const readPrev = (): StatusLine => existsSync(prevPath()) ? JSON.parse(readFileSync(prevPath(), 'utf8')).statusLine ?? undefined : undefined;

/** The status-line script. Plain Node, no packages; keeps only `rate_limits`. */
export function scriptSource(prevCommand: string | null) {
  return `#!/usr/bin/env node
// Added by Hive Bridge with your agreement. Undo: hive-bridge usage claude --off
// Keeps only "rate_limits" from what Claude Code sends, for your Hive's Fuel page. Shows your previous status line, if any.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
const OUT = ${quote(usageFile())};
const PREV = ${prevCommand ? quote(prevCommand) : 'null'};
let raw = '';
try { raw = readFileSync(0, 'utf8'); } catch {}
let j = null;
try { j = JSON.parse(raw); } catch {}
try {
  if (j && j.rate_limits) {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT + '.tmp', JSON.stringify({ at: Date.now(), rate_limits: j.rate_limits }));
    renameSync(OUT + '.tmp', OUT);
  }
} catch {}
if (PREV) {
  const r = spawnSync(PREV, { shell: true, input: raw, encoding: 'utf8' });
  process.stdout.write(r.stdout || '');
} else {
  const p = (w) => j && j.rate_limits && j.rate_limits[w] && typeof j.rate_limits[w].used_percentage === 'number' ? Math.round(j.rate_limits[w].used_percentage) + '%' : '–';
  process.stdout.write((j && j.model && j.model.display_name ? j.model.display_name + ' · ' : '') + '5h ' + p('five_hour') + ' · 7d ' + p('seven_day'));
}
`;
}

/** Adds the status line. Only called after you typed "yes" to the change shown by `plannedChange()`. */
export function install() {
  const settings = readSettings();
  const current = settings.statusLine as StatusLine;
  const prev = ours(current) ? readPrev() : current;
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  writeJson(prevPath(), { statusLine: prev ?? null });
  writeFileSync(scriptPath(), scriptSource(prev?.command ?? null), { mode: 0o700 });
  try { chmodSync(scriptPath(), 0o700); } catch { /* Windows */ }
  mkdirSync(claudeDir(), { recursive: true });
  writeJson(settingsPath(), { ...settings, statusLine: { ...(prev?.padding != null ? { padding: prev.padding } : {}), type: 'command', command: `node ${quote(scriptPath())}` } });
}

/** Puts your previous status line back (or none) and deletes what the Bridge added. */
export function uninstall() {
  const settings = readSettings();
  if (ours(settings.statusLine as StatusLine)) {
    const prev = readPrev();
    if (prev) settings.statusLine = prev; else delete settings.statusLine;
    writeJson(settingsPath(), settings);
  }
  for (const f of [scriptPath(), prevPath(), usageFile()]) rmSync(f, { force: true });
}

const asMs = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v; // seconds or milliseconds
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isFinite(t) ? t : /^\d+$/.test(v) ? asMs(Number(v)) : null; }
  return null;
};

/**
 * Readings from the last status-line update. Marked not exact ("~") until checked against Claude's own usage page
 * on a real machine (phase 4 review). Windows that have already reset are left out.
 */
export function parseClaude(raw: unknown, now = Date.now()): UsageReading[] {
  const rl = (raw as { rate_limits?: Record<string, { used_percentage?: unknown; resets_at?: unknown } | undefined> })?.rate_limits;
  if (!rl || typeof rl !== 'object') return [];
  const out: UsageReading[] = [];
  for (const [key, meter, label] of [['five_hour', 'claude.5h', '5-hour limit'], ['seven_day', 'claude.7d', '7-day limit']] as const) {
    const w = rl[key];
    const pct = typeof w?.used_percentage === 'number' ? w.used_percentage : null;
    if (pct == null || !Number.isFinite(pct)) continue;
    const resetsAt = asMs(w?.resets_at);
    if (resetsAt != null && resetsAt <= now) continue;
    out.push({ agentId: 'claude-acp', meter, label, usedPct: Math.max(0, Math.min(100, pct)), resetsAt, exact: false });
  }
  return out;
}

export function readClaude(now = Date.now()): UsageReading[] {
  try { return parseClaude(JSON.parse(readFileSync(usageFile(), 'utf8')), now); } catch { return []; }
}
