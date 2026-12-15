// Hive's own small agent loop, for runs led or reviewed by an API source (a coding plan or a paid API you allowed).
// The model never touches your laptop directly: each step is one tool call that your Bridge checks and runs
// inside the run's worktree, with the same rules as an ACP agent (your folder only, your allowed programs, read-only when planning).
import { and, eq, sql } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { keyringEntries, ledger } from '../db/schema.js';
import { isFreeTier, provider } from '../providers/catalog.js';
import { chat, type ChatResult } from '../providers/client.js';
import { recordRequest } from '../providers/fuel.js';
import { blockReason, couldCost, fxRate } from '../providers/guard.js';
import { isLocked, targetFor, type Entry } from '../providers/target.js';
import type { Ctx, Engine } from './engine.js';
import { readJson } from './prompts.js';
import { TurnError, type TurnResult } from './turns.js';

const MAX_STEPS = 40;
const MAX_TOKENS = 8000;
const HISTORY_CHARS = 300_000;

export const entryById = (hive: Hive, id: string) => hive.db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get();

/** What this run has spent on paid sources so far, in ₹ (~, at the owner's rate). */
export function runSpentInr(hive: Hive, runId: string) {
  const usd = hive.db.select({ s: sql<number>`coalesce(sum(${ledger.costUsd}), 0)` }).from(ledger).where(and(eq(ledger.runId, runId), sql`${ledger.costUsd} is not null`)).get()!.s;
  return usd * fxRate(hive);
}

/**
 * Why this API source may not lead or review a run, or null when it may.
 * Free tiers never lead; a free tier reviews only when its terms say it doesn't train on your code.
 * A source that could cost money needs the ₹0 guard off, a monthly cap, and a paid budget on the Work Order.
 */
export function apiNotAllowed(hive: Hive, e: Entry, role: 'lead' | 'review', maxPaidInr: number): string | null {
  const def = provider(e.provider);
  if (!def || def.auth === 'bridge') return 'Not an API source.';
  if (def.group === 'search') return 'A web search source, not a model.';
  if (!e.enabled) return 'Turned off.';
  if (!e.model) return 'No model chosen for runs (Keyring → this source → Model).';
  if (isLocked(hive, e)) return 'Locked with your passkey: unattended runs can’t open it.';
  if (isFreeTier(def) && role === 'lead') return 'Free tiers never lead work.';
  if (isFreeTier(def) && def.training !== 'no') return 'A free tier that may train on what it sees never reviews your code.';
  const blocked = blockReason(hive, e, e.model);
  if (blocked) return blocked;
  if (couldCost(def, e, e.model) && maxPaidInr <= 0) return 'This source costs money and the Work Order’s paid budget is ₹0.';
  return null;
}

/** One model call for a run: checked by the ₹0 guard, the source's caps and the run's paid budget first, then written to the ledger. */
async function call(e: Engine, c: Ctx, entry: Entry, role: 'lead' | 'review', messages: { role: 'system' | 'user' | 'assistant'; content: string }[]): Promise<ChatResult> {
  const fresh = entryById(e.hive, entry.id);
  if (!fresh) throw new TurnError('That API source was removed from your Keyring.', 'agent');
  const max = c.body.budget.maxPaidInr;
  let why = apiNotAllowed(e.hive, fresh, role, max);
  const def = provider(fresh.provider)!;
  if (!why && couldCost(def, fresh, fresh.model!) && runSpentInr(e.hive, c.run.id) >= max) why = `This run used its paid budget of ₹${max}.`;
  const on = { runId: c.run.id, projectId: c.project.id };
  if (why) {
    recordRequest(e.hive, fresh, fresh.model ?? '', 'run', { blocked: why }, on);
    throw new TurnError(`${def.name} · ${fresh.label}: ${why}`, 'limit');
  }
  const r = await chat(e.hive, targetFor(e.hive, fresh), { model: fresh.model!, messages, maxTokens: MAX_TOKENS });
  recordRequest(e.hive, fresh, fresh.model!, 'run', r, on);
  if (r.ok) return r;
  if (r.status === 429 || r.status === 402) throw new TurnError(`${def.name} · ${fresh.label}: ${r.error ?? 'rate limited'}`, 'limit');
  throw new TurnError(`${def.name} · ${fresh.label}: ${r.error ?? `answered ${r.status}`}`, 'agent');
}

export function toolProtocol(readOnly: boolean) {
  return [
    'You are working in a git worktree of the project, through tools that the developer’s own machine runs for you.',
    'Reply with exactly ONE JSON object per message and nothing else. The tools:',
    '{"tool":"list","path":"."}                      list the files under a folder',
    '{"tool":"read","path":"src/app.js"}             read a file',
    ...(readOnly ? [] : ['{"tool":"write","path":"src/app.js","content":"…"}   replace a whole file (or create it)']),
    `{"tool":"run","command":"git","args":["${readOnly ? 'log' : 'status'}"]}       run a program from the folder’s allowed list (no shells)${readOnly ? '; only read-only git commands in this step' : ''}`,
    '{"tool":"done","text":"…"}                      finish; text is your reply to the request',
    'Paths are relative to the worktree. You see each result in the next message.',
    readOnly ? 'This step is read-only: nothing can be written.' : 'Commit your work with git (add, then commit) before you finish.',
  ].join('\n');
}

const describe = (a: Record<string, unknown>) => a.tool === 'run' ? `run ${String(a.command ?? '')} ${(Array.isArray(a.args) ? a.args : []).join(' ')}`.slice(0, 200) : `${String(a.tool)} ${String(a.path ?? '')}`.slice(0, 200);

/**
 * One turn by an API source. With `tools: false` the model only reads what it's given (the API reviewer sees the diff and the Work Order).
 * Every step shows on the run's page, like an ACP agent's.
 */
export async function apiTurn(e: Engine, c: Ctx, o: { entryId: string; worktree: string; readOnly: boolean; text: string; tools: boolean; role: 'lead' | 'review' }): Promise<TurnResult> {
  const entry = entryById(e.hive, o.entryId);
  if (!entry) throw new TurnError('That API source was removed from your Keyring.', 'agent');
  const blocked: string[] = [];
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = o.tools
    ? [{ role: 'system', content: toolProtocol(o.readOnly) }, { role: 'user', content: o.text }]
    : [{ role: 'user', content: o.text }];
  if (!o.tools) {
    const r = await call(e, c, entry, o.role, messages);
    e.turns.record(c.turn, 'text', { text: r.text.slice(0, 20_000) });
    return { stopReason: 'end_turn', text: r.text, plan: [], blocked };
  }
  let bad = 0, last = '';
  for (let step = 0; step < MAX_STEPS; step++) {
    const r = await call(e, c, entry, o.role, messages);
    last = r.text;
    messages.push({ role: 'assistant', content: r.text.slice(0, 50_000) });
    const a = readJson<Record<string, unknown>>(r.text);
    if (!a || typeof a.tool !== 'string') {
      if (++bad >= 3) break;
      messages.push({ role: 'user', content: 'Reply with exactly one JSON object, one of the tools described. To finish, use {"tool":"done","text":"…"}.' });
      continue;
    }
    bad = 0;
    if (a.tool === 'done') {
      const text = String(a.text ?? '');
      e.turns.record(c.turn, 'text', { text: text.slice(0, 20_000) });
      return { stopReason: 'end_turn', text, plan: [], blocked };
    }
    const what = describe(a);
    let result: string;
    try {
      const args = { name: o.worktree, mode: o.readOnly ? 'read-only' : 'write' };
      const out = a.tool === 'list' ? await e.bridge<{ files: string[]; truncated: boolean; blocked?: string }>(c, 'wt.list', { ...args, path: a.path })
        : a.tool === 'read' ? await e.bridge<{ content: string; truncated: boolean; blocked?: string }>(c, 'wt.read', { ...args, path: a.path })
        : a.tool === 'write' ? await e.bridge<{ bytes: number; blocked?: string }>(c, 'wt.write', { ...args, path: a.path, content: a.content })
        : a.tool === 'run' ? await e.bridge<{ exitCode: number | null; output: string; truncated: boolean; blocked?: string }>(c, 'wt.run', { ...args, command: a.command, args: a.args }, 11 * 60_000)
        : { exitCode: null, output: "", truncated: false, blocked: `unknown tool “${String(a.tool).slice(0, 40)}”` };
      if ('blocked' in out && out.blocked) {
        blocked.push(out.blocked);
        e.turns.record(c.turn, 'blocked', { what: out.blocked });
        result = `Blocked by the developer’s Bridge: ${out.blocked}`;
      } else {
        e.turns.record(c.turn, 'tool', { title: what, status: 'completed' });
        result = 'files' in out ? `${out.files.join('\n')}${out.truncated ? '\n(more files not shown)' : ''}`
          : 'content' in out ? `${out.content}${out.truncated ? '\n(file cut off here)' : ''}`
          : 'bytes' in out ? `Wrote ${out.bytes} bytes.`
          : `Exit code ${out.exitCode}.\n${out.output}${out.truncated ? '\n(earlier output cut)' : ''}`;
      }
    } catch (err) {
      if (err instanceof TurnError) throw err;
      e.turns.record(c.turn, 'tool', { title: what, status: 'failed' });
      result = `Failed: ${(err as Error).message.slice(0, 500)}`;
    }
    messages.push({ role: 'user', content: `Result of ${what}:\n${result}` });
    // Keep the conversation within reach: older tool results give way first.
    let size = messages.reduce((n, m) => n + m.content.length, 0);
    for (let i = 2; size > HISTORY_CHARS && i < messages.length - 2; i++) {
      const m = messages[i]!;
      if (m.role === 'user' && m.content.length > 200) { size -= m.content.length - 60; m.content = `${m.content.slice(0, 40)}… (older result removed)`; }
    }
  }
  e.turns.record(c.turn, 'text', { text: last.slice(0, 20_000) });
  return { stopReason: 'max_turn_requests', text: `${last}\n(Stopped after ${MAX_STEPS} steps.)`, plan: [], blocked };
}
