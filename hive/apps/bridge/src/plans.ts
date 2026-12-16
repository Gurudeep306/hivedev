// Plan accounts: the official Claude Code, Codex and Antigravity programs, run on this machine,
// signed in by you, one folder per account. Hive never sees a login: only the answers.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { PlanLimit } from '../../server/src/bridge/protocol.js';
import { join } from 'node:path';
import { home, type Config } from './config.js';

export const PLAN_CLIS = ['claude', 'codex', 'antigravity'] as const;
export type PlanCli = (typeof PLAN_CLIS)[number];
export type PlanAccount = { id: string; cli: PlanCli; label: string };
export type PlanState = PlanAccount & { installed: boolean; signedIn: 'yes' | 'no' | 'unknown'; version: string | null; detail: string | null; limits: PlanLimit[]; limitsAt: number | null };

type Spec = {
  name: string; bin: string;
  /** The environment that keeps this account's login in its own folder, and keeps API keys out so the plan is used. */
  env: (dir: string) => Record<string, string | undefined>;
  login: string[]; status: string[];
  /** How a prompt is passed: on stdin, or as the last argument. */
  ask: (prompt: string) => { args: string[]; stdin: string | null };
  install: string;
};

const SPECS: Record<PlanCli, Spec> = {
  claude: {
    name: 'Claude Code', bin: 'claude',
    env: (dir) => ({ CLAUDE_CONFIG_DIR: dir, ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, CLAUDE_CODE_OAUTH_TOKEN: undefined }),
    login: ['auth', 'login'], status: ['auth', 'status'],
    ask: () => ({ args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--disallowedTools', 'Bash,Edit,Write,NotebookEdit'], stdin: '' }),
    install: 'npm install -g @anthropic-ai/claude-code',
  },
  codex: {
    name: 'Codex', bin: 'codex',
    env: (dir) => ({ CODEX_HOME: dir, OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined }),
    login: ['login', '--device-auth'], status: ['login', 'status'],
    ask: () => ({ args: ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '-'], stdin: '' }),
    install: 'npm install -g @openai/codex',
  },
  antigravity: {
    name: 'Antigravity', bin: 'agy',
    // Antigravity keeps its login under the home folder, so each account gets its own.
    env: (dir) => ({ HOME: dir, USERPROFILE: dir, GEMINI_API_KEY: undefined, GOOGLE_API_KEY: undefined }),
    login: ['login'], status: ['login', '--status'],
    ask: (prompt) => ({ args: ['-p', prompt, '--output-format', 'stream-json'], stdin: null }),
    install: 'See antigravity.google for the CLI installer',
  },
};
export const planSpec = (cli: PlanCli) => SPECS[cli];
export const isPlanCli = (x: unknown): x is PlanCli => PLAN_CLIS.includes(x as PlanCli);

export const accountDir = (id: string) => join(home(), 'accounts', id);
const bin = (cfg: Config, cli: PlanCli) => cfg.planBins?.[cli] ?? SPECS[cli].bin;
const envFor = (cli: PlanCli, id: string) => {
  const env: Record<string, string | undefined> = { ...process.env, ...SPECS[cli].env(accountDir(id)), NO_COLOR: '1', CI: '1' };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  return env as NodeJS.ProcessEnv;
};
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;
export const clean = (s: string) => s.replace(ANSI, '').replace(/\r/g, '');

export function newAccount(cli: PlanCli, label: string): PlanAccount {
  const id = `${cli}-${randomBytes(4).toString('hex')}`;
  mkdirSync(accountDir(id), { recursive: true, mode: 0o700 });
  return { id, cli, label: label.trim().slice(0, 40) || 'Main' };
}
export function dropAccount(id: string) {
  if (!/^[a-z]+-[0-9a-f]{8}$/.test(id)) throw new Error('Bad account.');
  rmSync(accountDir(id), { recursive: true, force: true });
}

/** Runs a short command for one account and waits. Never a shell. */
function quick(cfg: Config, a: PlanAccount, args: string[], ms = 15_000): Promise<{ code: number | null; out: string; missing: boolean }> {
  return new Promise((done) => {
    mkdirSync(accountDir(a.id), { recursive: true, mode: 0o700 });
    let out = '';
    let p: ChildProcess;
    try { p = spawn(bin(cfg, a.cli), args, { env: envFor(a.cli, a.id), cwd: accountDir(a.id), stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return done({ code: null, out: '', missing: true }); }
    const t = setTimeout(() => p.kill(), ms);
    p.stdout?.on('data', (d) => { out += d; });
    p.stderr?.on('data', (d) => { out += d; });
    p.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); done({ code: null, out: e.message, missing: e.code === 'ENOENT' }); });
    p.on('close', (code) => { clearTimeout(t); done({ code, out: clean(out).slice(0, 4000), missing: false }); });
  });
}

/** Installed? Signed in? Asked of the program itself, for this account's folder. */
export async function planState(cfg: Config, a: PlanAccount): Promise<PlanState> {
  const v = await quick(cfg, a, ['--version'], 10_000);
  const { limits, at: limitsAt } = readLimits(a.id);
  if (v.missing) return { ...a, limits, limitsAt, installed: false, signedIn: 'unknown', version: null, detail: `${SPECS[a.cli].name} isn’t installed on this computer. Install: ${SPECS[a.cli].install}` };
  const version = v.out.match(/\d+\.\d+\.\d+/)?.[0] ?? null;
  const s = await quick(cfg, a, SPECS[a.cli].status);
  const text = s.out.trim();
  const no = /not (logged|signed) in|logged out|no credentials|not authenticated|"loggedIn":\s*false|please (log|sign) in/i.test(text);
  const yes = !no && (s.code === 0 || /logged in|signed in|"loggedIn":\s*true/i.test(text));
  return { ...a, limits, limitsAt, installed: true, version, signedIn: yes ? 'yes' : s.code === null ? 'unknown' : 'no', detail: yes ? null : (text.split('\n').find((l) => l.trim())?.slice(0, 280) ?? null) };
}

export type LoginEvent = { state: 'working' | 'open' | 'paste' | 'done' | 'failed'; url?: string; code?: string; text?: string };
const URL_RE = /https:\/\/[^\s"'<>]+/;
const CODE_RE = /\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/;
const PASTE_RE = /paste|enter (the |your )?(authori[sz]ation )?code|code here/i;

/** What a line of login output asks of you: open a page, type a code there, or paste one back. */
export function readLoginLine(line: string, seen: { url?: string; code?: string }): LoginEvent | null {
  const l = clean(line).trim();
  if (!l) return null;
  const url = l.match(URL_RE)?.[0]?.replace(/[).,]+$/, '');
  const code = !url ? l.match(CODE_RE)?.[0] : undefined;
  if (url && url !== seen.url) { seen.url = url; return { state: 'open', url, code: seen.code }; }
  if (code && code !== seen.code) { seen.code = code; return { state: 'open', url: seen.url, code }; }
  if (PASTE_RE.test(l)) return { state: 'paste', url: seen.url, text: l.slice(0, 200) };
  return null;
}

/** One sign-in in progress: the program's own login, its page link passed on to Hive's web page. */
export class PlanLogin {
  private p: ChildProcess | null = null;
  private seen: { url?: string; code?: string } = {};
  private tail = '';
  constructor(private cfg: Config, private a: PlanAccount, private on: (e: LoginEvent) => void) {}

  start() {
    mkdirSync(accountDir(this.a.id), { recursive: true, mode: 0o700 });
    this.on({ state: 'working' });
    try {
      this.p = spawn(bin(this.cfg, this.a.cli), SPECS[this.a.cli].login, { env: { ...envFor(this.a.cli, this.a.id), BROWSER: 'false' }, cwd: accountDir(this.a.id), stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { this.on({ state: 'failed', text: (e as Error).message }); return; }
    const t = setTimeout(() => { this.p?.kill(); this.on({ state: 'failed', text: 'Sign-in took longer than 10 minutes. Try again.' }); }, 10 * 60_000);
    const feed = (d: Buffer) => {
      const s = String(d);
      this.tail = (this.tail + s).slice(-2000);
      for (const line of s.split('\n')) { const e = readLoginLine(line, this.seen); if (e) this.on(e); }
    };
    this.p.stdout?.on('data', feed);
    this.p.stderr?.on('data', feed);
    this.p.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); this.on({ state: 'failed', text: e.code === 'ENOENT' ? `${SPECS[this.a.cli].name} isn’t installed on this computer. Install: ${SPECS[this.a.cli].install}` : e.message }); });
    this.p.on('close', async (code) => {
      clearTimeout(t);
      const s = await planState(this.cfg, this.a).catch(() => null);
      if (s?.signedIn === 'yes' || (code === 0 && s?.signedIn !== 'no')) this.on({ state: 'done' });
      else this.on({ state: 'failed', text: clean(this.tail).trim().split('\n').filter(Boolean).at(-1)?.slice(0, 280) ?? 'Sign-in didn’t finish.' });
    });
  }
  paste(code: string) {
    const c = code.trim();
    if (!c || c.length > 2000 || /[\r\n]/.test(c)) throw new Error('That code doesn’t look right.');
    if (!this.p?.stdin?.writable) throw new Error('That sign-in has ended. Start it again.');
    this.p.stdin.write(`${c}\n`);
    this.on({ state: 'working', text: 'Checking the code…' });
  }
  stop() { this.p?.kill(); }
}

// ── Limits ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Each program says how much of its plan is used, in its own words. Claude Code sends `rate_limit_event` lines
// (status, resetsAt in seconds, rateLimitType, utilization as a fraction); Codex sends `rate_limits` with
// `used_percent`, `window_minutes` and `resets_at` / `resets_in_seconds`. When a limit is hit both also say so in their
// error text. Only these numbers are kept: no prompt, answer or login.

const WINDOW: Record<string, string> = { five_hour: '5-hour limit', seven_day: 'Weekly limit', seven_day_opus: 'Weekly Opus limit', seven_day_sonnet: 'Weekly Sonnet limit', overage: 'Extra usage' };
const secs = (v: unknown, now: number): number | null => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v.trim()) { const n = Number(v); if (Number.isFinite(n)) return secs(n, now); const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
};
const pct = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1000, v)) : null);
const windowLabel = (min: unknown) => {
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return 'Usage limit';
  if (min === 300) return '5-hour limit';
  if (min === 10080) return 'Weekly limit';
  return min % 1440 === 0 ? `${min / 1440}-day limit` : min % 60 === 0 ? `${min / 60}-hour limit` : `${min}-minute limit`;
};
const statusOf = (used: number | null, s?: unknown): PlanLimit['status'] => (s === 'rejected' || (used ?? 0) >= 100 ? 'hit' : s === 'allowed_warning' || (used ?? 0) >= 80 ? 'warn' : 'ok');

/** Limits in one JSON line of a program's output, or null when the line has none. */
export function readLimitLine(cli: PlanCli, o: Record<string, any>, now = Date.now()): PlanLimit[] | null {
  if (cli === 'claude') {
    if (o.type !== 'rate_limit_event' || !o.rate_limit_info || typeof o.rate_limit_info !== 'object') return null;
    const info = o.rate_limit_info, out: PlanLimit[] = [];
    // Every window the program tracked, when it sends them; else the one that is limiting now.
    for (const [k, w] of Object.entries(info as Record<string, any>)) {
      if (!WINDOW[k] || !w || typeof w !== 'object') continue;
      const used = typeof w.utilization === 'number' ? pct(w.utilization * 100) : null;
      out.push({ label: WINDOW[k]!, usedPct: used, resetsAt: secs(w.resetsAt, now), status: statusOf(used, w.status) });
    }
    if (!out.length) {
      const used = typeof info.utilization === 'number' ? pct(info.utilization * 100) : null;
      out.push({ label: WINDOW[String(info.rateLimitType)] ?? 'Usage limit', usedPct: used, resetsAt: secs(info.resetsAt, now), status: statusOf(used, info.status) });
    }
    return out;
  }
  if (cli === 'codex') {
    const rl = o.rate_limits ?? o.msg?.rate_limits ?? o.payload?.rate_limits ?? o.info?.rate_limits ?? o.msg?.info?.rate_limits;
    if (!rl || typeof rl !== 'object') return null;
    const wins: any[] = Array.isArray(rl) ? rl.flatMap((x) => [x?.primary_limit ?? x?.primary, x?.secondary_limit ?? x?.secondary]) : [rl.primary ?? rl.primary_limit, rl.secondary ?? rl.secondary_limit];
    const out: PlanLimit[] = [];
    for (const w of wins) {
      if (!w || typeof w !== 'object') continue;
      const used = pct(w.used_percent);
      const resetsAt = secs(w.resets_at, now) ?? (typeof w.resets_in_seconds === 'number' ? now + w.resets_in_seconds * 1000 : null);
      out.push({ label: windowLabel(w.window_minutes), usedPct: used, resetsAt, status: statusOf(used) });
    }
    return out.length ? out : null;
  }
  return null;
}

const HIT = /hit your (?:\w+ )?limit|usage limit (?:reached|exceeded)|limit reached|rate limit(?:ed| exceeded)|out of (?:usage|credits)/i;
/** A limit the program hit, read from its error text, with when it lifts if it says. */
export function limitFromError(text: string, now = Date.now()): PlanLimit | null {
  if (!HIT.test(text)) return null;
  let at: number | null = null;
  const epoch = text.match(/\|(\d{9,13})\b/);
  if (epoch) at = secs(Number(epoch[1]), now);
  const inM = !at && text.match(/(?:try again|resets?) in\s+(?:(\d+)\s*(?:days?|d)\b)?\s*(?:(\d+)\s*(?:hours?|hrs?|h)\b)?\s*(?:(\d+)\s*(?:minutes?|mins?|m)\b)?/i);
  if (inM && (inM[1] || inM[2] || inM[3])) at = now + ((+(inM[1] ?? 0) * 24 + +(inM[2] ?? 0)) * 60 + +(inM[3] ?? 0)) * 60_000;
  const atM = !at && text.match(/(?:try again at|resets?(?: at)?)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (atM) {
    let h = +atM[1]!; const m = +(atM[2] ?? 0), ap = atM[3]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    if (h < 24 && m < 60) { const d = new Date(now); d.setHours(h, m, 0, 0); if (d.getTime() <= now) d.setDate(d.getDate() + 1); at = d.getTime(); }
  }
  const label = /week/i.test(text) ? 'Weekly limit' : /session|5[- ]hour/i.test(text) ? '5-hour limit' : 'Usage limit';
  return { label, usedPct: 100, resetsAt: at, status: 'hit' };
}

const limitsFile = (id: string) => join(accountDir(id), 'limits.json');
export function readLimits(id: string): { limits: PlanLimit[]; at: number | null } {
  try {
    const j = JSON.parse(readFileSync(limitsFile(id), 'utf8')) as { limits?: PlanLimit[]; at?: number };
    // A window that has reset no longer limits anything.
    const now = Date.now();
    return { limits: (j.limits ?? []).filter((l) => l.resetsAt == null || l.resetsAt > now).slice(0, 8), at: j.at ?? null };
  } catch { return { limits: [], at: null }; }
}
/** Keeps the newest reading of each window. */
export function saveLimits(id: string, fresh: PlanLimit[], now = Date.now()) {
  const old = readLimits(id).limits.filter((l) => !fresh.some((f) => f.label === l.label));
  const limits = [...fresh, ...old].slice(0, 8);
  try { writeFileSync(limitsFile(id), JSON.stringify({ at: now, limits })); } catch { /* the folder may be gone */ }
  return { limits, at: now };
}

/** Pulls answer text out of each program's JSON lines. Unknown lines are skipped, never run. */
export function readAskLine(cli: PlanCli, line: string): { delta?: string; think?: string; final?: string; error?: string; limits?: PlanLimit[] } | null {
  const l = line.trim();
  if (!l) return null;
  let o: Record<string, any>;
  try { o = JSON.parse(l); } catch { return cli === 'antigravity' ? { delta: `${clean(l)}\n` } : null; }
  const limits = readLimitLine(cli, o);
  if (limits) return { limits };
  if (cli === 'claude') {
    if (o.type === 'stream_event' && o.event?.type === 'content_block_delta' && o.event.delta?.type === 'text_delta') return { delta: String(o.event.delta.text ?? '') };
    // Extended thinking, streamed by the program itself.
    if (o.type === 'stream_event' && o.event?.type === 'content_block_delta' && o.event.delta?.type === 'thinking_delta') return { think: String(o.event.delta.thinking ?? '') };
    if (o.type === 'result') return o.is_error ? { error: String(o.result ?? o.subtype ?? 'Claude Code stopped.') } : { final: String(o.result ?? '') };
    return null;
  }
  if (cli === 'codex') {
    const item = o.item ?? o.msg;
    if (o.type === 'item.completed' && item?.type === 'agent_message') return { delta: String(item.text ?? '') };
    if (o.type === 'item.completed' && item?.type === 'reasoning' && item.text) return { think: `${String(item.text)}\n\n` };
    if (o.msg?.type === 'agent_reasoning' && o.msg.text) return { think: `${String(o.msg.text)}\n\n` };
    if (o.msg?.type === 'agent_message') return { delta: String(o.msg.message ?? '') };
    if (o.type === 'error' || o.type === 'turn.failed' || o.msg?.type === 'error') return { error: String(o.message ?? o.error?.message ?? o.msg?.message ?? 'Codex stopped.') };
    return null;
  }
  // Antigravity: deltas and a final result, in whichever field it uses.
  const text = o.delta?.text ?? o.text ?? o.content ?? o.message?.content;
  if (o.type === 'result' || o.type === 'final') return o.is_error || o.error ? { error: String(o.error?.message ?? o.error ?? o.result) } : { final: String(o.result ?? text ?? '') };
  if (o.type === 'error') return { error: String(o.message ?? o.error ?? 'Antigravity stopped.') };
  if (typeof text === 'string' && /thought|thinking|reasoning/i.test(String(o.type ?? ''))) return { think: text };
  if (typeof text === 'string' && /delta|chunk|assistant|message|text/i.test(String(o.type ?? 'text'))) return { delta: text };
  return null;
}

/** One answer from one account. Runs in an empty folder with editing tools off: chat only. */
export function planAsk(cfg: Config, a: PlanAccount, prompt: string, onDelta: (d: string) => void, signal?: AbortSignal, onLimits?: (l: PlanLimit[]) => void, onThink?: (d: string) => void): Promise<{ ok: boolean; text: string; error?: string; limitHit?: PlanLimit }> {
  const dir = join(accountDir(a.id), 'chat');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const how = SPECS[a.cli].ask(prompt.slice(0, 100_000));
  return new Promise((done) => {
    let p: ChildProcess;
    try { p = spawn(bin(cfg, a.cli), how.args, { env: envFor(a.cli, a.id), cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return done({ ok: false, text: '', error: (e as Error).message }); }
    let text = '', final: string | null = null, error: string | null = null, buf = '', err = '';
    let reported: PlanLimit[] = [];
    const t = setTimeout(() => p.kill(), 10 * 60_000);
    signal?.addEventListener('abort', () => p.kill(), { once: true });
    p.stdout?.on('data', (d) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const r = readAskLine(a.cli, buf.slice(0, i)); buf = buf.slice(i + 1);
        if (r?.delta) { text += r.delta; onDelta(r.delta); }
        if (r?.think) onThink?.(r.think);
        if (r?.final !== undefined) final = r.final;
        if (r?.error) error = r.error;
        if (r?.limits) { onLimits?.(r.limits); reported = reported.concat(r.limits); }
      }
    });
    p.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(t); done({ ok: false, text, error: e.code === 'ENOENT' ? `${SPECS[a.cli].name} isn’t installed on this computer.` : e.message }); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (buf.trim()) { const r = readAskLine(a.cli, buf); if (r?.delta) { text += r.delta; onDelta(r.delta); } if (r?.final !== undefined) final = r.final; if (r?.error) error = r.error; }
      if (final && !text) onDelta(final);
      const out = final || text;
      if (error || (!out && code !== 0)) {
        const why = (error ?? clean(err).trim().split('\n').filter(Boolean).at(-1) ?? `Stopped (${code}).`).slice(0, 500);
        // The program's own report says which window ran out; the error text is only a fallback.
        const hit = reported.find((l) => l.status === 'hit') ?? limitFromError(`${why}\n${clean(err).slice(-600)}`);
        if (hit && !reported.includes(hit)) onLimits?.([hit]);
        return done({ ok: false, text: out, error: why, limitHit: hit ?? undefined });
      }
      done({ ok: !!out, text: out, error: out ? undefined : 'No answer came back.' });
    });
    if (how.stdin !== null) { p.stdin?.end(prompt.slice(0, 100_000)); } else p.stdin?.end();
  });
}
