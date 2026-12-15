import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { bridgeAgents, bridges, examResults, keyringEntries } from '../db/schema.js';
import { getSetting } from '../lib/settings.js';
import { provider } from '../providers/catalog.js';
import { meters } from '../providers/fuel.js';
import { apiNotAllowed } from '../pipeline/api-agent.js';
import { agentLabel, apiAgent, COPILOT_CLOUD } from '../pipeline/names.js';
import { githubAccount } from '../github/user.js';
import { AGENT_FOR } from './membership.js';
import type { ExamReport } from './protocol.js';

// ── Master exam results ──

/** Keeps the final result of each exam; progress only goes to the live stream. */
export function wireExams(hive: Hive) {
  hive.bridges.on('exam', ({ bridgeId, userId, report }) => {
    hive.bus.publish('exam.progress', { bridgeId, ...report }, { userId });
    if (!report.done) return;
    try {
      hive.db.insert(examResults).values({ userId, bridgeId, agentId: report.agentId, version: report.version, score: report.score, passed: report.passed, tasks: report.error ? [{ id: 'start', ok: false, note: report.error }] : report.tasks, at: Date.now() }).run();
    } catch { /* the database may be closing */ }
  });
}

/** The latest result per agent and version: a new version needs a new exam. */
export function latestExam(hive: Hive, userId: string, agentId: string, version: string | null) {
  return hive.db.select().from(examResults)
    .where(and(eq(examResults.userId, userId), eq(examResults.agentId, agentId), version == null ? isNull(examResults.version) : eq(examResults.version, version)))
    .orderBy(desc(examResults.at), desc(examResults.id)).get() ?? null;
}

export function examBoard(hive: Hive, userId: string) {
  const rows = hive.db.select().from(examResults).where(eq(examResults.userId, userId)).orderBy(desc(examResults.at), desc(examResults.id)).limit(200).all();
  const seen = new Set<string>();
  return rows.filter((r) => { const k = `${r.agentId}@${r.version}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// ── Master order (FINAL-PLAN §7) ──

export type Choice =
  | { kind: 'bridge'; bridgeId: string; bridgeName: string; agentId: string; agentName: string; version: string | null; entryId: string; why: string }
  | { kind: 'copilot-cloud'; entryId: string; why: string }
  | { kind: 'api'; entryId: string; why: string }
  | { kind: 'wait'; reason: string };
export type Considered = { label: string; ok: boolean; reason: string };

/**
 * Who should lead a piece of work, right now:
 *   1. the best subscription agent on your online Bridge that passed the Master exam (for its current version) and has fuel;
 *   2. the Copilot cloud agent, when no Bridge agent can and you have Copilot and the GitHub App;
 *   3. an API source with a model set for runs: a coding plan you pay for, or a paid source you allowed (₹0 guard off, cap set, paid budget above ₹0);
 *   4. otherwise wait, with the reason.
 * Free tiers never lead. Every candidate is listed with why it was or wasn't picked.
 */
/** `allowed`: only these Keyring sources (a project's or a Work Order's list). */
export function pickMaster(hive: Hive, userId: string, now = Date.now(), allowed?: string[], only: { bridgeId?: string; exclude?: string[]; maxPaidInr?: number } = {}): { choice: Choice; considered: Considered[] } {
  const { db } = hive;
  const considered: Considered[] = [];
  const entries = db.select().from(keyringEntries).where(eq(keyringEntries.userId, userId)).orderBy(asc(keyringEntries.position)).all().filter((e) => !allowed || allowed.includes(e.provider));
  const mine = db.select().from(bridges).where(and(eq(bridges.userId, userId), isNull(bridges.revokedAt))).all();
  const online = mine.filter((b) => hive.bridges.isOnline(b.id) && (!only.bridgeId || b.id === only.bridgeId));
  const outOfFuel = (entryId: string) => meters(hive, entryId).find((m) => m.pct != null && m.pct >= 100 && (!m.resetsAt || m.resetsAt > now));

  // 1. Subscription agents on an online Bridge
  const ranked: { c: Extract<Choice, { kind: 'bridge' }>; score: number; pos: number }[] = [];
  for (const e of entries) {
    const def = provider(e.provider);
    const agentId = AGENT_FOR[e.provider];
    if (!def || def.auth !== 'bridge' || !agentId) continue;
    const label = `${def.name} · ${e.label}`;
    if (!e.enabled) { considered.push({ label, ok: false, reason: 'Turned off.' }); continue; }
    if (only.exclude?.includes(agentId)) { considered.push({ label, ok: false, reason: 'Handed off from: out of its limit for now.' }); continue; }
    const empty = outOfFuel(e.id);
    if (empty) { considered.push({ label, ok: false, reason: `${empty.label} is used up${empty.resetsAt ? ` until ${new Date(empty.resetsAt).toISOString()}` : ''}.` }); continue; }
    if (!online.length) { considered.push({ label, ok: false, reason: mine.length ? 'Your Bridge is offline.' : 'No Bridge paired.' }); continue; }
    let why: string | null = null;
    for (const b of online) {
      const a = db.select().from(bridgeAgents).where(and(eq(bridgeAgents.bridgeId, b.id), eq(bridgeAgents.agentId, agentId))).get();
      if (!a || !a.installed) { why ??= `Not installed on ${b.name}.`; continue; }
      if (a.signedIn !== 'yes') { why = `Not signed in on ${b.name}.`; continue; }
      const ex = latestExam(hive, userId, agentId, a.version);
      if (!ex) { why = `Hasn’t taken the Master exam${a.version ? ` for version ${a.version}` : ''}.`; continue; }
      if (!ex.passed) { why = `Didn’t pass the Master exam (${Math.round(ex.score * 100)}%).`; continue; }
      ranked.push({ c: { kind: 'bridge', bridgeId: b.id, bridgeName: b.name, agentId, agentName: agentLabel(agentId, a.name), version: a.version, entryId: e.id, why: `${def.name} on ${b.name}: passed the Master exam with ${Math.round(ex.score * 100)}%.` }, score: ex.score, pos: e.position });
      why = null;
      break;
    }
    considered.push({ label, ok: !why, reason: why ?? 'Ready.' });
  }
  ranked.sort((a, b) => b.score - a.score || a.pos - b.pos);
  if (ranked[0]) return { choice: ranked[0].c, considered };

  // 2. Copilot cloud agent
  const copilot = entries.find((e) => e.provider === 'copilot' && e.enabled);
  const app = getSetting(db, 'github.app');
  const account = githubAccount(hive, userId);
  if (copilot && app && account && !only.exclude?.includes(COPILOT_CLOUD)) return { choice: { kind: 'copilot-cloud', entryId: copilot.id, why: `No agent on an online Bridge can lead; Copilot’s cloud agent works on GitHub as ${account.login}.` }, considered };
  considered.push({ label: 'Copilot cloud agent', ok: false, reason: !copilot ? 'No Copilot membership in your Keyring.' : !app ? 'The GitHub App isn’t connected.' : !account ? 'Connect your GitHub account (Settings → GitHub account).' : 'Handed off from.' });

  // 3. An API source with a model for runs: coding plans first (already paid for), then paid sources you allowed. Free tiers never lead.
  const apis = entries.filter((e) => { const d = provider(e.provider); return d && d.auth !== 'bridge' && d.group !== 'search'; })
    .sort((a, b) => Number(provider(a.provider)!.cost !== 'subscription') - Number(provider(b.provider)!.cost !== 'subscription') || a.position - b.position);
  for (const e of apis) {
    const def = provider(e.provider)!;
    const label = `${def.name} · ${e.label}`;
    if (only.exclude?.includes(apiAgent(e.id))) { considered.push({ label, ok: false, reason: 'Handed off from: out of its limit for now.' }); continue; }
    // Without a Work Order (the Agents page), the paid budget isn't known yet: judge the source alone.
    const blocked = apiNotAllowed(hive, e, 'lead', only.maxPaidInr ?? Number.POSITIVE_INFINITY);
    if (blocked) { considered.push({ label, ok: false, reason: blocked }); continue; }
    considered.push({ label, ok: true, reason: 'Ready.' });
    return { choice: { kind: 'api', entryId: e.id, why: def.cost === 'subscription' ? `${label} (${e.model}): a coding plan you already pay for.` : `${label} (${e.model}): a paid source you allowed, within its caps.` }, considered };
  }

  // 4. Wait
  const first = considered.find((c) => !c.ok);
  return { choice: { kind: 'wait', reason: !entries.length ? 'Add a membership to your Keyring and pair a Bridge.' : first ? `${first.label}: ${first.reason}` : 'Nothing can lead this work yet.' }, considered };
}

// ── Hand-off note ──

export type Handoff = { from: string | null; to: string; reason: string; at: number; plan: string[]; done: string[]; next: string[]; decisions: string[]; questions: string[] };

const list = (xs: string[]) => xs.length ? xs.slice(0, 50).map((x) => `- ${x.replace(/\s+/g, ' ').trim().slice(0, 500)}`).join('\n') : '- (none)';

/** What one Master leaves for the next, so a switch loses nothing. Every switch is shown with this note. */
export function handoffNote(h: Handoff): string {
  return [
    `# Hand-off: ${h.from ?? 'start'} → ${h.to}`,
    `${new Date(h.at).toISOString()} · ${h.reason.trim().slice(0, 300)}`,
    '', '## Plan', list(h.plan), '', '## Done', list(h.done), '', '## Next', list(h.next),
    '', '## Decisions', list(h.decisions), '', '## Open questions', list(h.questions), '',
  ].join('\n');
}

const SECTIONS = { Plan: 'plan', Done: 'done', Next: 'next', Decisions: 'decisions', 'Open questions': 'questions' } as const;

/** Reads a note back (e.g. one a Master wrote), so the next Master gets the same structure. */
export function readHandoff(md: string): Pick<Handoff, 'plan' | 'done' | 'next' | 'decisions' | 'questions'> {
  const out = { plan: [] as string[], done: [] as string[], next: [] as string[], decisions: [] as string[], questions: [] as string[] };
  let at: keyof typeof out | null = null;
  for (const line of md.split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { at = SECTIONS[h[1] as keyof typeof SECTIONS] ?? null; continue; }
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (at && item && item[1] !== '(none)') out[at].push(item[1]!.trim());
  }
  return out;
}
