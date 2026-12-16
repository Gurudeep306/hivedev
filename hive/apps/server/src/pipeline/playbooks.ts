import { and, eq, isNotNull, lte } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { playbooks, projects, workOrders, type PlaybookVar, type Schedule, type WorkOrderBody } from '../db/schema.js';
import { newId } from '../lib/ids.js';
import { addDossier } from '../routes/projects.js';
import { woHash } from '../routes/work-orders.js';
import { activeRuns, runsPaused, memberClone } from './engine.js';

export type Template = WorkOrderBody & { title: string };
type Playbook = typeof playbooks.$inferSelect;

/** Which {{names}} a template uses. */
export function varsIn(t: Template): string[] {
  const s = JSON.stringify(t);
  return [...new Set([...s.matchAll(/\{\{\s*([a-zA-Z_][\w-]{0,40})\s*\}\}/g)].map((m) => m[1]!))];
}

/** Checks the values against each variable's rule. Returns an error message, or null. */
export function checkVars(vars: PlaybookVar[], t: Template, values: Record<string, string>): string | null {
  for (const name of varsIn(t)) {
    const v = values[name];
    if (v == null || v.trim() === '') return `Give a value for {{${name}}}.`;
    if (v.length > 300) return `{{${name}}} is too long.`;
    if (/\{\{|\}\}/.test(v)) return `{{${name}}} can't contain {{ or }}.`;
    const rule = vars.find((x) => x.name === name);
    if (rule?.values?.length && !rule.values.includes(v)) return `{{${name}}} must be one of: ${rule.values.join(', ')}.`;
    if (rule?.pattern) {
      let re: RegExp;
      try { re = new RegExp(`^(?:${rule.pattern})$`); } catch { return `The rule for {{${name}}} isn't a valid pattern.`; }
      if (!re.test(v)) return `{{${name}}} doesn't match its rule (${rule.pattern}).`;
    }
  }
  return null;
}

/** Fills {{names}} in every text of the template. Values were checked; they can't add new placeholders. */
export function fill(t: Template, values: Record<string, string>): Template {
  const f = (s: string) => s.replace(/\{\{\s*([a-zA-Z_][\w-]{0,40})\s*\}\}/g, (_, n: string) => values[n] ?? '');
  return {
    ...t, title: f(t.title).slice(0, 120), goal: f(t.goal), acceptance: t.acceptance.map(f), risks: t.risks.map(f),
    workers: t.workers.map((w) => ({ ...w, task: f(w.task) })),
  };
}

/** Minutes east of UTC for a time zone at a moment. */
function offsetMin(tz: string, at: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60_000);
}

export function validTz(tz: string) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } }

/** The next time a schedule fires after `after`, in its own time zone (daylight saving included). */
export function nextRun(s: Schedule, after = Date.now()): number {
  const [h, m] = s.at.split(':').map(Number) as [number, number];
  const local = new Date(after + offsetMin(s.tz, after) * 60_000); // the wall clock there, read as UTC
  for (let d = 0; d < 9; d++) {
    const y = local.getUTCFullYear(), mo = local.getUTCMonth(), day = local.getUTCDate() + d;
    const wall = Date.UTC(y, mo, day, h, m);
    const dow = new Date(wall).getUTCDay();
    if (s.every === 'weekdays' && (dow === 0 || dow === 6)) continue;
    if (s.every === 'week' && dow !== (s.day ?? 1)) continue;
    let at = wall - offsetMin(s.tz, wall) * 60_000;
    at = wall - offsetMin(s.tz, at) * 60_000; // settle across a daylight-saving change
    if (at > after) return at;
  }
  return after + 7 * 24 * 3600_000;
}

/** Makes a signed Work Order from a signed Playbook and starts its run on the author's clone. */
export function launch(hive: Hive, pb: Playbook, values: Record<string, string>, how: 'now' | 'schedule') {
  if (!pb.signedAt) throw new Error('This Playbook isn’t signed.');
  const err = checkVars(pb.variables, pb.template, values);
  if (err) throw new Error(err);
  const m = memberClone(hive, pb.userId, pb.projectId);
  if (!m?.bridgeId || !m.folderId) throw new Error('Set your clone of this project first (Project → Overview).');
  const { title, ...body } = fill(pb.template, values);
  const id = newId('wo_');
  const now = Date.now();
  // The Playbook's signature covers this Work Order: same template, values that passed its rules.
  const wo = { id, version: 1, projectId: pb.projectId, userId: pb.userId, title, body, hash: woHash(pb.projectId, title, body), signedBy: pb.userId, signedAt: now, playbookId: pb.id };
  hive.db.insert(workOrders).values(wo).run();
  const row = hive.db.select().from(workOrders).where(and(eq(workOrders.id, id), eq(workOrders.version, 1))).get()!;
  const runId = hive.engine.create(pb.userId, row, { bridgeId: m.bridgeId, folderId: m.folderId }, 'work', { playbook: { id: pb.id, how, values } });
  hive.db.update(playbooks).set({ lastRunId: runId }).where(eq(playbooks.id, pb.id)).run();
  return { workOrderId: id, runId };
}

/** Called on every engine tick: starts Playbooks whose time came. One run at a time per Playbook. */
export function schedulePlaybooks(hive: Hive, now = Date.now()) {
  if (runsPaused(hive)) return; // break-glass: schedules wait; due ones run once after resume
  const due = hive.db.select().from(playbooks).where(and(eq(playbooks.enabled, true), isNotNull(playbooks.signedAt), isNotNull(playbooks.nextRunAt), lte(playbooks.nextRunAt, now))).all();
  for (const pb of due) {
    const next = pb.schedule ? nextRun(pb.schedule, now) : null;
    hive.db.update(playbooks).set({ nextRunAt: next }).where(eq(playbooks.id, pb.id)).run();
    const p = hive.db.select().from(projects).where(eq(projects.id, pb.projectId)).get();
    if (!p) continue;
    const last = pb.lastRunId ? hive.engine.get(pb.lastRunId) : null;
    if (last && ['running', 'waiting', 'paused'].includes(last.state) && activeRuns(hive, last.workOrderId).length) {
      addDossier(hive, pb.projectId, 'playbook', `Playbook "${pb.name}" skipped its ${new Date(now).toISOString().slice(0, 16)} run: the last one is still going.`);
      continue;
    }
    try { launch(hive, pb, pb.scheduleVars ?? {}, 'schedule'); }
    catch (e) {
      hive.engine.inbox.notify(pb.userId, `Playbook “${pb.name}” didn't start`, { projectId: pb.projectId, topic: 'playbook', body: (e as Error).message });
    }
  }
}
