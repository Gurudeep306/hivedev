import { EventEmitter } from 'node:events';
import { and, eq, isNull } from 'drizzle-orm';
import type { WebSocket } from 'ws';
import type { Hive } from '../app.js';
import { bridgeAgents, bridgeFolders, bridgePlans, bridges, users } from '../db/schema.js';
import { deriveKey } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { sha256, token } from '../lib/ids.js';
import {
  BridgeMessage, COMMAND_TTL_MS, Hello, HEARTBEAT_MS, OFFLINE_AFTER_MS, privateKeyFromSeed, publicKeyRaw, signCommand, signOrigin,
  type AgentInfo, type CommandName, type FolderInfo, type PlanInfo, type SessionEvent, type ServerNotice, type UsageReading, type ExamReport,
} from './protocol.js';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
type Conn = { socket: WebSocket; bridgeId: string; userId: string; nonce: string; seq: number; lastBeat: number; savedAt: number; pending: Map<string, Pending> };

export const bridgeOffline = () => new HttpError(409, 'bridge_offline', 'That Bridge is offline. Start it on your machine: hive-bridge start');

/**
 * Live Bridge connections. Bridges dial out to `/api/bridge/ws`; nothing ever connects to a person's machine.
 * Every command is signed with the instance's Bridge key and bound to one Bridge, one connection and a sequence number.
 */
export class BridgeHub extends EventEmitter<{ event: [{ bridgeId: string; userId: string; event: SessionEvent }]; usage: [{ bridgeId: string; userId: string; readings: UsageReading[] }]; agents: [{ bridgeId: string; userId: string }]; exam: [{ bridgeId: string; userId: string; report: ExamReport }]; online: [{ bridgeId: string; userId: string }]; offline: [{ bridgeId: string; userId: string }] }> {
  private conns = new Map<string, Conn>();
  private sweep: NodeJS.Timeout;
  readonly publicKey: string;
  private key;

  constructor(private hive: Hive) {
    super();
    this.key = privateKeyFromSeed(deriveKey(hive.instanceKey, 'bridge-sign'));
    this.publicKey = publicKeyRaw(this.key).toString('base64url');
    this.sweep = setInterval(() => this.reap(), HEARTBEAT_MS);
    this.sweep.unref();
  }

  isOnline = (bridgeId: string) => this.conns.has(bridgeId);
  onlineFor = (userId: string) => [...this.conns.values()].filter((c) => c.userId === userId).map((c) => c.bridgeId);

  /** Handles one WebSocket from a Bridge: the first message must be a valid hello within 5 seconds. */
  attach(socket: WebSocket) {
    let conn: Conn | null = null;
    const helloTimer = setTimeout(() => { if (!conn) this.bye(socket, 'No hello.', 4408); }, 5000);
    socket.on('message', (raw, isBinary) => {
      if (isBinary) return this.bye(socket, 'Text only.', 4400);
      let msg: unknown;
      try { msg = JSON.parse(raw.toString()); } catch { return this.bye(socket, 'Not JSON.', 4400); }
      if (!conn) {
        const h = Hello.safeParse(msg);
        if (!h.success) return this.bye(socket, 'Bad hello.', 4400);
        conn = this.hello(socket, h.data);
        clearTimeout(helloTimer);
        return;
      }
      this.handle(conn, msg);
    });
    socket.on('close', () => { clearTimeout(helloTimer); if (conn) this.drop(conn); });
    socket.on('error', () => socket.terminate());
  }

  private hello(socket: WebSocket, h: Hello): Conn | null {
    const { db, bus } = this.hive;
    const row = db.select({ b: bridges, disabled: users.disabledAt }).from(bridges).innerJoin(users, eq(users.id, bridges.userId))
      .where(and(eq(bridges.tokenHash, sha256(h.token)), isNull(bridges.revokedAt))).get();
    if (!row || row.disabled) { this.bye(socket, 'This Bridge is not paired (or was removed). Pair it again.', 4401); return null; }
    const old = this.conns.get(row.b.id);
    if (old) { this.bye(old.socket, 'Replaced by a newer connection.', 4000); this.drop(old); }
    const now = Date.now();
    db.update(bridges).set({ os: h.os, version: h.version, lastSeenAt: now }).where(eq(bridges.id, row.b.id)).run();
    this.saveAgents(row.b.id, h.agents);
    this.saveFolders(row.b.id, h.folders);
    this.savePlans(row.b.id, h.plans);
    const conn: Conn = { socket, bridgeId: row.b.id, userId: row.b.userId, nonce: h.nonce, seq: 0, lastBeat: now, savedAt: now, pending: new Map() };
    this.conns.set(conn.bridgeId, conn);
    this.notice(socket, { t: 'welcome', bridgeId: conn.bridgeId, user: row.b.userId, origin: this.hive.config.origin, originSig: signOrigin(this.key, conn.bridgeId, h.nonce, this.hive.config.origin) });
    bus.publish('bridge.online', { bridgeId: conn.bridgeId }, { userId: conn.userId });
    this.emit('online', { bridgeId: conn.bridgeId, userId: conn.userId });
    return conn;
  }

  private handle(c: Conn, raw: unknown) {
    const m = BridgeMessage.safeParse(raw);
    if (!m.success) return; // ignore what we don't understand; never act on it
    const msg = m.data, now = Date.now();
    c.lastBeat = now;
    if (now - c.savedAt > 60_000) { this.hive.db.update(bridges).set({ lastSeenAt: now }).where(eq(bridges.id, c.bridgeId)).run(); c.savedAt = now; }
    switch (msg.t) {
      case 'beat': return;
      case 'result': {
        const p = c.pending.get(msg.id);
        if (!p) return;
        c.pending.delete(msg.id); clearTimeout(p.timer);
        return msg.ok ? p.resolve(msg.data) : p.reject(new HttpError(502, 'bridge_error', msg.error ?? 'The Bridge reported an error.'));
      }
      case 'event':
        this.hive.bus.publish('bridge.event', { bridgeId: c.bridgeId, event: msg.event }, { userId: c.userId });
        this.emit('event', { bridgeId: c.bridgeId, userId: c.userId, event: msg.event });
        return;
      case 'agents': this.saveAgents(c.bridgeId, msg.agents); this.changed(c); return;
      case 'folders': this.saveFolders(c.bridgeId, msg.folders); this.changed(c); return;
      case 'plans': this.savePlans(c.bridgeId, msg.plans); this.hive.bus.publish('bridge.plans', { bridgeId: c.bridgeId }, { userId: c.userId }); return;
      case 'usage': this.emit('usage', { bridgeId: c.bridgeId, userId: c.userId, readings: msg.readings }); return;
      case 'exam': this.emit('exam', { bridgeId: c.bridgeId, userId: c.userId, report: msg.report }); return;
      case 'rejected': this.hive.bus.publish('bridge.rejected', { bridgeId: c.bridgeId, reason: msg.reason }, { userId: c.userId }); return;
    }
  }

  /**
   * Sends a signed command to one of `userId`'s own Bridges and waits for its result.
   * A Bridge only ever runs its own person's work: any other pairing is refused here.
   */
  async send<T = unknown>(userId: string, bridgeId: string, cmd: CommandName, args: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<T> {
    const c = this.conns.get(bridgeId);
    if (!c || c.userId !== userId) {
      const owned = this.hive.db.select({ id: bridges.id }).from(bridges).where(and(eq(bridges.id, bridgeId), eq(bridges.userId, userId), isNull(bridges.revokedAt))).get();
      if (!owned) throw new HttpError(404, 'not_found', 'Not found.');
      throw bridgeOffline();
    }
    const id = token(9);
    const msg = signCommand(this.key, { v: 1, id, bridgeId, nonce: c.nonce, seq: ++c.seq, exp: Date.now() + COMMAND_TTL_MS, cmd, args });
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { c.pending.delete(id); reject(new HttpError(504, 'bridge_timeout', 'The Bridge didn’t answer in time.')); }, timeoutMs);
      c.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      c.socket.send(JSON.stringify(msg));
    });
  }

  /** Fire-and-forget signed command (e.g. answering a permission request). */
  post(userId: string, bridgeId: string, cmd: CommandName, args: Record<string, unknown> = {}) {
    this.send(userId, bridgeId, cmd, args, 10_000).catch(() => undefined);
  }

  disconnect(bridgeId: string, reason: string) {
    const c = this.conns.get(bridgeId);
    if (c) { this.bye(c.socket, reason, 4403); this.drop(c); }
  }
  disconnectUser(userId: string, reason: string) {
    for (const c of [...this.conns.values()]) if (c.userId === userId) this.disconnect(c.bridgeId, reason);
  }

  /** Break-glass: everyone else's Bridges drop. They reconnect on their own; their owners' sessions are gone, so nothing new is sent. */
  disconnectOthers(keepUserId: string, reason: string) {
    for (const c of [...this.conns.values()]) if (c.userId !== keepUserId) this.disconnect(c.bridgeId, reason);
  }

  close() {
    clearInterval(this.sweep);
    for (const c of [...this.conns.values()]) { this.bye(c.socket, 'Hive is restarting.', 1012); this.drop(c); }
  }

  private reap() {
    const cutoff = Date.now() - OFFLINE_AFTER_MS;
    for (const c of [...this.conns.values()]) if (c.lastBeat < cutoff) { c.socket.terminate(); this.drop(c); }
  }

  private drop(c: Conn) {
    if (this.conns.get(c.bridgeId) !== c) return;
    this.conns.delete(c.bridgeId);
    for (const p of c.pending.values()) { clearTimeout(p.timer); p.reject(bridgeOffline()); }
    c.pending.clear();
    this.hive.db.update(bridges).set({ lastSeenAt: Date.now() }).where(eq(bridges.id, c.bridgeId)).run();
    this.hive.bus.publish('bridge.offline', { bridgeId: c.bridgeId }, { userId: c.userId });
    this.emit('offline', { bridgeId: c.bridgeId, userId: c.userId });
  }

  private saveAgents(bridgeId: string, agents: AgentInfo[]) {
    const now = Date.now();
    this.hive.db.transaction((tx) => {
      tx.delete(bridgeAgents).where(eq(bridgeAgents.bridgeId, bridgeId)).run();
      for (const a of agents) tx.insert(bridgeAgents).values({ bridgeId, agentId: a.id, name: a.name, version: a.version, installed: a.installed, signedIn: a.signedIn, detail: a.detail, capabilities: a.capabilities, checkedAt: now }).run();
    });
  }
  private saveFolders(bridgeId: string, folders: FolderInfo[]) {
    this.hive.db.transaction((tx) => {
      tx.delete(bridgeFolders).where(eq(bridgeFolders.bridgeId, bridgeId)).run();
      for (const f of folders) tx.insert(bridgeFolders).values({ bridgeId, folderId: f.id, label: f.label }).run();
    });
  }
  private savePlans(bridgeId: string, plans: PlanInfo[]) {
    const now = Date.now();
    this.hive.db.transaction((tx) => {
      tx.delete(bridgePlans).where(eq(bridgePlans.bridgeId, bridgeId)).run();
      for (const p of plans) tx.insert(bridgePlans).values({ bridgeId, accountId: p.id, cli: p.cli, label: p.label, version: p.version, installed: p.installed, signedIn: p.signedIn, detail: p.detail, limits: p.limits, limitsAt: p.limitsAt, checkedAt: now }).run();
    });
  }
  private changed(c: Conn) {
    this.hive.bus.publish('bridge.agents', { bridgeId: c.bridgeId }, { userId: c.userId });
    this.emit('agents', { bridgeId: c.bridgeId, userId: c.userId });
  }
  private notice(socket: WebSocket, n: ServerNotice) { if (socket.readyState === 1) socket.send(JSON.stringify(n)); }
  private bye(socket: WebSocket, reason: string, code: number) {
    this.notice(socket, { t: 'bye', reason });
    try { socket.close(code, reason.slice(0, 120)); } catch { socket.terminate(); }
  }
}
