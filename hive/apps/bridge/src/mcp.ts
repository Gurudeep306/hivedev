// Tools (MCP servers) for your agents. Hive sends what you installed; this Bridge starts stdio servers here, on your
// computer, and reads each server's tool list so changes are caught before an agent sees them.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { platform } from 'node:os';
import { cleanEnv } from './policy.js';

export type McpIn = {
  installId?: string; server: string; approved?: string | null;
  stdio?: { command: string; args: string[]; env: { name: string; value: string }[] };
  remote?: { type: 'http' | 'sse'; url: string; headers: { name: string; value: string }[] };
};
export type Tool = { name: string; description?: string; inputSchema?: unknown };
export type ProbeResult = { server: string; ok: boolean; hash?: string; tools?: Tool[]; error?: string };

const ALLOWED = new Set(['npx', 'uvx', 'docker']);
const PROBE_MS = 150_000;

/** Same as the server's toolsHash: name, description and input schema, keys sorted, tools sorted by name. */
export function toolsHash(tools: Tool[]) {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v;
  const list = [...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => norm({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema ?? {} }));
  return createHash('sha256').update(JSON.stringify(list)).digest('hex');
}

const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'hive-bridge', version: '1' } };

/** Starts a stdio server, asks for its tools, stops it. Only npx, uvx and docker are started. */
export function probeStdio(s: NonNullable<McpIn['stdio']>, ms = PROBE_MS, commandFor = (c: string) => c): Promise<Tool[]> {
  if (!ALLOWED.has(s.command)) return Promise.reject(new Error(`Hive only starts npx, uvx or docker, not ${s.command}.`));
  return new Promise((resolve, reject) => {
    const cmd = commandFor(s.command);
    const win = platform() === 'win32';
    const child = spawn(win && cmd === 'npx' ? 'npx.cmd' : cmd, s.args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...cleanEnv(), ...Object.fromEntries(s.env.map((e) => [e.name, e.value])) }, shell: win && cmd === 'npx', windowsHide: true });
    let buf = '', err = '';
    const done = (f: () => void) => { clearTimeout(timer); child.kill(); f(); };
    const timer = setTimeout(() => done(() => reject(new Error('It didn’t answer within 2½ minutes.'))), ms);
    const send = (m: object) => child.stdin!.write(`${JSON.stringify(m)}\n`);
    child.on('error', (e) => done(() => reject(new Error(`Couldn’t start ${s.command}: ${e.message}`))));
    child.on('exit', (c) => done(() => reject(new Error(`It stopped (exit ${c}). ${err.trim().split('\n').slice(-2).join(' ')}`.trim()))));
    child.stderr!.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-1000); });
    child.stdout!.on('data', (d: Buffer) => {
      buf += d.toString();
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let m: any; try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 1) {
          if (m.error) return done(() => reject(new Error(String(m.error.message ?? 'It refused to start.'))));
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        } else if (m.id === 2) {
          return done(() => (m.error ? reject(new Error(String(m.error.message ?? 'It wouldn’t list its tools.'))) : resolve(Array.isArray(m.result?.tools) ? m.result.tools : [])));
        }
      }
    });
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT });
  });
}

/** Asks an online (streamable HTTP) server for its tools. */
export async function probeRemote(r: NonNullable<McpIn['remote']>, f: typeof fetch = fetch): Promise<Tool[]> {
  if (!/^https:\/\//.test(r.url)) throw new Error('Only https addresses.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...Object.fromEntries(r.headers.map((h) => [h.name, h.value])) };
  const call = async (body: object) => {
    const res = await f(r.url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (res.status === 401 || res.status === 403) throw new Error('It needs you to sign in or add a key.');
    if (!res.ok && res.status !== 202) throw new Error(`It answered ${res.status}.`);
    const sid = res.headers.get('mcp-session-id'); if (sid) headers['Mcp-Session-Id'] = sid;
    const text = await res.text();
    const json = res.headers.get('content-type')?.includes('event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean).pop() : text;
    return json ? JSON.parse(json) : null;
  };
  const init = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT });
  if (init?.error) throw new Error(String(init.error.message));
  await call({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => null);
  const list = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  if (list?.error) throw new Error(String(list.error.message));
  return Array.isArray(list?.result?.tools) ? list.result.tools : [];
}

export async function probe(s: McpIn, opts: { fetch?: typeof fetch; commandFor?: (c: string) => string; ms?: number } = {}): Promise<ProbeResult> {
  try {
    const tools = s.stdio ? await probeStdio(s.stdio, opts.ms, opts.commandFor) : s.remote ? await probeRemote(s.remote, opts.fetch) : [];
    const clean = tools.filter((t) => t && typeof t.name === 'string').slice(0, 200);
    return { server: s.server, ok: true, hash: toolsHash(clean), tools: clean.map((t) => ({ name: t.name, description: String(t.description ?? '').slice(0, 500), inputSchema: t.inputSchema })) };
  } catch (e) {
    return { server: s.server, ok: false, error: (e as Error).message.slice(0, 300) };
  }
}

const cache = new Map<string, { at: number; r: ProbeResult }>();
const DAY = 864e5;
const key = (s: McpIn) => JSON.stringify([s.stdio?.command, s.stdio?.args, s.remote?.url]);

/**
 * Before a session: checks each server's tools against the approved hash (re-read at most once a day).
 * Returns what the agent gets (ACP mcpServers) and what was seen, so Hive can ask again when tools changed.
 */
export async function forSession(list: McpIn[], caps: { http?: boolean; sse?: boolean } | undefined, opts: Parameters<typeof probe>[1] = {}, now = Date.now()) {
  const servers: unknown[] = [];
  const seen: { installId: string; server: string; hash: string; ok: boolean }[] = [];
  for (const s of list.slice(0, 20)) {
    if (s.remote && !(s.remote.type === 'http' ? caps?.http : caps?.sse)) continue; // this agent can't reach online servers of this kind
    const c = cache.get(key(s));
    const r = c && now - c.at < DAY ? c.r : await probe(s, opts);
    if (r.ok) cache.set(key(s), { at: now, r });
    if (s.installId) seen.push({ installId: s.installId, server: s.server, hash: r.hash ?? '', ok: r.ok });
    if (!r.ok || (s.approved && r.hash !== s.approved)) continue; // failed, or tools changed since you approved them
    if (s.stdio) {
      const win = platform() === 'win32';
      servers.push({ name: s.server, command: win && s.stdio.command === 'npx' ? 'npx.cmd' : s.stdio.command, args: s.stdio.args, env: s.stdio.env });
    } else if (s.remote) servers.push({ type: s.remote.type, name: s.server, url: s.remote.url, headers: s.remote.headers });
  }
  return { servers, seen };
}
export const clearProbeCache = () => cache.clear();
