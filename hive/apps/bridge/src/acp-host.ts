import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { platform, tmpdir } from 'node:os';
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';
import type { SessionEvent } from '../../server/src/bridge/protocol.js';
import { VERSION } from './config.js';
import { Blocked, cleanEnv, mustBeAllowed, mustBeInside } from './policy.js';
import type { Launch } from './registry.js';

export type PermissionAsk = { sessionId: string; requestId: string; title: string; options: { optionId: string; name: string; kind: string }[] };
export type Hooks = {
  /** Things to report to Hive. */
  event(e: SessionEvent): void;
  /** Ask Hive (you) for permission. Resolves with an option id, or null for cancelled. Errors count as cancelled. */
  permission(ask: PermissionAsk): Promise<string | null>;
};
type Policy = { root: string; commands: string[]; readOnly: boolean };
/** In a read-only session (planning, review), only these git subcommands run, and nothing is written. */
const READ_ONLY_GIT = ['log', 'diff', 'show', 'status', 'grep', 'ls-files', 'blame', 'rev-parse'];
const readOnlyGit = (args: string[]) => READ_ONLY_GIT.includes(args[0] ?? '') && !args.some((a) => /^(--output|-O|--open-files-in-pager|--ext-diff)/.test(a));
type Term = { child: ChildProcess; out: string; truncated: boolean; limit: number; exit: Promise<{ exitCode: number | null; signal: string | null }>; done: { exitCode: number | null; signal: string | null } | null };

const MAX_OUT = 256 * 1024;
const ERR_TAIL = 2000;

/**
 * One running agent, spoken to over ACP on its stdin/stdout.
 * Files and terminals it asks for are confined to the session's work folder and the folder's allowed programs.
 * Note: agents that edit files with their own tools (not through ACP) are confined by their working folder and
 * their own permission prompts, which come to Hive as permission requests.
 */
export class AgentHost {
  private child!: ChildProcess;
  private conn!: acp.ClientConnection;
  init!: acp.InitializeResponse;
  private sessions = new Map<string, Policy>();
  private terms = new Map<string, Term>();
  private stderr = '';
  private nextTerm = 0;
  exited: Promise<number | null>;
  private exitResolve!: (c: number | null) => void;

  private constructor(public launch: Launch, private hooks: Hooks) {
    this.exited = new Promise((r) => { this.exitResolve = r; });
  }

  static async start(launch: Launch, hooks: Hooks, cwd = tmpdir()): Promise<AgentHost> {
    const h = new AgentHost(launch, hooks);
    // Windows can only start npx.cmd through a shell; everything else runs without one.
    h.child = spawn(launch.cmd, launch.args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: cleanEnv(), shell: platform() === 'win32' && /\.cmd$/i.test(launch.cmd), windowsHide: true });
    h.child.stderr!.on('data', (d: Buffer) => { h.stderr = (h.stderr + d.toString()).slice(-ERR_TAIL); });
    h.child.on('exit', (code) => h.exitResolve(code));
    const failed = new Promise<never>((_, rej) => {
      h.child.on('error', (e) => rej(new Error(`Couldn’t start ${launch.cmd}: ${e.message}`)));
      h.exited.then((c) => rej(new Error(`The agent stopped (exit ${c}). ${h.stderr.trim().split('\n').slice(-3).join(' ')}`.trim())));
    });
    failed.catch(() => undefined);
    h.conn = h.app().connect(acp.ndJsonStream(Writable.toWeb(h.child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(h.child.stdout!) as ReadableStream<Uint8Array>));
    h.init = await Promise.race([
      h.conn.agent.request('initialize', { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true }, clientInfo: { name: 'hive-bridge', version: VERSION } }),
      failed,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('The agent didn’t start within 2 minutes.')), 120_000).unref()),
    ]);
    return h;
  }

  /** Is the agent signed in? Asked of the agent itself; login files are never read. */
  async signedIn(): Promise<{ signedIn: 'yes' | 'no' | 'unknown'; detail: string | null }> {
    if (this.init.agentCapabilities?.auth?.status) {
      try {
        const s = await this.conn.agent.request('auth/status', {});
        if (s.state === 'authenticated' || s.state === 'not_required') return { signedIn: 'yes', detail: s.accounts?.find((a) => a.active !== false)?.label ?? null };
        if (s.state === 'unauthenticated') return { signedIn: 'no', detail: this.howToSignIn() };
      } catch { /* fall through */ }
    }
    try {
      await this.conn.agent.request('session/new', { cwd: tmpdir(), mcpServers: [] });
      return { signedIn: 'yes', detail: null };
    } catch (e) {
      if ((e as { code?: number }).code === -32000) return { signedIn: 'no', detail: this.howToSignIn() };
      return { signedIn: 'unknown', detail: (e as Error).message.slice(0, 300) };
    }
  }
  private howToSignIn() {
    const m = this.init.authMethods?.[0];
    return m ? `Sign in on this machine: ${m.name}${m.description ? ` (${m.description})` : ''}` : 'Sign in to this agent on this machine.';
  }

  async newSession(root: string, commands: string[], readOnly = false): Promise<string> {
    const r = await this.conn.agent.request('session/new', { cwd: root, mcpServers: [] });
    this.sessions.set(r.sessionId, { root, commands, readOnly });
    return r.sessionId;
  }

  async prompt(sessionId: string, text: string): Promise<string> {
    if (!this.sessions.has(sessionId)) throw new Error('Unknown session.');
    const r = await this.conn.agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
    this.hooks.event({ kind: 'stop', sessionId, stopReason: r.stopReason });
    return r.stopReason;
  }

  cancel(sessionId: string) { void this.conn.agent.notify('session/cancel', { sessionId }); }

  close() {
    for (const t of this.terms.values()) t.child.kill();
    this.terms.clear();
    try { this.conn.close(); } catch { /* closed */ }
    this.child.kill();
  }

  private policy(sessionId: string) {
    const p = this.sessions.get(sessionId);
    if (!p) throw acp.RequestError.invalidParams(undefined, 'Unknown session.');
    return p;
  }
  private blocked<T>(sessionId: string, fn: () => T): T {
    try { return fn(); } catch (e) {
      if (e instanceof Blocked) { this.hooks.event({ kind: 'blocked', sessionId, what: e.what.slice(0, 300) }); throw acp.RequestError.invalidRequest(undefined, e.message); }
      throw e;
    }
  }

  private app() {
    return acp.client({ name: 'hive-bridge' })
      .onRequest('fs/read_text_file', ({ params }) => this.blocked(params.sessionId, () => {
        mustBeInside(this.policy(params.sessionId).root, params.path, 'reading');
        let content = readFileSync(params.path, 'utf8');
        if (params.line || params.limit) { const lines = content.split('\n'); const from = Math.max(0, (params.line ?? 1) - 1); content = lines.slice(from, params.limit ? from + params.limit : undefined).join('\n'); }
        return { content };
      }))
      .onRequest('fs/write_text_file', ({ params }) => this.blocked(params.sessionId, () => {
        const p = this.policy(params.sessionId);
        if (p.readOnly) throw new Blocked(`writing ${params.path} (this session is read-only)`);
        mustBeInside(p.root, params.path, 'writing');
        mkdirSync(dirname(params.path), { recursive: true });
        writeFileSync(params.path, params.content);
        return {};
      }))
      .onRequest('terminal/create', ({ params }) => this.blocked(params.sessionId, () => {
        const p = this.policy(params.sessionId);
        mustBeAllowed(params.command, p.commands);
        if (p.readOnly && !(params.command === 'git' && readOnlyGit(params.args ?? []))) throw new Blocked(`running ${params.command} ${(params.args ?? []).join(' ')} (this session is read-only)`.slice(0, 200));
        const cwd = params.cwd ?? p.root;
        mustBeInside(p.root, cwd, 'running a program');
        const child = spawn(params.command, params.args ?? [], { cwd, env: cleanEnv(params.env ?? []), shell: false, windowsHide: true });
        const t: Term = { child, out: '', truncated: false, limit: Math.min(params.outputByteLimit ?? MAX_OUT, MAX_OUT), done: null, exit: null! };
        const add = (d: Buffer) => { t.out += d.toString(); if (t.out.length > t.limit) { t.out = t.out.slice(-t.limit); t.truncated = true; } };
        child.stdout.on('data', add); child.stderr.on('data', add);
        t.exit = new Promise((res) => {
          child.on('error', (e) => { t.out += `\n${e.message}`; t.done = { exitCode: 127, signal: null }; res(t.done); });
          child.on('close', (code, signal) => { t.done = { exitCode: code, signal: signal ?? null }; res(t.done); });
        });
        const terminalId = `t${++this.nextTerm}`;
        this.terms.set(terminalId, t);
        return { terminalId };
      }))
      .onRequest('terminal/output', ({ params }) => { const t = this.term(params.terminalId); return { output: t.out, truncated: t.truncated, exitStatus: t.done }; })
      .onRequest('terminal/wait_for_exit', async ({ params }) => await this.term(params.terminalId).exit)
      .onRequest('terminal/kill', ({ params }) => { this.term(params.terminalId).child.kill(); return {}; })
      .onRequest('terminal/release', ({ params }) => { const t = this.terms.get(params.terminalId); t?.child.kill(); this.terms.delete(params.terminalId); return {}; })
      .onRequest('session/request_permission', async ({ params, requestId }) => {
        // A cancel answers `cancelled`; an error is never an approval.
        let optionId: string | null = null;
        try {
          optionId = await this.hooks.permission({ sessionId: params.sessionId, requestId: String(requestId), title: params.toolCall.title ?? 'The agent wants to do something', options: params.options.map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind })) });
        } catch { optionId = null; }
        if (optionId && params.options.some((o) => o.optionId === optionId)) return { outcome: { outcome: 'selected' as const, optionId } };
        return { outcome: { outcome: 'cancelled' as const } };
      })
      .onNotification('session/update', ({ params }) => this.update(params));
  }

  private term(id: string) {
    const t = this.terms.get(id);
    if (!t) throw acp.RequestError.invalidParams(undefined, 'Unknown terminal.');
    return t;
  }

  private update(n: acp.SessionNotification) {
    const sessionId = n.sessionId, u = n.update;
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': case 'agent_thought_chunk':
        if (u.content.type === 'text') this.hooks.event({ kind: 'text', sessionId, text: u.content.text.slice(0, 20_000), thought: u.sessionUpdate === 'agent_thought_chunk' });
        return;
      case 'tool_call': case 'tool_call_update':
        this.hooks.event({ kind: 'tool', sessionId, toolCallId: u.toolCallId, title: String(('title' in u && u.title) || '').slice(0, 300), status: ('status' in u && u.status) ? String(u.status) : null, toolKind: ('kind' in u && u.kind) ? String(u.kind) : null });
        return;
      case 'plan':
        this.hooks.event({ kind: 'plan', sessionId, entries: u.entries.slice(0, 100).map((e) => ({ content: e.content.slice(0, 500), status: e.status })) });
        return;
      case 'usage_update':
        this.hooks.event({ kind: 'usage', sessionId, used: u.used, size: u.size, costUsd: u.cost && u.cost.currency === 'USD' ? u.cost.amount : null });
        return;
      default: return;
    }
  }
}
