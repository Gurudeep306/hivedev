import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { bridgeAgents, bridges, keyringEntries } from '../db/schema.js';
import { provider } from '../providers/catalog.js';
import { record } from '../providers/fuel.js';
import type { UsageReading } from './protocol.js';

/** Keyring memberships and the ACP registry agent that uses each one on your Bridge. */
export const AGENT_FOR: Record<string, string> = {
  claude: 'claude-acp', codex: 'codex-acp', copilot: 'github-copilot-cli', antigravity: 'antigravity-acp', cursor: 'cursor',
};
export const PROVIDER_FOR: Record<string, string> = Object.fromEntries(Object.entries(AGENT_FOR).map(([p, a]) => [a, p]));

type Status = { status: 'ok' | 'failing' | 'unknown' | 'waiting'; detail: string };
type Row = { bridge: string; online: boolean; installed: boolean; signedIn: 'yes' | 'no' | 'unknown'; version: string | null; detail: string | null };

/** What one membership looks like across all of a person's Bridges. The best Bridge wins. */
export function membershipState(agentId: string, rows: Row[], anyBridge: boolean, anyOnline: boolean): Status {
  const on = rows.filter((r) => r.online);
  const at = (r: Row) => `${r.bridge}${r.version ? ` · version ${r.version}` : ''}`;
  const yes = on.find((r) => r.installed && r.signedIn === 'yes');
  if (yes) return { status: 'ok', detail: `Signed in on ${at(yes)}.` };
  const unsure = on.find((r) => r.installed && r.signedIn === 'unknown');
  if (unsure) return { status: 'unknown', detail: `Installed on ${unsure.bridge}; Hive couldn’t tell if you’re signed in. ${unsure.detail ?? ''}`.trim() };
  const out = on.find((r) => r.installed && r.signedIn === 'no');
  if (out) return { status: 'failing', detail: `Not signed in on ${out.bridge}. ${out.detail ?? 'Sign in with the agent on that machine.'}`.trim() };
  const missing = on.find((r) => !r.installed);
  if (missing) return { status: 'waiting', detail: `Not installed on ${missing.bridge}. Run: hive-bridge agents install ${agentId}` };
  if (rows[0]) return { status: 'waiting', detail: `${rows[0].bridge} is offline. Start it on that machine: hive-bridge start` };
  if (anyOnline) return { status: 'waiting', detail: `Not enabled on your Bridge. Run: hive-bridge agents enable ${agentId}` };
  if (anyBridge) return { status: 'waiting', detail: 'Your Bridge is offline. Start it on your machine: hive-bridge start' };
  return { status: 'waiting', detail: 'Pair a Bridge on the Bridge page. Your login stays on your machine.' };
}

/** Brings every membership's status in line with what the person's Bridges report. */
export function syncMemberships(hive: Hive, userId: string) {
  const { db } = hive;
  const entries = db.select().from(keyringEntries).where(and(eq(keyringEntries.userId, userId), inArray(keyringEntries.provider, [...Object.keys(AGENT_FOR), 'acp-other']))).all();
  if (!entries.length) return;
  const mine = db.select().from(bridges).where(and(eq(bridges.userId, userId), isNull(bridges.revokedAt))).all();
  const online = new Set(mine.filter((b) => hive.bridges.isOnline(b.id)).map((b) => b.id));
  const agents = mine.length ? db.select().from(bridgeAgents).where(inArray(bridgeAgents.bridgeId, mine.map((b) => b.id))).all() : [];
  const name = new Map(mine.map((b) => [b.id, b.name]));
  let changed = false;
  for (const e of entries) {
    let s: Status;
    if (e.provider === 'acp-other') {
      s = online.size ? { status: 'ok', detail: 'Pick the agent on the Agents & Models page.' } : membershipState('', [], mine.length > 0, false);
    } else {
      const agentId = AGENT_FOR[e.provider]!;
      const rows = agents.filter((a) => a.agentId === agentId)
        .map((a) => ({ bridge: name.get(a.bridgeId) ?? 'your Bridge', online: online.has(a.bridgeId), installed: a.installed, signedIn: a.signedIn, version: a.version, detail: a.detail }))
        .sort((a, b) => Number(b.online) - Number(a.online));
      s = membershipState(agentId, rows, mine.length > 0, online.size > 0);
    }
    if (s.status === e.status && s.detail === e.statusDetail) continue;
    db.update(keyringEntries).set({ status: s.status, statusDetail: s.detail, checkedAt: Date.now() }).where(eq(keyringEntries.id, e.id)).run();
    changed = true;
  }
  if (changed) hive.bus.publish('keyring.changed', {}, { userId });
}

/** Plan limits a Bridge read on your machine go to Fuel, on that membership's card. */
export function recordUsage(hive: Hive, userId: string, readings: UsageReading[]) {
  for (const r of readings) {
    const p = PROVIDER_FOR[r.agentId];
    if (!p || provider(p)?.auth !== 'bridge') continue;
    const entries = hive.db.select().from(keyringEntries).where(and(eq(keyringEntries.userId, userId), eq(keyringEntries.provider, p))).all();
    for (const e of entries) {
      record(hive, e, { meter: r.meter, label: r.label, used: r.usedPct, limit: 100, unit: 'percent', resetsAt: r.resetsAt, exact: r.exact, source: 'bridge' });
    }
    if (entries.length) hive.bus.publish('fuel.updated', { provider: p }, { userId });
  }
}

/** Wires the hub's presence and reports to the Keyring and Fuel. */
export function wireMemberships(hive: Hive) {
  const sync = ({ userId }: { userId: string }) => { try { syncMemberships(hive, userId); } catch { /* the database may be closing */ } };
  hive.bridges.on('online', sync);
  hive.bridges.on('offline', sync);
  hive.bridges.on('agents', sync);
  hive.bridges.on('usage', ({ userId, readings }) => { try { recordUsage(hive, userId, readings); } catch { /* idem */ } });
}
