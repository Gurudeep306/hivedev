// A fake Bridge for tests: pairs, connects over the app's WebSocket, verifies every signed command like the real one.
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { publicKeyFromRaw, verifyCommand, type AgentInfo, type CommandPayload, type FolderInfo, type PlanInfo, type VerifyState } from '../src/bridge/protocol.js';

export type Paired = { bridgeId: string; token: string; serverKey: string };

export async function pair(app: FastifyInstance, code: string, name = 'Test laptop'): Promise<Paired> {
  const r = await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name, os: 'linux', version: '0.1.0', protocol: 1 } });
  if (r.statusCode !== 200) throw new Error(`pair failed: ${r.body}`);
  return r.json();
}

export class FakeBridge {
  ws!: WebSocket;
  st!: VerifyState;
  received: CommandPayload[] = [];
  rejected: string[] = [];
  notices: any[] = [];
  closed: { code: number; reason: string } | null = null;
  /** Answers per command; default answers ok with {}. */
  handlers: Partial<Record<CommandPayload['cmd'], (c: CommandPayload) => unknown>> = {};
  constructor(public app: FastifyInstance, public p: Paired) {}

  async connect(opts: { token?: string; agents?: AgentInfo[]; folders?: FolderInfo[]; plans?: PlanInfo[] } = {}) {
    this.ws = await (this.app as any).injectWS('/api/bridge/ws');
    const nonce = randomBytes(16).toString('hex');
    this.st = { bridgeId: this.p.bridgeId, nonce, lastSeq: 0 };
    const key = publicKeyFromRaw(Buffer.from(this.p.serverKey, 'base64url'));
    this.ws.on('close', (code, reason) => { this.closed = { code, reason: reason.toString() }; });
    this.ws.on('message', async (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t !== 'cmd') { this.notices.push(msg); return; }
      const v = verifyCommand(key, msg, this.st);
      if (!v.ok) { this.rejected.push(v.reason); this.send({ t: 'rejected', reason: v.reason }); return; }
      this.received.push(v.cmd);
      try {
        const data = await (this.handlers[v.cmd.cmd]?.(v.cmd) ?? {});
        this.send({ t: 'result', id: v.cmd.id, ok: true, data });
      } catch (e) { this.send({ t: 'result', id: v.cmd.id, ok: false, error: (e as Error).message }); }
    });
    this.send({
      t: 'hello', v: 1, token: opts.token ?? this.p.token, nonce, name: 'Test laptop', os: 'linux', version: '0.1.0',
      agents: opts.agents ?? [{ id: 'claude-acp', name: 'Claude Agent', version: '0.117.1', installed: true, signedIn: 'yes', detail: null, capabilities: {} }],
      folders: opts.folders ?? [{ id: 'f_hive', label: 'hivedev' }],
      ...(opts.plans ? { plans: opts.plans } : {}),
    });
    await this.until(() => this.notices.some((n) => n.t === 'welcome') || !!this.closed);
    return this;
  }
  send(m: unknown) { this.ws.send(JSON.stringify(m)); }
  /** Waits until `fn()` is true (polls the event loop, max 2 s). */
  async until(fn: () => boolean, ms = 2000) {
    const end = Date.now() + ms;
    while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); }
  }
  close() { this.ws.terminate(); }
}
