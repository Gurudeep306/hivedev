import { randomBytes } from 'node:crypto';
import { hostname, platform, release } from 'node:os';
import {
  HEARTBEAT_MS, publicKeyFromRaw, verifyCommand, verifyOrigin, type AgentInfo, type CommandPayload, type PlanInfo, type PlanLimit, type SessionEvent, type UsageReading, type VerifyState,
} from '../../server/src/bridge/protocol.js';
import { AgentHost } from './acp-host.js';
import { forSession, probe, type McpIn } from './mcp.js';
import { save, VERSION, type Config, type Folder } from './config.js';
import { dropAccount, isPlanCli, newAccount, planAsk, PlanLogin, planState, saveLimits } from './plans.js';
import { launchFor, registry, type RegistryAgent } from './registry.js';
import { CONSENT, readClaude } from './usage.js';
import { runExam } from './exam.js';
import { Blocked } from './policy.js';
import { wtList, wtRead, wtRun, wtWrite } from './tools.js';
import { addWorktree, commitAll, diff as gitDiff, fetchRef, isGitRepo, merge as gitMerge, ownWorktree, push as gitPush, removeWorktree, revert as gitRevert, squash as gitSquash, state as gitState } from './worktree.js';

/** Names and refs from the server are checked even though commands are signed. */
const name = (x: unknown) => { const s = String(x ?? ''); if (!/^[\w.-]{1,60}$/.test(s)) throw new Error('Bad worktree name.'); return s; };
const ref = (x: unknown) => { const s = String(x ?? ''); if (!/^[\w./-]{1,200}$/.test(s) || s.startsWith('-') || s.includes('..')) throw new Error('Bad git ref.'); return s; };

type Session = { host: AgentHost; agentId: string; folder: Folder; root: string; worktree: boolean; busy: boolean };
export type Status = { state: 'connecting' | 'online' | 'offline' | 'refused'; detail?: string; sessions: number };
type Opts = { onMoved?: (origin: string) => void; fetch?: typeof fetch; WebSocket?: typeof WebSocket; onStatus?: (s: Status) => void; registryAgents?: RegistryAgent[]; readUsage?: () => UsageReading[]; noSave?: boolean };

const PERMISSION_WAIT_MS = 10 * 60_000;
const USAGE_EVERY_MS = 30_000;
export const osName = () => `${platform() === 'darwin' ? 'macOS' : platform() === 'win32' ? 'Windows' : platform() === 'linux' ? 'Linux' : platform()} ${release().split('.')[0]}`;

/**
 * The Bridge's link to Hive: dials out, says hello, checks every command's signature, runs it, reports back.
 * Reconnects by itself with backoff. Nothing listens on this machine.
 */
export class Link {
  private ws: WebSocket | null = null;
  private st!: VerifyState;
  private beat: NodeJS.Timeout | null = null;
  private usageTimer: NodeJS.Timeout | null = null;
  private lastUsage = '';
  private retry = 1000;
  private stopped = false;
  private sessions = new Map<string, Session>();
  private examining: string | null = null;
  private asks = new Map<string, (optionId: string | null) => void>();
  agents: AgentInfo[] = [];
  plans: PlanInfo[] = [];
  private logins = new Map<string, PlanLogin>();
  private planAsks = new Map<string, AbortController>();
  private serverKey;

  constructor(public cfg: Config, private opts: Opts = {}) {
    this.serverKey = publicKeyFromRaw(Buffer.from(cfg.serverKey, 'base64url'));
  }

  private status(state: Status['state'], detail?: string) { this.opts.onStatus?.({ state, detail, sessions: this.sessions.size }); }
  private async reg() { return this.opts.registryAgents ?? registry(this.opts.fetch); }

  async start() {
    this.stopped = false;
    if (!this.agents.length) await this.checkAgents().catch(() => undefined);
    await this.checkPlans().catch(() => undefined);
    this.connect();
    this.usageTimer = setInterval(() => this.sendUsage(), USAGE_EVERY_MS);
    this.usageTimer.unref?.();
  }

  /** Plan limits read on this machine, only for what you agreed to. Sent when they change. */
  sendUsage(force = false) {
    if (!this.cfg.consents[CONSENT]) return;
    const readings = (this.opts.readUsage ?? readClaude)();
    const key = JSON.stringify(readings);
    if (!readings.length || (key === this.lastUsage && !force)) return;
    this.lastUsage = key;
    this.send({ t: 'usage', readings });
  }

  stop() {
    this.stopped = true;
    if (this.beat) clearInterval(this.beat);
    if (this.usageTimer) clearInterval(this.usageTimer);
    for (const s of this.sessions.values()) s.host.close();
    this.sessions.clear();
    for (const l of this.logins.values()) l.stop();
    for (const c of this.planAsks.values()) c.abort();
    this.ws?.close();
  }

  private connect() {
    if (this.stopped) return;
    this.status('connecting');
    const WS = this.opts.WebSocket ?? WebSocket;
    const url = `${this.cfg.origin.replace(/^http/, 'ws')}/api/bridge/ws`;
    const ws = new WS(url);
    this.ws = ws;
    const nonce = randomBytes(16).toString('hex');
    this.st = { bridgeId: this.cfg.bridgeId, nonce, lastSeq: 0 };
    ws.onopen = () => {
      this.send({ t: 'hello', v: 1, token: this.cfg.token, nonce, name: this.cfg.name || hostname(), os: osName(), version: VERSION, agents: this.agents, folders: this.cfg.folders.map((f) => ({ id: f.id, label: f.label })), plans: this.plans });
      this.beat = setInterval(() => this.send({ t: 'beat', at: Date.now() }), HEARTBEAT_MS);
    };
    ws.onmessage = (ev) => void this.onMessage(String(ev.data));
    ws.onclose = (ev) => {
      if (this.beat) { clearInterval(this.beat); this.beat = null; }
      if (ev.code === 4401 || ev.code === 4403) { this.stopped = true; this.status('refused', ev.reason || 'This Bridge was removed from Hive. Pair it again.'); return; }
      this.status('offline', ev.reason || undefined);
      if (!this.stopped) { const wait = this.retry; this.retry = Math.min(this.retry * 2, 30_000); setTimeout(() => this.connect(), wait).unref?.(); }
    };
    ws.onerror = () => undefined; // onclose follows
  }

  private send(m: unknown) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  event(e: SessionEvent) { this.send({ t: 'event', event: e }); }

  private async onMessage(raw: string) {
    let msg: { t?: string; reason?: string; origin?: string; originSig?: string };
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'welcome') {
      this.retry = 1000;
      // Hive moved to a new address: save it, but only when the server signed it for this connection.
      if (msg.origin && msg.originSig && msg.origin !== this.cfg.origin && verifyOrigin(this.serverKey, this.st.bridgeId, this.st.nonce, msg.origin, msg.originSig)) {
        this.cfg = { ...this.cfg, origin: msg.origin };
        this.opts.onMoved?.(msg.origin);
      }
      this.status('online'); this.sendUsage(true); return;
    }
    if (msg.t === 'bye') return;
    if (msg.t !== 'cmd') return;
    const v = verifyCommand(this.serverKey, msg, this.st);
    if (!v.ok) { this.send({ t: 'rejected', reason: v.reason }); return; } // never act on an unsigned or stale command
    try {
      const data = await this.run(v.cmd);
      this.send({ t: 'result', id: v.cmd.id, ok: true, data });
    } catch (e) {
      this.send({ t: 'result', id: v.cmd.id, ok: false, error: (e as Error).message.slice(0, 1000) });
    }
  }

  private folder(id: unknown) {
    const f = this.cfg.folders.find((x) => x.id === id);
    if (!f) throw new Error('That folder isn’t shared on this Bridge.');
    return f;
  }
  private account(id: unknown) {
    const a = this.cfg.accounts.find((x) => x.id === id);
    if (!a) throw new Error('That account isn’t on this Bridge.');
    return a;
  }
  /** Asks each plan program whether this account is signed in. Reads no login files. */
  async checkPlans() {
    this.plans = await Promise.all(this.cfg.accounts.map((a) => planState(this.cfg, a)));
    return this.plans;
  }
  /** New limits from a program: kept with the account and passed to Hive straight away. */
  private limitsChanged(id: string, fresh: PlanLimit[]) {
    const { limits, at } = saveLimits(id, fresh);
    this.plans = this.plans.map((p) => (p.id === id ? { ...p, limits, limitsAt: at } : p));
    this.send({ t: 'plans', plans: this.plans });
  }
  private async plansChanged() { await this.checkPlans(); this.send({ t: 'plans', plans: this.plans }); }
  private saveCfg() { if (!this.opts.noSave) save(this.cfg); }

  private session(id: unknown) {
    const s = this.sessions.get(String(id));
    if (!s) throw new Error('That session has ended.');
    return s;
  }

  /** Each command, after its signature checked out. Arguments are still validated: a signed command is not a blank cheque. */
  private async run(c: CommandPayload): Promise<unknown> {
    const a = c.args as Record<string, unknown>;
    switch (c.cmd) {
      case 'ping': return { at: Date.now() };
      // ── Plan accounts: official programs, signed in by you, one folder each ──
      case 'plan.list': { await this.plansChanged(); return { plans: this.plans }; }
      case 'plan.add': {
        if (!isPlanCli(a.cli)) throw new Error('Hive can add Claude Code, Codex or Antigravity accounts.');
        if (this.cfg.accounts.length >= 20) throw new Error('This Bridge already has 20 accounts.');
        const acc = newAccount(a.cli, String(a.label ?? ''));
        this.cfg = { ...this.cfg, accounts: [...this.cfg.accounts, acc] };
        this.saveCfg();
        await this.plansChanged();
        return { plan: this.plans.find((p) => p.id === acc.id) };
      }
      case 'plan.remove': {
        const acc = this.account(a.accountId);
        for (const [id, l] of this.logins) if (id.startsWith(`${acc.id}:`)) { l.stop(); this.logins.delete(id); }
        dropAccount(acc.id);
        this.cfg = { ...this.cfg, accounts: this.cfg.accounts.filter((x) => x.id !== acc.id) };
        this.saveCfg();
        await this.plansChanged();
        return {};
      }
      case 'plan.login': {
        const acc = this.account(a.accountId);
        for (const [id, l] of this.logins) if (id.startsWith(`${acc.id}:`)) { l.stop(); this.logins.delete(id); }
        const loginId = `${acc.id}:${randomBytes(6).toString('hex')}`;
        const login = new PlanLogin(this.cfg, acc, (e) => {
          this.event({ kind: 'login', sessionId: loginId, accountId: acc.id, ...e });
          if (e.state === 'done' || e.state === 'failed') { this.logins.delete(loginId); void this.plansChanged(); }
        });
        this.logins.set(loginId, login);
        login.start();
        return { loginId };
      }
      case 'plan.paste': {
        const l = this.logins.get(String(a.loginId));
        if (!l) throw new Error('That sign-in has ended. Start it again.');
        l.paste(String(a.code ?? ''));
        return {};
      }
      case 'plan.ask': {
        const acc = this.account(a.accountId);
        const askId = String(a.askId ?? '');
        if (!/^[\w-]{6,40}$/.test(askId)) throw new Error('Bad request.');
        if (this.planAsks.size >= 4) throw new Error('This Bridge is already answering 4 chats. Try again in a moment.');
        const ctl = new AbortController();
        this.planAsks.set(askId, ctl);
        // Answers can take a while: accept now, stream through events, end with stop or error.
        planAsk(this.cfg, acc, String(a.prompt ?? ''), (d) => this.event({ kind: 'text', sessionId: askId, text: d.slice(0, 20_000), thought: false }), ctl.signal, (l) => this.limitsChanged(acc.id, l),
          (d) => this.event({ kind: 'text', sessionId: askId, text: d.slice(0, 20_000), thought: true }))
          .then((r) => this.event(r.ok ? { kind: 'stop', sessionId: askId, stopReason: 'end_turn' } : { kind: 'error', sessionId: askId, message: (r.error ?? 'No answer came back.').slice(0, 1000) }))
          .finally(() => this.planAsks.delete(askId));
        return { accepted: true };
      }
      case 'mcp.probe': {
        const list = (Array.isArray(a.servers) ? a.servers as McpIn[] : []).slice(0, 10);
        const results = [];
        for (const s of list) results.push(await probe(s));
        return { results };
      }
      case 'plan.cancel': { this.planAsks.get(String(a.askId))?.abort(); return {}; }
      case 'agents.check': { const agents = await this.checkAgents(); this.send({ t: 'agents', agents }); return { agents }; }
      case 'session.start': {
        const agentId = String(a.agentId ?? '');
        if (!this.cfg.enabled.includes(agentId) && !this.cfg.agents[agentId]) throw new Error('That agent isn’t enabled on this Bridge.');
        const folder = this.folder(a.folderId);
        const launch = launchFor(this.cfg, await this.reg(), agentId);
        if (!launch) throw new Error('That agent isn’t installed on this Bridge.');
        let root = folder.path;
        if (a.worktree && await isGitRepo(folder.path)) root = (await addWorktree(folder.path, String(a.worktree), typeof a.base === 'string' ? a.base : 'HEAD')).dir;
        const host = await AgentHost.start(launch, { event: (e) => this.event(e), permission: (ask) => this.ask(ask) }, root);
        let sessionId: string;
        // Your installed tools: checked against what you approved, then handed to the agent.
        const tools = await forSession(Array.isArray(a.mcp) ? a.mcp as McpIn[] : [], host.mcpCaps).catch(() => ({ servers: [], seen: [] }));
        try { sessionId = await host.newSession(root, folder.commands, a.mode === 'read-only', tools.servers); } catch (e) { host.close(); throw e; }
        this.sessions.set(sessionId, { host, agentId, folder, root, worktree: root !== folder.path, busy: false });
        this.status('online');
        return { sessionId, worktree: root !== folder.path, mcp: tools.seen };
      }
      case 'session.prompt': {
        const s = this.session(a.sessionId);
        if (s.busy) throw new Error('That session is still working.');
        const text = String(a.text ?? '').slice(0, 100_000);
        s.busy = true;
        // Turns can take a long time: accept now, report through events (stop / error).
        s.host.prompt(String(a.sessionId), text)
          .catch((e) => this.event({ kind: 'error', sessionId: String(a.sessionId), message: (e as Error).message.slice(0, 1000) }))
          .finally(() => { s.busy = false; });
        return { accepted: true };
      }
      case 'session.cancel': { const s = this.session(a.sessionId); s.host.cancel(String(a.sessionId)); for (const [id, r] of this.asks) if (id.startsWith(`${a.sessionId}:`)) r(null); return {}; }
      case 'session.close': {
        const s = this.sessions.get(String(a.sessionId));
        s?.host.close();
        this.sessions.delete(String(a.sessionId));
        // A Try leaves nothing behind; a worker's worktree stays until its work is merged (phase 5).
        if (s?.worktree && a.discard === true) await removeWorktree(s.folder.path, s.root, true);
        this.status('online');
        return {};
      }
      case 'permission.answer': {
        const r = this.asks.get(`${a.sessionId}:${a.requestId}`);
        if (!r) throw new Error('That question was already answered or expired.');
        r(typeof a.optionId === 'string' ? a.optionId : null);
        return {};
      }
      case 'exam.run': {
        const agentId = String(a.agentId ?? '');
        if (!this.cfg.enabled.includes(agentId) && !this.cfg.agents[agentId]) throw new Error('That agent isn’t enabled on this Bridge.');
        if (this.examining) throw new Error(`The exam is already running for ${this.examining}.`);
        const launch = launchFor(this.cfg, await this.reg(), agentId);
        if (!launch) throw new Error('That agent isn’t installed on this Bridge.');
        this.examining = agentId;
        // Takes minutes with a real agent: accept now, report after each task.
        runExam(agentId, launch, (report) => this.send({ t: 'exam', report }))
          .then((report) => this.send({ t: 'exam', report }))
          .catch((e) => this.send({ t: 'exam', report: { agentId, version: launch.version, tasks: [], score: 0, passed: false, done: true, error: (e as Error).message.slice(0, 500) } }))
          .finally(() => { this.examining = null; });
        return { accepted: true };
      }
      // ── Git for runs: always inside a worktree of a shared folder's own repository ──
      case 'worktree.add': {
        const folder = this.folder(a.folderId);
        if (!(await isGitRepo(folder.path))) throw new Error(`“${folder.label}” isn’t a git repository.`);
        let base = typeof a.base === 'string' ? a.base : 'HEAD';
        if (typeof a.remote === 'string' && typeof a.ref === 'string') base = await fetchRef(folder.path, a.remote, a.ref, typeof a.token === 'string' ? a.token : null);
        const w = await addWorktree(folder.path, name(a.name), base);
        return { branch: w.branch, base: (await gitState(w.dir, 'HEAD')).head };
      }
      case 'worktree.remove': {
        const folder = this.folder(a.folderId);
        const dir = await ownWorktree(folder.path, name(a.name)).catch(() => null);
        if (dir) await removeWorktree(folder.path, dir, a.dropBranch === true);
        return {};
      }
      case 'git.state': { const f = this.folder(a.folderId); return gitState(await ownWorktree(f.path, name(a.name)), ref(a.base)); }
      case 'git.diff': { const f = this.folder(a.folderId); return gitDiff(await ownWorktree(f.path, name(a.name)), ref(a.base), a.history === true); }
      case 'git.squash': { const f = this.folder(a.folderId); return { head: await gitSquash(await ownWorktree(f.path, name(a.name)), ref(a.base), String(a.message ?? 'Hive: squashed').slice(0, 2000)) }; }
      case 'git.commit': { const f = this.folder(a.folderId); return { head: await commitAll(await ownWorktree(f.path, name(a.name)), String(a.message ?? 'Hive: work in progress').slice(0, 500)) }; }
      case 'git.merge': {
        const f = this.folder(a.folderId);
        const branch = String(a.branch ?? '');
        if (!branch.startsWith('hive/')) throw new Error('Hive only merges its own hive/ branches.');
        return gitMerge(await ownWorktree(f.path, name(a.name)), branch, String(a.message ?? `Merge ${branch}`).slice(0, 500));
      }
      case 'git.push': {
        const f = this.folder(a.folderId);
        const branch = String(a.branch ?? '');
        if (!/^hive\/[\w.-]+$/.test(branch)) throw new Error('Hive only pushes its own hive/ branches.');
        return { head: await gitPush(await ownWorktree(f.path, name(a.name)), String(a.remote ?? ''), branch, typeof a.token === 'string' ? a.token : null, a.force === true) };
      }
      case 'git.revert': { const f = this.folder(a.folderId); return { head: await gitRevert(await ownWorktree(f.path, name(a.name)), ref(a.sha)) }; }
      // ── Tools for agents that run on Hive's server: same folder, same allowed programs, same read-only rule ──
      case 'wt.list': case 'wt.read': case 'wt.write': case 'wt.run': {
        const f = this.folder(a.folderId);
        const root = await ownWorktree(f.path, name(a.name));
        const ro = a.mode !== 'write';
        try {
          if (c.cmd === 'wt.list') return await wtList(root, a.path);
          if (c.cmd === 'wt.read') return wtRead(root, a.path);
          if (c.cmd === 'wt.write') return wtWrite(root, a.path, a.content, ro);
          return await wtRun(root, a.command, a.args, f.commands, ro);
        } catch (e) {
          if (e instanceof Blocked) return { blocked: e.what.slice(0, 300) };
          throw e;
        }
      }
      default: throw new Error(`This Bridge doesn’t do “${c.cmd}” yet.`);
    }
  }

  /** Waits for your answer from Hive. No answer within 10 minutes counts as cancelled. */
  private ask(ask: { sessionId: string; requestId: string; title: string; options: { optionId: string; name: string; kind: string }[] }) {
    const key = `${ask.sessionId}:${ask.requestId}`;
    return new Promise<string | null>((resolve) => {
      const done = (v: string | null) => { clearTimeout(timer); this.asks.delete(key); resolve(v); };
      const timer = setTimeout(() => done(null), PERMISSION_WAIT_MS);
      this.asks.set(key, done);
      this.event({ kind: 'permission', ...ask });
    });
  }

  /** Starts each enabled agent briefly to ask its version and whether it's signed in. */
  async checkAgents(): Promise<AgentInfo[]> {
    const reg = await this.reg().catch(() => [] as RegistryAgent[]);
    const ids = [...new Set([...this.cfg.enabled, ...Object.keys(this.cfg.agents)])];
    const out: AgentInfo[] = [];
    for (const id of ids) {
      const r = reg.find((x) => x.id === id);
      const name = r?.name ?? id;
      const launch = launchFor(this.cfg, reg, id);
      if (!launch) { out.push({ id, name, version: r?.version ?? null, installed: false, signedIn: 'unknown', detail: 'Not installed on this machine.', capabilities: {} }); continue; }
      let host: AgentHost | null = null;
      try {
        host = await AgentHost.start(launch, { event: () => undefined, permission: async () => null });
        const s = await host.signedIn();
        out.push({ id, name, version: host.init.agentInfo?.version ?? launch.version, installed: true, signedIn: s.signedIn, detail: s.detail, capabilities: (host.init.agentCapabilities ?? {}) as Record<string, unknown> });
      } catch (e) {
        out.push({ id, name, version: launch.version, installed: false, signedIn: 'unknown', detail: (e as Error).message.slice(0, 300), capabilities: {} });
      } finally { host?.close(); }
    }
    this.agents = out;
    return out;
  }
}
