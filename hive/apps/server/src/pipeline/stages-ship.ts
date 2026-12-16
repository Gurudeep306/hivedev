import { and, asc, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { bridgeAgents, decisions, keyringEntries, ledger, receipts, runSteps } from '../db/schema.js';
import { GitHubError } from '../github/client.js';
import { PROVIDER_FOR } from '../bridge/membership.js';
import { provider } from '../providers/catalog.js';
import { addDossier } from '../routes/projects.js';
import { readiness } from './checks.js';
import { worktreeOf, type Ctx, type Engine, type Outcome, type Run } from './engine.js';
import { TurnError } from './turns.js';
import { agentName, apiAgent, apiEntryOf, familyOf } from './names.js';
import { apiNotAllowed, entryById } from './api-agent.js';
import * as P from './prompts.js';
import { copilotFix, isCloud } from './copilot.js';
import { runDiff } from './stages-checks.js';

type Finding = { severity: 'high' | 'medium' | 'low'; file: string; line: number; message: string };
const SEV = new Set(['high', 'medium', 'low']);

/**
 * The reviewer is from a different family than the Master (a Claude Master is reviewed by Codex, and so on),
 * on the same Bridge, from a membership you allowed for this Work Order. It reads; it can't change anything.
 */
export function pickReviewer(e: Engine, c: Ctx): { agentId: string; name: string; api: boolean } | null {
  const masterEntry = apiEntryOf(c.run.masterAgent);
  const masterFamily = familyOf(masterEntry ? entryById(e.hive, masterEntry)?.provider : PROVIDER_FOR[c.run.masterAgent ?? ''] ?? c.run.masterAgent);
  const entries = e.hive.db.select().from(keyringEntries).where(and(eq(keyringEntries.userId, c.run.userId), eq(keyringEntries.enabled, true))).orderBy(asc(keyringEntries.position)).all()
    .filter((k) => familyOf(k.provider) !== masterFamily && c.body.allowedProviders.includes(k.provider));
  const agents = c.run.bridgeId ? e.hive.db.select().from(bridgeAgents).where(eq(bridgeAgents.bridgeId, c.run.bridgeId)).all() : [];
  const tried = new Set<string>(c.memo.reviewersTried ?? []);
  // 1. A membership agent of another family on your Bridge.
  for (const k of entries) {
    const a = agents.find((x) => PROVIDER_FOR[x.agentId] === k.provider && x.installed && x.signedIn === 'yes' && !tried.has(x.agentId));
    if (a) return { agentId: a.agentId, name: agentName(e.hive, a.agentId, c.run.bridgeId) ?? a.name, api: false };
  }
  // 2. Otherwise an API source you allowed, with a model set: it sees only the diff and the Work Order.
  for (const k of entries) {
    const id = apiAgent(k.id);
    if (tried.has(id) || provider(k.provider)?.auth === 'bridge') continue;
    if (apiNotAllowed(e.hive, k, 'review', c.body.budget.maxPaidInr)) continue;
    return { agentId: id, name: agentName(e.hive, id) ?? k.label, api: true };
  }
  return null;
}

function findingsOf(x: unknown): Finding[] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 50).flatMap((f) => {
    if (!f || typeof f !== 'object') return [];
    const o = f as Record<string, unknown>;
    const severity = String(o.severity ?? 'low').toLowerCase();
    return [{ severity: (SEV.has(severity) ? severity : 'low') as Finding['severity'], file: String(o.file ?? '').slice(0, 300), line: Math.max(0, Math.floor(Number(o.line) || 0)), message: String(o.message ?? '').slice(0, 1000) }];
  }).filter((f) => f.message);
}

/** Independent review, then merge-readiness from facts. High findings go back to the Master once. */
async function review(e: Engine, c: Ctx): Promise<Outcome> {
  const cloud = isCloud(c);
  // Copilot's code isn't on your laptop: a Bridge reviewer reads the diff in a read-only session on your clone.
  const wt = cloud ? '' : worktreeOf(c.run.id);
  const d = await runDiff(e, c);
  let rv: { reviewer: string | null; reviewerName: string | null; summary: string; findings: Finding[]; sha: string | null } = {
    reviewer: null, reviewerName: null, findings: [], sha: c.run.headSha,
    summary: 'No agent or API source from another family that you allowed could review this, so nobody reviewed it independently. A person has to review it before it merges.',
  };
  for (let who = pickReviewer(e, c); who; who = pickReviewer(e, c)) {
    const over = e.overBudget(c); if (over) return over;
    try {
      const r = await e.turn(c, { agentId: who.agentId, worktree: wt, readOnly: true, label: `${who.name} reviews`, text: P.reviewPrompt(c.wo.title, c.body, d.diff, d.truncated, !who.api && !cloud), tools: !who.api, role: 'review' });
      const j = P.readJson<{ summary?: string; findings?: unknown }>(r.text);
      rv = { reviewer: who.agentId, reviewerName: agentName(e.hive, who.agentId, c.run.bridgeId) ?? who.name, sha: c.run.headSha, summary: j?.summary ? String(j.summary).slice(0, 2000) : `The reviewer's reply wasn't in the expected form: ${r.text.slice(0, 600)}`, findings: findingsOf(j?.findings) };
      break;
    } catch (err) {
      if (err instanceof TurnError && err.kind === 'offline') throw err;
      // Out of its limit or broken: try the next reviewer, never the Master.
      e.memo(c, { reviewersTried: [...(c.memo.reviewersTried ?? []), who.agentId] });
      e.event(c.run.id, c.run.userId, 'error', { message: `Reviewer ${who.name} couldn't review: ${(err as Error).message.slice(0, 200)}` });
    }
  }
  e.memo(c, { review: rv, reviewersTried: [] });
  e.evidence(c, 'review', { reviewer: rv.reviewer, findings: rv.findings.length, high: rv.findings.filter((f) => f.severity === 'high').length });

  const high = rv.findings.filter((f) => f.severity === 'high');
  if (high.length && (c.memo.reviewRounds ?? 0) < 1) {
    const over = e.overBudget(c); if (over) return over;
    e.memo(c, { reviewRounds: (c.memo.reviewRounds ?? 0) + 1 });
    const note = high.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}`).join('\n');
    if (cloud) return copilotFix(e, c, P.changesPrompt(note), 'Copilot addresses the review');
    const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: wt, label: 'Master addresses the review',
      text: P.changesPrompt(high.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}`).join('\n')) });
    e.memo(c, { lastFixText: r.text.slice(-20_000), decisionsSaved: false });
    return { next: 'evidence', note: `${high.length} high-severity finding${high.length === 1 ? '' : 's'}: sent to the Master` };
  }
  const g = c.memo.guard ?? { hits: [], approved: false, deps: { changes: [] }, lines: 0 };
  const ci = c.memo.ci;
  const ciOk = !ci || ci.skipped || !ci.checks.length ? null : ci.checks.every((x: { conclusion: string | null }) => ['success', 'neutral', 'skipped'].includes(x.conclusion ?? ''));
  const vulns = (g.deps?.changes ?? []).filter((x: { change: string }) => x.change === 'added').reduce((n: number, x: { vulnerabilities: unknown[] }) => n + x.vulnerabilities.length, 0);
  const score = readiness({ ciOk, guardHits: g.hits.length, guardApproved: !!g.approved, secrets: (c.memo.secrets ?? []).length, findings: rv.findings, reviewed: !!rv.reviewer, lines: g.lines, vulns });
  e.memo(c, { readiness: score });
  return { next: 'pr' };
}

function prBody(e: Engine, c: Ctx) {
  const ev = (k: string) => c.memo[k];
  const rv = ev('review'), g = ev('guard'), ci = ev('ci'), rd = ev('readiness');
  const decs = e.hive.db.select().from(decisions).where(and(eq(decisions.projectId, c.project.id), eq(decisions.runId, c.run.id))).all();
  return [
    c.body.goal, '',
    c.body.acceptance.length ? `**Acceptance**\n${c.body.acceptance.map((a) => `- [ ] ${a}`).join('\n')}\n` : '',
    '### Evidence',
    `- **CI:** ${!ci || !ci.checks.length ? 'none reported' : ci.checks.map((x: { name: string; conclusion: string | null }) => `${x.name} ${x.conclusion ?? 'running'}`).join(', ')}${ci?.rounds ? ` (after ${ci.rounds} fix round${ci.rounds === 1 ? '' : 's'})` : ''}`,
    `- **Test guard:** ${!g?.hits.length ? 'clean' : `${g.hits.length} change${g.hits.length === 1 ? '' : 's'} to tests${g.approved ? ', approved by the author' : ''}`}`,
    `- **Secrets:** ${(ev('secrets') ?? []).length ? 'found' : 'none found'}${ev('squashed') ? ' (an earlier commit held one; the branch was squashed before pushing)' : ''}`,
    `- **Dependencies:** ${g?.deps?.note ?? '—'}`,
    `- **Review:** ${rv?.reviewerName ? `${rv.reviewerName}: ${rv.summary}` : rv?.summary ?? '—'}`,
    ...(rv?.findings ?? []).map((f: Finding) => `  - ${f.severity}: \`${f.file}${f.line ? `:${f.line}` : ''}\` ${f.message}`),
    rd ? `- **Merge-readiness:** ${rd.score}/100` : '',
    decs.length ? `\n### Decisions\n${decs.map((x) => `- D-${x.number} ${x.title}${x.body ? `: ${x.body}` : ''}`).join('\n')}` : '',
    '', `<sub>Built by Hive from Work Order v${c.wo.version} (${c.wo.hash.slice(0, 12)}), signed ${c.wo.signedAt ? new Date(c.wo.signedAt).toISOString().slice(0, 10) : ''}. Master: ${agentName(e.hive, c.run.masterAgent, c.run.bridgeId)}.</sub>`,
  ].filter((x) => x !== '').join('\n');
}

/** Opens (or refreshes) the pull request with the Work Order and its evidence. */
async function pr(e: Engine, c: Ctx): Promise<Outcome> {
  const body = prBody(e, c);
  if (!c.run.prNumber) {
    const p = await c.gh.createPull({ title: c.run.title, head: c.run.branch, base: c.project.defaultBranch, body });
    e.update(c.run.id, { prNumber: Number(p.number) });
    c.run.prNumber = Number(p.number);
    e.memo(c, { prUrl: String(p.html_url ?? '') });
    addDossier(e.hive, c.project.id, 'pr', `Run "${c.run.title}" opened pull request #${p.number}.`, { runId: c.run.id });
  } else if (isCloud(c)) {
    // Copilot's own description stays; Hive adds its evidence as a comment, once per head.
    if (c.memo.evidenceCommentFor !== c.run.headSha) { await c.gh.comment(c.run.prNumber, body); e.memo(c, { evidenceCommentFor: c.run.headSha }); }
  } else await c.gh.updatePull(c.run.prNumber, { body });
  e.evidence(c, 'pr', { number: c.run.prNumber, url: c.memo.prUrl, sha: c.run.headSha });
  return { next: 'merge' };
}

/** Holds for you in the Review Deck, or merges itself when the project's auto rule allows it. */
async function merge(e: Engine, c: Ctx): Promise<Outcome> {
  const n = c.run.prNumber!;
  const rules = c.project.rules;
  const rd = c.memo.readiness ?? { score: 0 };
  const lines = c.memo.guard?.lines ?? 0;
  const high = (c.memo.review?.findings ?? []).some((f: Finding) => f.severity === 'high');
  const a = e.answer(c, 'merge');
  let go = false;
  if (a) {
    e.clearAsked(c, 'merge');
    if (a.answer === 'merge') go = true;
    else if (a.answer === 'changes') {
      const over = e.overBudget(c); if (over) return over;
      if (isCloud(c)) { e.memo(c, { review: null, readiness: null, reviewRounds: 0 }); return copilotFix(e, c, P.changesPrompt(a.note || 'Please improve this change.'), 'Copilot makes the requested changes'); }
      const r = await e.turn(c, { agentId: c.run.masterAgent!, worktree: worktreeOf(c.run.id), label: 'Master makes the requested changes', text: P.changesPrompt(a.note || 'Please improve this change.') });
      e.memo(c, { lastFixText: r.text.slice(-20_000), decisionsSaved: false, review: null, readiness: null, reviewRounds: 0 });
      return { next: 'evidence', note: 'You asked for changes' };
    } else {
      await c.gh.updatePull(n, { state: 'closed' });
      await c.gh.comment(n, `Closed from Hive without merging.${a.note ? `\n\n> ${a.note}` : ''}`).catch(() => undefined);
      return { fail: 'You closed the pull request without merging.' };
    }
  } else if (rules.merge.mode === 'auto' && c.memo.review?.reviewer && rd.score >= 80 && !high && lines <= rules.merge.maxLines) go = true;

  if (!go) {
    return e.ask(c, 'merge', { kind: 'review', title: `Review “${c.run.title}”`, body: `Pull request #${n} · merge-readiness ${rd.score}/100.${c.memo.mergeBlocked ? `\nGitHub refused the last merge: ${c.memo.mergeBlocked}` : ''}`,
      options: [{ id: 'merge', label: 'Merge', tone: 'primary' }, { id: 'changes', label: 'Ask for changes' }, { id: 'close', label: 'Close without merging', tone: 'danger' }], ref: { prNumber: n } });
  }
  const pull = await c.gh.getPull(n);
  let sha: string;
  if (pull.merged) sha = String(pull.merge_commit_sha);
  else {
    if (pull.head?.sha && pull.head.sha !== c.run.headSha) return { pause: `Someone pushed to ${c.run.branch} outside Hive. Hive only merges what it checked: look at the pull request, then resume to check again.` };
    try {
      sha = String((await c.gh.merge(n, c.run.headSha!, rules.mergeMethod, `${c.run.title} (#${n})`)).sha);
    } catch (err) {
      if (!(err instanceof GitHubError) || ![405, 409, 422].includes(err.httpStatus)) throw err;
      e.memo(c, { mergeBlocked: err.message.slice(0, 300) });
      return e.ask(c, 'merge', { kind: 'review', title: `GitHub didn't merge “${c.run.title}”`, body: `${err.message.slice(0, 300)}\nFix it on GitHub (a required review or check, for example), then try again.`,
        options: [{ id: 'merge', label: 'Try the merge again', tone: 'primary' }, { id: 'changes', label: 'Ask for changes' }, { id: 'close', label: 'Close without merging', tone: 'danger' }], ref: { prNumber: n } });
    }
  }
  e.update(c.run.id, { mergeSha: sha });
  c.run.mergeSha = sha;
  e.memo(c, { mergedBy: a ? 'you' : 'auto', mergeBlocked: null, deploySince: Date.now(), health: { ok: 0, fail: 0, streak: 0 } });
  e.evidence(c, 'merge', { number: n, sha, by: a ? 'you' : 'the auto rule', method: rules.mergeMethod });
  addDossier(e.hive, c.project.id, 'merge', `Run "${c.run.title}" merged pull request #${n} (${sha.slice(0, 7)})${a ? '' : ' by the auto rule'}.`, { runId: c.run.id });
  return { next: 'deploy' };
}

async function probe(hive: Hive, url: string) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 10_000);
  try { const r = await hive.fetch(url, { signal: ac.signal, redirect: 'manual' }); return r.status >= 200 && r.status < 400; }
  catch { return false; } finally { clearTimeout(t); }
}

/** Watches the project's health URL after the merge. Three failures in a row open a revert. */
async function deploy(e: Engine, c: Ctx): Promise<Outcome> {
  const url = c.project.rules.healthUrl;
  if (!url) return { done: `Merged as #${c.run.prNumber}.` };
  const a = e.answer(c, 'deploy');
  if (a) {
    e.clearAsked(c, 'deploy');
    const rp = c.memo.revertPr;
    if (a.answer === 'revert' && rp) {
      try { await c.gh.merge(rp.number, rp.sha, c.project.rules.mergeMethod, `Revert “${c.run.title}” (#${rp.number})`); }
      catch (err) { return { pause: `GitHub didn't merge the revert #${rp.number}: ${(err as Error).message.slice(0, 200)}. Merge it on GitHub.` }; }
      addDossier(e.hive, c.project.id, 'revert', `Run "${c.run.title}" was reverted (#${rp.number}) after its health check failed.`, { runId: c.run.id });
      return { fail: `Reverted by #${rp.number} after the health check failed.` };
    }
    return { done: `Merged as #${c.run.prNumber}. The health check failed; you kept it.` };
  }
  if (c.memo.revertPr) return { pause: 'Waiting for your decision on the revert.' };
  const h = { ...(c.memo.health ?? { ok: 0, fail: 0, streak: 0 }) };
  if (await probe(e.hive, url)) { h.ok++; h.streak = 0; } else { h.fail++; h.streak++; }
  e.memo(c, { health: h });
  if (h.streak >= 3) {
    e.evidence(c, 'health', { url, ...h, healthy: false });
    const why = `${url} failed 3 checks in a row after #${c.run.prNumber} merged. This reverts ${c.run.mergeSha}.\n\n<sub>Opened by Hive's deploy watch.</sub>`;
    let p: { number: number; html_url?: string }, sha: string;
    if (c.run.bridgeId && e.hive.bridges.isOnline(c.run.bridgeId)) {
      const tok = (await c.gh.token()).token;
      const name = `revert-${c.run.id.slice(-8)}`;
      const w = await e.bridge<{ branch: string }>(c, 'worktree.add', { name, remote: c.gh.remote(), ref: c.project.defaultBranch, token: tok }, 300_000);
      await e.bridge(c, 'git.revert', { name, sha: c.run.mergeSha });
      sha = (await e.bridge<{ head: string }>(c, 'git.push', { name, remote: c.gh.remote(), branch: w.branch, token: tok }, 300_000)).head;
      p = await c.gh.createPull({ title: `Revert “${c.run.title}”`, head: w.branch, base: c.project.defaultBranch, body: why });
    } else {
      // Your Bridge isn't there: GitHub's own revert.
      const pull = await c.gh.getPull(c.run.prNumber!);
      const r = await c.gh.revertPull(String(pull.node_id), `Revert “${c.run.title}”`, why);
      p = { number: r.number, html_url: r.url };
      sha = r.sha || String((await c.gh.getPull(r.number)).head?.sha ?? '');
    }
    e.memo(c, { revertPr: { number: Number(p.number), url: String(p.html_url ?? ''), sha } });
    e.evidence(c, 'revert', { number: Number(p.number), sha });
    return e.ask(c, 'deploy', { title: `“${c.run.title}” broke the health check`, body: `${url} failed 3 checks in a row after the merge. Hive opened revert #${p.number}.`,
      options: [{ id: 'revert', label: 'Merge the revert', tone: 'danger' }, { id: 'keep', label: 'Keep the change' }] });
  }
  if (Date.now() - (c.memo.deploySince ?? Date.now()) >= e.timing.deployForMs) {
    e.evidence(c, 'health', { url, ...h, healthy: true });
    return { done: `Merged as #${c.run.prNumber}, and healthy for ${Math.round(e.timing.deployForMs / 60_000)} minutes.` };
  }
  return { wait: `Watching ${url}: ${h.ok} good check${h.ok === 1 ? '' : 's'} so far.`, pollMs: e.timing.deployEveryMs };
}

/** A receipt for every run that ends: time per stage, agent turns, and what it cost from the ledger. */
export function writeReceipt(hive: Hive, r: Run) {
  const steps = hive.db.select().from(runSteps).where(eq(runSteps.runId, r.id)).all();
  const stages: Record<string, number> = {};
  for (const s of steps) stages[s.stage] = (stages[s.stage] ?? 0) + Math.round(((s.endedAt ?? Date.now()) - s.startedAt) / 1000);
  const rows = hive.db.select().from(ledger).where(eq(ledger.runId, r.id)).all();
  const by = new Map<string, typeof rows>();
  for (const x of rows) by.set(x.provider, [...(by.get(x.provider) ?? []), x]);
  const sources = [...by].map(([p, xs]) => {
    const usd = xs.reduce((n, x) => n + (x.costUsd ?? 0), 0);
    const est = xs.some((x) => x.costEstimated);
    const tokens = xs.reduce((n, x) => n + x.tokensIn + x.tokensOut, 0);
    return { name: provider(p)?.name ?? p, cost: usd > 0 ? `${est ? '~' : ''}$${usd.toFixed(2)}` : 'Included in your membership', usage: `${xs.length} turn${xs.length === 1 ? '' : 's'}${tokens ? ` · ${est ? '~' : ''}${tokens.toLocaleString('en-IN')} tokens` : ''}` };
  });
  const tin = rows.reduce((n, x) => n + x.tokensIn, 0), cached = rows.reduce((n, x) => n + x.tokensCached, 0);
  const body = {
    result: r.state === 'done' ? 'Done' : r.state === 'cancelled' ? 'Cancelled' : 'Failed', note: r.note,
    minutes: Math.max(0, Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 60_000)), stages, turns: r.turns, sources,
    cacheHitRate: tin ? `${Math.round((cached / tin) * 100)}%` : null,
    pr: typeof r.memo.prUrl === 'string' && r.memo.prUrl ? r.memo.prUrl : null, mergeSha: r.mergeSha,
  };
  hive.db.insert(receipts).values({ runId: r.id, body, at: Date.now() }).onConflictDoUpdate({ target: receipts.runId, set: { body, at: Date.now() } }).run();
  return body;
}

export function registerShipStages(e: Engine) {
  e.stages.set('review', review);
  e.stages.set('pr', pr);
  e.stages.set('merge', merge);
  e.stages.set('deploy', deploy);
  e.finishers.push((r) => {
    const fresh = e.get(r.id);
    const body = writeReceipt(e.hive, { ...(fresh ?? r), state: r.state, note: r.note, endedAt: fresh?.endedAt ?? Date.now() });
    if (r.state === 'done') addDossier(e.hive, r.projectId, 'run.done', `Run "${r.title}" finished: ${r.note}`, { runId: r.id });
    if (fresh?.prNumber && r.state === 'done') {
      void e.context(fresh)?.gh.comment(fresh.prNumber, `**Hive receipt** · ${body.minutes} min · ${body.turns} agent turns · ${body.sources.map((s) => `${s.name}: ${s.cost}`).join(' · ') || 'no paid usage'}`).catch(() => undefined);
    }
  });
}
