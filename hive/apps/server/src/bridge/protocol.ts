// The Hive ⇄ Bridge wire protocol. Shared by the server and the Bridge CLI (which bundles this file).
// Keep this file free of server-only imports: node:crypto and zod only.
import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

export const PROTOCOL = 1;
export const HEARTBEAT_MS = 15_000;
export const OFFLINE_AFTER_MS = 45_000;
export const COMMAND_TTL_MS = 60_000;

// ── Ed25519 keys ──
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
/** An Ed25519 private key from a 32-byte seed (the server derives its seed from the instance key). */
export const privateKeyFromSeed = (seed: Buffer) => createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: 'der', type: 'pkcs8' });
export const publicKeyRaw = (k: KeyObject) => (createPublicKey(k).export({ format: 'der', type: 'spki' }) as Buffer).subarray(SPKI_ED25519.length);
export const publicKeyFromRaw = (raw: Buffer) => createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: 'der', type: 'spki' });

// ── Commands: server → Bridge, always signed ──
export const CommandName = z.enum([
  'ping', 'agents.check', 'agents.install', 'session.start', 'session.prompt', 'session.cancel', 'session.close', 'permission.answer', 'exam.run', 'usage.consent',
  'plan.list', 'plan.add', 'plan.remove', 'plan.login', 'plan.paste', 'plan.ask', 'plan.cancel', 'mcp.probe',
  'worktree.add', 'worktree.remove', 'git.state', 'git.diff', 'git.commit', 'git.merge', 'git.push', 'git.revert', 'git.squash', 'wt.list', 'wt.read', 'wt.write', 'wt.run',
]);
export type CommandName = z.infer<typeof CommandName>;

/** What the server signs. `nonce` is the Bridge's per-connection nonce, so a command can't be replayed on another connection. */
export const CommandPayload = z.object({
  v: z.literal(PROTOCOL), id: z.string().min(1).max(64), bridgeId: z.string(), nonce: z.string(), seq: z.number().int().positive(), exp: z.number().int(),
  cmd: CommandName, args: z.record(z.string(), z.unknown()).default({}),
});
export type CommandPayload = z.infer<typeof CommandPayload>;
export const SignedCommand = z.object({ t: z.literal('cmd'), payload: z.string().max(256_000), sig: z.string() });

export function signCommand(key: KeyObject, p: CommandPayload) {
  const payload = JSON.stringify(p);
  return { t: 'cmd' as const, payload, sig: sign(null, Buffer.from(payload), key).toString('base64url') };
}

export type VerifyState = { bridgeId: string; nonce: string; lastSeq: number };
/** The Bridge's check: right key, right Bridge, this connection, newer than the last, not expired. Returns why not, or the command. */
export function verifyCommand(serverKey: KeyObject, msg: unknown, st: VerifyState, now = Date.now()): { ok: true; cmd: CommandPayload } | { ok: false; reason: string } {
  const m = SignedCommand.safeParse(msg);
  if (!m.success) return { ok: false, reason: 'malformed' };
  let good = false;
  try { good = verify(null, Buffer.from(m.data.payload), serverKey, Buffer.from(m.data.sig, 'base64url')); } catch { good = false; }
  if (!good) return { ok: false, reason: 'bad signature' };
  let p: CommandPayload;
  try { p = CommandPayload.parse(JSON.parse(m.data.payload)); } catch { return { ok: false, reason: 'malformed' }; }
  if (p.bridgeId !== st.bridgeId) return { ok: false, reason: 'wrong bridge' };
  if (p.nonce !== st.nonce) return { ok: false, reason: 'wrong connection' };
  if (p.seq <= st.lastSeq) return { ok: false, reason: 'replayed' };
  if (p.exp < now) return { ok: false, reason: 'expired' };
  st.lastSeq = p.seq;
  return { ok: true, cmd: p };
}

// ── Bridge → server ──
export const AgentInfo = z.object({
  id: z.string().max(80), name: z.string().max(120), version: z.string().max(40).nullable(), installed: z.boolean(),
  /** From the agent itself (ACP auth/status or a session attempt); never from login files. */
  signedIn: z.enum(['yes', 'no', 'unknown']), detail: z.string().max(300).nullable().default(null),
  capabilities: z.record(z.string(), z.unknown()).default({}),
});
export type AgentInfo = z.infer<typeof AgentInfo>;
export const FolderInfo = z.object({ id: z.string().max(40), label: z.string().max(120) });
export type FolderInfo = z.infer<typeof FolderInfo>;

/** A plan account on a Bridge: the official program, signed in by its owner in its own folder. Never a login. */
/** One usage window of a plan account, as its own program reported it: how much is used and when it resets. */
export const PlanLimit = z.object({
  label: z.string().max(60), usedPct: z.number().min(0).max(1000).nullable(), resetsAt: z.number().nullable(), status: z.enum(['ok', 'warn', 'hit']),
});
export type PlanLimit = z.infer<typeof PlanLimit>;
export const PlanInfo = z.object({
  id: z.string().regex(/^[a-z]+-[0-9a-f]{8}$/), cli: z.enum(['claude', 'codex', 'antigravity']), label: z.string().max(40),
  installed: z.boolean(), signedIn: z.enum(['yes', 'no', 'unknown']), version: z.string().max(40).nullable(), detail: z.string().max(300).nullable(),
  /** The latest limits the program reported for this account, and when (ms). Empty until it reports any. */
  limits: z.array(PlanLimit).max(8).default([]), limitsAt: z.number().nullable().default(null),
});
export type PlanInfo = z.infer<typeof PlanInfo>;

export const Hello = z.object({
  t: z.literal('hello'), v: z.literal(PROTOCOL), token: z.string().min(20).max(200), nonce: z.string().min(16).max(64),
  name: z.string().max(80), os: z.string().max(40), version: z.string().max(40), agents: z.array(AgentInfo).max(100), folders: z.array(FolderInfo).max(100),
  plans: z.array(PlanInfo).max(50).default([]),
});
export type Hello = z.infer<typeof Hello>;

/** Things a Bridge reports while running a session. Text is capped; the server keeps only what it needs. */
export const SessionEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), sessionId: z.string(), text: z.string().max(20_000), thought: z.boolean().default(false) }),
  z.object({ kind: z.literal('tool'), sessionId: z.string(), toolCallId: z.string(), title: z.string().max(300), status: z.string().max(30).nullable(), toolKind: z.string().max(30).nullable() }),
  z.object({ kind: z.literal('plan'), sessionId: z.string(), entries: z.array(z.object({ content: z.string().max(500), status: z.string().max(30) })).max(100) }),
  z.object({ kind: z.literal('permission'), sessionId: z.string(), requestId: z.string(), title: z.string().max(300), options: z.array(z.object({ optionId: z.string(), name: z.string().max(100), kind: z.string() })).max(10) }),
  z.object({ kind: z.literal('usage'), sessionId: z.string(), used: z.number(), size: z.number(), costUsd: z.number().nullable() }),
  z.object({ kind: z.literal('stop'), sessionId: z.string(), stopReason: z.string().max(40) }),
  z.object({ kind: z.literal('error'), sessionId: z.string(), message: z.string().max(1000) }),
  z.object({ kind: z.literal('blocked'), sessionId: z.string(), what: z.string().max(300) }),
  /** A plan sign-in in progress: the page to open, a code to type there, or a request to paste one back. */
  z.object({ kind: z.literal('login'), sessionId: z.string(), accountId: z.string(), state: z.enum(['working', 'open', 'paste', 'done', 'failed']), url: z.string().url().startsWith('https://').max(2000).optional(), code: z.string().max(40).optional(), text: z.string().max(300).optional() }),
]);
export type SessionEvent = z.infer<typeof SessionEvent>;

/** Plan limits a Bridge read on your machine (e.g. Claude Code's status line, after you agreed). */
export const UsageReading = z.object({ agentId: z.string(), meter: z.string().max(40), label: z.string().max(80), usedPct: z.number().min(0).max(100), resetsAt: z.number().nullable(), exact: z.boolean() });
export type UsageReading = z.infer<typeof UsageReading>;

/** Master exam progress and result, scored on the Bridge by checks. */
export const ExamReport = z.object({
  agentId: z.string().max(80), version: z.string().max(40).nullable(),
  tasks: z.array(z.object({ id: z.string().max(20), ok: z.boolean(), note: z.string().max(300).optional() })).max(20),
  score: z.number().min(0).max(1), passed: z.boolean(), done: z.boolean(), error: z.string().max(500).optional(),
});
export type ExamReport = z.infer<typeof ExamReport>;

export const BridgeMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('beat'), at: z.number() }),
  z.object({ t: z.literal('result'), id: z.string(), ok: z.boolean(), data: z.unknown().optional(), error: z.string().max(1000).optional() }),
  z.object({ t: z.literal('event'), event: SessionEvent }),
  z.object({ t: z.literal('agents'), agents: z.array(AgentInfo).max(100) }),
  z.object({ t: z.literal('folders'), folders: z.array(FolderInfo).max(100) }),
  z.object({ t: z.literal('usage'), readings: z.array(UsageReading).max(20) }),
  z.object({ t: z.literal('rejected'), reason: z.string().max(100) }),
  z.object({ t: z.literal('exam'), report: ExamReport }),
  z.object({ t: z.literal('plans'), plans: z.array(PlanInfo).max(50) }),
]);
export type BridgeMessage = z.infer<typeof BridgeMessage>;

/** Server → Bridge messages that aren't commands. */
export type ServerNotice = { t: 'welcome'; bridgeId: string; user: string; origin?: string; originSig?: string } | { t: 'bye'; reason: string };

/** The server's public address, signed for this connection: a Bridge saves it only if the signature is right (Hive moved). */
const originText = (bridgeId: string, nonce: string, origin: string) => `hive-origin:v1:${bridgeId}:${nonce}:${origin}`;
export const signOrigin = (key: KeyObject, bridgeId: string, nonce: string, origin: string) => sign(null, Buffer.from(originText(bridgeId, nonce, origin)), key).toString('base64url');
export function verifyOrigin(serverKey: KeyObject, bridgeId: string, nonce: string, origin: string, sig: string) {
  try { return /^https?:\/\/[^/]+$/.test(origin) && verify(null, Buffer.from(originText(bridgeId, nonce, origin)), serverKey, Buffer.from(sig, 'base64url')); } catch { return false; }
}
