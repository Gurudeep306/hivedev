import { and, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { bridgeAgents, bridges, keyringEntries } from '../db/schema.js';
import { provider } from '../providers/catalog.js';

export const COPILOT_CLOUD = 'copilot-cloud';
/** API sources from the same maker as a membership count as the same family for review. */
const FAMILY: Record<string, string> = { anthropic: 'claude', openai: 'codex' };
export const familyOf = (providerId: string | null | undefined) => (providerId ? FAMILY[providerId] ?? providerId : null);
export const apiAgent = (entryId: string) => `api:${entryId}`;
export const apiEntryOf = (agentId: string | null | undefined) => (agentId?.startsWith('api:') ? agentId.slice(4) : null);

/** Names for the agents Hive knows, for when a Bridge doesn't report one. */
const KNOWN: Record<string, string> = { 'claude-acp': 'Claude Code', 'codex-acp': 'Codex', 'github-copilot-cli': 'Copilot CLI', 'antigravity-acp': 'Antigravity', cursor: 'Cursor' };

/** An agent's own name, or Hive's name for it when the Bridge only reported its ID. */
export const agentLabel = (agentId: string, reported?: string | null) => (reported && reported !== agentId ? reported : KNOWN[agentId] ?? agentId);

/** A person-readable name for whoever does the work: "Claude Code on MacBook Pro", "Kimi · work (kimi-k2)", "Copilot cloud agent". */
export function agentName(hive: Hive, agentId: string | null | undefined, bridgeId?: string | null): string | null {
  if (!agentId) return null;
  if (agentId === COPILOT_CLOUD) return 'Copilot cloud agent';
  const entryId = apiEntryOf(agentId);
  if (entryId) {
    const e = hive.db.select().from(keyringEntries).where(eq(keyringEntries.id, entryId)).get();
    if (!e) return 'A removed API source';
    return `${provider(e.provider)?.name ?? e.provider} · ${e.label}${e.model ? ` (${e.model})` : ''}`;
  }
  const a = bridgeId ? hive.db.select().from(bridgeAgents).where(and(eq(bridgeAgents.bridgeId, bridgeId), eq(bridgeAgents.agentId, agentId))).get() : undefined;
  const b = bridgeId ? hive.db.select({ name: bridges.name }).from(bridges).where(eq(bridges.id, bridgeId)).get() : undefined;
  const n = agentLabel(agentId, a?.name);
  return `${n}${b ? ` on ${b.name}` : ''}`;
}
