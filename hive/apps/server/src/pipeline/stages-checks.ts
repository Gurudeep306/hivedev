import { addDossier } from '../routes/projects.js';
import { copilotFix, isCloud } from './copilot.js';
import { coverageFrom, MANIFEST, parseDiff, secretScan, testGuard, type SecretHit } from './checks.js';
import { worktreeOf, type Ctx, type Engine, type Outcome } from './engine.js';
import * as P from './prompts.js';

type Check = Awaited<ReturnType<Ctx['gh']['checks']>>[number];
const OK = new Set(['success', 'neutral', 'skipped']);
const list = (s: SecretHit[]) => s.map((x) => `- ${x.kind} in ${x.file}${x.line ? `:${x.line}` : ''}`).join('\n');

/**
 * Before every push: no secret may leave the laptop. The whole branch history is scanned,
 * not just the final diff, because a key committed and then deleted is still in git.
 */
export async function secretGate(e: Engine, c: Ctx): Promise<Outcome | null> {
  const wt = worktreeOf(c.run.id);
  const a = e.answer(c, 'secret');
  if (a) {
    e.clearAsked(c, 'secret');
    if (a.answer !== 'checked') return { fail: 'Stopped: a possible secret was in the change.' };
  }
  const hist = await e.bridge<{ diff: string }>(c, 'git.diff', { name: wt, base: c.memo.base, history: true });
  const found = secretScan(parseDiff(hist.diff));
  if (!found.length) { e.memo(c, { secrets: [] }); return null; }
  const net = secretScan(parseDiff((await e.bridge<{ diff: string }>(c, 'git.diff', { name: wt, base: c.memo.base })).diff));
  if (net.length) {
    e.memo(c, { secrets: net });
    e.evidence(c, 'secrets', { found: net.length, items: net, blocked: true });
    const tries = c.memo.secretFixes ?? 0;
    if (tries < 2 && !a) {
      const over = e.overBudget(c); if (over) return over;
      e.memo(c, { secretFixes: tries + 1 });
      const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: wt, label: 'Master removes a possible secret',
        text: P.reworkPrompt(`Hive found what looks like a secret in your change and will not push it:\n${list(net)}\nRemove it. Read the value from configuration or an environment variable instead, and never commit the real value.`) });
      e.memo(c, { lastFixText: r.text.slice(-20_000) });
      return { next: 'evidence', note: 'Possible secret: sent back to the Master' };
    }
    return e.ask(c, 'secret', { title: `“${c.run.title}”: a possible secret is still in the change`, body: `Hive won't push this:\n${list(net)}\n\nRemove it in the run's worktree on your laptop (${wt}), then check again.`,
      options: [{ id: 'checked', label: 'I removed it, check again', tone: 'primary' }, { id: 'cancel', label: 'Cancel the run', tone: 'danger' }] });
  }
  // Gone from the final code but still in an earlier commit: fold the branch into one commit.
  const head = (await e.bridge<{ head: string }>(c, 'git.squash', { name: wt, base: c.memo.base, message: `${c.run.title}\n\nSquashed by Hive: an earlier commit on this branch held a possible secret.` })).head;
  e.memo(c, { secrets: [], squashed: true });
  e.evidence(c, 'secrets', { found: found.length, items: found, squashed: true, head });
  return null;
}

/** Waits for CI on the pushed commit, and sends failures back to the Master (up to 3 rounds, then asks you). */
async function ci(e: Engine, c: Ctx): Promise<Outcome> {
  const sha = c.run.headSha;
  if (!sha) return { next: 'push', note: 'Nothing pushed yet' };
  const rounds = c.memo.ciRounds ?? 0;
  const a = e.answer(c, 'ci');
  if (a) {
    e.clearAsked(c, 'ci');
    if (a.answer === 'more') e.memo(c, { ciLimit: (c.memo.ciLimit ?? 3) + 3 });
    else if (a.answer === 'skip') { e.memo(c, { ci: { checks: [], rounds, skipped: true } }); return { next: 'guard', note: 'Continued without CI, as you chose' }; }
    else if (a.answer !== 'wait') return { fail: 'Stopped at CI, as you chose.' };
    else e.memo(c, { ciSince: Date.now() });
  }
  const checks = await c.gh.checks(sha);
  const brief = (x: Check) => ({ name: x.name, conclusion: x.conclusion, url: x.url, title: x.title, summary: x.summary?.slice(0, 500) ?? null });
  if (!checks.length) {
    if (Date.now() - (c.memo.ciSince ?? 0) < e.timing.ciGraceMs) return { wait: 'Waiting for CI to start…', pollMs: e.timing.ciPollMs };
    if (c.project.rules.ciRequired) {
      return e.ask(c, 'ci', { title: `“${c.run.title}”: no CI ran`, body: `This project requires CI, but no checks were reported on ${sha.slice(0, 7)} after ${Math.round(e.timing.ciGraceMs / 60_000)} minutes. Is a workflow set up for pull requests and hive/ branches?`,
        options: [{ id: 'wait', label: 'Wait again', tone: 'primary' }, { id: 'skip', label: 'Continue without CI' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] });
    }
    e.memo(c, { ci: { checks: [], rounds } });
    e.evidence(c, 'ci', { checks: [], rounds, none: true });
    return { next: 'guard', note: 'No CI on this repository' };
  }
  const pending = checks.filter((x) => x.status !== 'completed');
  if (pending.length) {
    e.memo(c, { ci: { checks: checks.map(brief), rounds } });
    return { wait: `CI is running: ${checks.length - pending.length} of ${checks.length} checks done.`, pollMs: e.timing.ciPollMs };
  }
  const failed = checks.filter((x) => !OK.has(x.conclusion ?? ''));
  e.memo(c, { ci: { checks: checks.map(brief), rounds } });
  e.evidence(c, 'ci', { sha, rounds, checks: checks.map((x) => ({ name: x.name, conclusion: x.conclusion, url: x.url })) });
  if (!failed.length) return { next: 'guard', note: rounds ? `CI passed after ${rounds} fix round${rounds === 1 ? '' : 's'}` : 'CI passed' };

  if (rounds >= (c.memo.ciLimit ?? 3)) {
    return e.ask(c, 'ci', { title: `“${c.run.title}”: CI still fails after ${rounds} fix rounds`, body: failed.map((x) => `- ${x.name}: ${x.title ?? x.conclusion}`).join('\n'),
      options: [{ id: 'more', label: 'Let the Master try 3 more times', tone: 'primary' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] });
  }
  const over = e.overBudget(c); if (over) return over;
  const parts: string[] = [];
  for (const f of failed.slice(0, 6)) {
    let notes = '';
    if (f.kind === 'check' && f.annotations) {
      try { notes = (await c.gh.annotations(f.id)).map((n) => `  ${n.path}:${n.line} ${n.message}`).join('\n'); } catch { /* annotations are a bonus */ }
    }
    parts.push([`## ${f.name} (${f.conclusion})`, f.title ?? '', (f.summary ?? '').slice(0, 4000), (f.text ?? '').slice(0, 4000), notes, f.url ? `Log: ${f.url}` : ''].filter(Boolean).join('\n'));
  }
  e.memo(c, { ciRounds: rounds + 1 });
  if (isCloud(c)) return copilotFix(e, c, P.ciFixPrompt(parts.join('\n\n')), `Copilot fixes CI (round ${rounds + 1})`);
  const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: worktreeOf(c.run.id), label: `Master fixes CI (round ${rounds + 1})`, text: P.ciFixPrompt(parts.join('\n\n')) });
  e.memo(c, { lastFixText: r.text.slice(-20_000), decisionsSaved: false });
  return { next: 'evidence', note: `CI failed: ${failed.map((x) => x.name).join(', ')}. Sent to the Master.` };
}

/** Test guard and dependency check, on the final diff after CI. Tests may never quietly get weaker. */
async function guard(e: Engine, c: Ctx): Promise<Outcome> {
  const wt = worktreeOf(c.run.id);
  const d = await runDiff(e, c);
  const files = parseDiff(d.diff);
  // Copilot's code is already on GitHub: a possible secret there blocks the merge, and must be rotated.
  if (isCloud(c)) { const s = await cloudSecrets(e, c, files); if (s) return s; }
  const coverage = coverageFrom((c.memo.ci?.checks ?? []).flatMap((x: { title?: string; summary?: string }) => [x.title, x.summary]));
  const hits = testGuard(files, { floor: c.project.rules.coverageFloor, found: coverage });

  let deps: { note: string; available: boolean; changes: { name: string; change: string; version: string; vulnerabilities: { severity: string; id: string; summary: string }[] }[] };
  try {
    const changes = await c.gh.dependencyChanges(c.memo.base, c.run.headSha!);
    const vulns = changes.reduce((n, x) => n + (x.change === 'added' ? x.vulnerabilities.length : 0), 0);
    deps = { available: true, changes, note: changes.length ? `${changes.length} dependency change${changes.length === 1 ? '' : 's'}${vulns ? `, ${vulns} known vulnerabilit${vulns === 1 ? 'y' : 'ies'} added` : ', no known vulnerabilities'}.` : 'No dependency changes.' };
  } catch {
    const touched = files.filter((f) => MANIFEST.test(f.path)).map((f) => f.path);
    deps = { available: false, changes: touched.map((p) => ({ name: p, change: 'changed', version: '', vulnerabilities: [] })), note: touched.length ? 'GitHub’s dependency review isn’t on for this repository, so Hive can only list the changed manifest files:' : 'No manifest or lock files changed.' };
  }
  const lines = files.reduce((n, f) => n + f.added.length + f.removed.length, 0);
  const vulnHigh = deps.changes.filter((x) => x.change === 'added').flatMap((x) => x.vulnerabilities).filter((v) => v.severity === 'high' || v.severity === 'critical');
  const approved = c.memo.guard?.approved && JSON.stringify(c.memo.guard.hits) === JSON.stringify(hits);
  const g = { hits, secrets: c.memo.secrets ?? [], deps, coverage, lines, approved: !!approved, approvedBy: approved ? c.memo.guard.approvedBy : null };
  e.memo(c, { guard: g });
  e.evidence(c, 'guard', { hits: hits.length, coverage, deps: deps.changes.length, vulnerabilities: vulnHigh.length, lines });

  if ((!hits.length && !vulnHigh.length) || approved) return { next: 'review' };
  const a = e.answer(c, 'guard');
  if (!a) {
    const body = [...hits.map((h) => `- ${h.detail}${h.file ? ` (${h.file})` : ''}`), ...vulnHigh.map((v) => `- ${v.severity} vulnerability ${v.id}: ${v.summary}`)].join('\n');
    return e.ask(c, 'guard', { kind: 'review', title: `“${c.run.title}”: the test guard needs you`, body: `${body}\n\nTests that get weaker need a person to say yes.`,
      options: [{ id: 'approve', label: 'Allow these changes' }, { id: 'undo', label: 'Ask the Master to undo them', tone: 'primary' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] });
  }
  e.clearAsked(c, 'guard');
  if (a.answer === 'approve') {
    e.memo(c, { guard: { ...g, approved: true, approvedBy: c.run.userId } });
    addDossier(e.hive, c.project.id, 'guard', `Test guard on run "${c.run.title}" approved: ${hits.map((h) => h.detail).join('; ') || 'vulnerable dependency'}${a.note ? ` (${a.note})` : ''}`, { runId: c.run.id });
    return { next: 'review', note: 'Test changes approved by you' };
  }
  if (a.answer !== 'undo') return { fail: 'Stopped at the test guard, as you chose.' };
  const over = e.overBudget(c); if (over) return over;
  const undo = `Hive's test guard found changes that make tests weaker:\n${hits.map((h) => `- ${h.detail}${h.file ? ` (${h.file})` : ''}`).join('\n')}${vulnHigh.length ? `\nAnd vulnerable dependencies: ${vulnHigh.map((v) => v.id).join(', ')}` : ''}\nUndo these: keep every test running and every assertion, and fix the code instead.${a.note ? `\nYour reviewer adds: ${a.note}` : ''}`;
  if (isCloud(c)) return copilotFix(e, c, undo, 'Copilot undoes weakened tests');
  const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: wt, label: 'Master undoes weakened tests',
    text: P.reworkPrompt(`Hive's test guard found changes that make tests weaker:\n${hits.map((h) => `- ${h.detail}${h.file ? ` (${h.file})` : ''}`).join('\n')}${vulnHigh.length ? `\nAnd vulnerable dependencies: ${vulnHigh.map((v) => v.id).join(', ')}` : ''}\nUndo these: keep every test running and every assertion, and fix the code instead.${a.note ? `\nYour reviewer adds: ${a.note}` : ''}`) });
  e.memo(c, { lastFixText: r.text.slice(-20_000), decisionsSaved: false });
  return { next: 'evidence', note: 'Test guard: sent back to the Master' };
}

/** The change's diff: from the run's worktree on your Bridge, or from GitHub for runs Copilot did there. */
export async function runDiff(e: Engine, c: Ctx): Promise<{ diff: string; truncated: boolean }> {
  if (isCloud(c)) return c.gh.compareDiff(c.memo.base, c.run.headSha!);
  return e.bridge<{ diff: string; truncated: boolean }>(c, 'git.diff', { name: worktreeOf(c.run.id), base: c.memo.base });
}

/** Secrets in a pull request that is already on GitHub: Copilot removes them, and you rotate them. Never merged while there. */
async function cloudSecrets(e: Engine, c: Ctx, files: ReturnType<typeof parseDiff>): Promise<Outcome | null> {
  const a = e.answer(c, 'secret');
  if (a) { e.clearAsked(c, 'secret'); if (a.answer === 'cancel') return { fail: 'Stopped: a possible secret was in Copilot’s pull request. Rotate it.' }; }
  const found = secretScan(files);
  if (!found.length) { e.memo(c, { secrets: [] }); return null; }
  e.memo(c, { secrets: found, rotate: [...new Set([...(c.memo.rotate ?? []), ...found.map((f) => `${f.file}:${f.line}`)])] });
  e.evidence(c, 'secrets', { found: found.length, items: found, blocked: true, onGitHub: true });
  if (a?.answer === 'fix' || (!a && (c.memo.secretFixes ?? 0) < 1)) {
    e.memo(c, { secretFixes: (c.memo.secretFixes ?? 0) + 1 });
    return copilotFix(e, c, `Hive found what looks like a secret in this pull request:\n${list(found)}\nRemove it. Read the value from configuration or an environment variable instead, and never commit the real value.`, 'Copilot removes a possible secret');
  }
  return e.ask(c, 'secret', { title: `“${c.run.title}”: a possible secret is in Copilot’s pull request`, body: `It's already on GitHub, so rotate it now, even after it's removed:\n${list(found)}\n\nHive won't merge while it's there.`,
    options: [{ id: 'fix', label: 'Ask Copilot to remove it again', tone: 'primary' }, { id: 'cancel', label: 'Stop the run', tone: 'danger' }] });
}

export function registerCheckStages(e: Engine) {
  e.stages.set('ci', ci);
  e.stages.set('guard', guard);
}
