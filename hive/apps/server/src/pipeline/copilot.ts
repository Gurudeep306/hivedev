// Runs led by Copilot's cloud agent. Hive opens an issue from the signed Work Order and assigns it to Copilot
// (as you, with your own GitHub sign-in, so it counts against your Copilot plan), waits for Copilot's pull request,
// then runs the same checks as any run: CI, the test guard, secrets, an independent review, your merge.
// Fixes go back as "@copilot" comments on the pull request. Nothing runs on your laptop.
import { userToken } from '../github/user.js';
import { HttpError } from '../lib/errors.js';
import type { RunStage } from '../db/schema.js';
import type { Ctx, Engine, Outcome } from './engine.js';
import { agentName, COPILOT_CLOUD } from './names.js';
import * as P from './prompts.js';

export const COPILOT_BOT = 'copilot-swe-agent[bot]';
export const isCloud = (c: Ctx) => c.run.masterAgent === COPILOT_CLOUD;

type CopilotMemo = { issue?: number; issueUrl?: string; pr?: number; startedAt?: number; since?: string | null; settledSha?: string | null; settledAt?: number | null; resume?: RunStage; asks?: number };
const memoOf = (c: Ctx): CopilotMemo => c.memo.copilot ?? {};

/** Your GitHub token, or an Inbox card asking you to connect your account. */
async function tokenOrAsk(e: Engine, c: Ctx): Promise<{ token: string } | { out: Outcome }> {
  const a = e.answer(c, 'github');
  if (a) { e.clearAsked(c, 'github'); if (a.answer === 'stop') return { out: { fail: 'Stopped: Copilot needs your GitHub account connected.' } }; }
  try { return { token: await userToken(e.hive, c.run.userId) }; }
  catch (err) {
    if (!(err instanceof HttpError) || err.code !== 'no_github_user') throw err;
    return { out: e.ask(c, 'github', { title: `“${c.run.title}”: connect your GitHub account for Copilot`, body: `${err.message}\nCopilot’s cloud agent works for people, not apps, so Hive asks it as you.`,
      options: [{ id: 'retry', label: 'I connected it, go on', tone: 'primary' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] }) };
  }
}

function counted(e: Engine, c: Ctx, label: string) {
  e.update(c.run.id, { turns: c.run.turns + 1 });
  c.run.turns += 1;
  e.event(c.run.id, c.run.userId, 'turn', { label, agentId: COPILOT_CLOUD, agentName: agentName(e.hive, COPILOT_CLOUD), readOnly: false });
}

/**
 * While Copilot works. Starts it once (an issue assigned to Copilot), finds its pull request, and waits until
 * the pull request settles: a new head that stays put for a quiet spell and isn't marked [WIP]. Then CI takes over.
 */
export async function copilotWork(e: Engine, c: Ctx): Promise<Outcome> {
  let m = memoOf(c);
  const poll = { pollMs: e.timing.copilotPollMs };
  if (!m.issue) {
    const t = await tokenOrAsk(e, c); if ('out' in t) return t.out;
    const issue = await c.gh.asUser(t.token, 'POST', `/repos/${c.project.repo}/issues`, {
      title: c.run.title, body: P.copilotIssue(c.wo.title, c.body, c.project.rules.ciRequired, `Work Order v${c.wo.version} (${c.wo.hash.slice(0, 12)})`),
      assignees: [COPILOT_BOT], agent_assignment: { target_repo: c.project.repo, base_branch: c.project.defaultBranch, custom_instructions: '', custom_agent: '', model: '' },
    });
    m = { issue: Number(issue.number), issueUrl: String(issue.html_url ?? ''), startedAt: Date.now(), since: null, resume: 'ci' };
    e.memo(c, { copilot: m });
    counted(e, c, 'Copilot cloud agent starts on GitHub');
    e.evidence(c, 'copilot', { issue: m.issue, url: m.issueUrl });
    return { wait: `Copilot is working on issue #${m.issue}.`, ...poll };
  }
  if (!m.pr) {
    const mine = (await c.gh.listPulls('all')).find((p) => /copilot/i.test(String(p.user?.login ?? '')) && new RegExp(`#${m.issue}\\b`).test(String(p.body ?? '')));
    if (!mine) {
      if (Date.now() - (m.startedAt ?? Date.now()) > e.timing.copilotTimeoutMs) return stuck(e, c, `Copilot hasn’t opened a pull request for issue #${m.issue} yet.`);
      return { wait: `Waiting for Copilot’s pull request (issue #${m.issue}).`, ...poll };
    }
    m = { ...m, pr: Number(mine.number) };
    e.memo(c, { copilot: m, prUrl: String(mine.html_url ?? '') });
    e.update(c.run.id, { prNumber: Number(mine.number), branch: String(mine.head?.ref ?? c.run.branch) });
    c.run.prNumber = Number(mine.number);
  }
  const pull = await c.gh.getPull(m.pr!);
  if (pull.state === 'closed' && !pull.merged) return { fail: `Copilot’s pull request #${m.pr} was closed.` };
  const head = String(pull.head?.sha ?? '');
  if (!head || head === m.since) {
    if (Date.now() - (m.settledAt ?? m.startedAt ?? Date.now()) > e.timing.copilotTimeoutMs) return stuck(e, c, `Copilot hasn’t pushed to #${m.pr} since Hive asked.`);
    return { wait: `Waiting for Copilot to push to #${m.pr}.`, ...poll };
  }
  if (head !== m.settledSha) { e.memo(c, { copilot: { ...m, settledSha: head, settledAt: Date.now() } }); return { wait: `Copilot is pushing to #${m.pr}.`, ...poll }; }
  if (Date.now() - (m.settledAt ?? 0) < e.timing.copilotQuietMs || /^\s*\[WIP\]/i.test(String(pull.title ?? ''))) return { wait: `Copilot is still working on #${m.pr}.`, ...poll };
  // Settled: take it from here.
  const { mergeBase } = await c.gh.compareDiff(String(pull.base?.sha ?? c.project.defaultBranch), head);
  e.memo(c, { base: mergeBase, copilot: { ...m, since: head, asks: 0 } });
  e.update(c.run.id, { headSha: head, baseSha: mergeBase, branch: String(pull.head?.ref ?? c.run.branch) });
  c.run.headSha = head;
  e.evidence(c, 'push', { sha: head, branch: pull.head?.ref, by: 'Copilot cloud agent' });
  e.event(c.run.id, c.run.userId, 'text', { text: `Copilot pushed ${head.slice(0, 7)} to #${m.pr}.` });
  return { next: m.resume ?? 'ci', note: `Copilot pushed ${head.slice(0, 7)} to #${m.pr}` };
}

function stuck(e: Engine, c: Ctx, why: string): Outcome {
  const a = e.answer(c, 'copilot');
  if (a) {
    e.clearAsked(c, 'copilot');
    if (a.answer === 'stop') return { fail: `Stopped: ${why}` };
    e.memo(c, { copilot: { ...memoOf(c), startedAt: Date.now(), settledAt: Date.now() } });
    return { wait: 'Waiting longer for Copilot.', pollMs: e.timing.copilotPollMs };
  }
  return e.ask(c, 'copilot', { title: `“${c.run.title}”: Copilot is taking long`, body: why, options: [{ id: 'wait', label: 'Keep waiting', tone: 'primary' }, { id: 'stop', label: 'Stop the run', tone: 'danger' }] });
}

/** Sends a fix back to Copilot as an "@copilot" comment on its pull request (as you), then waits for its next push. */
export async function copilotFix(e: Engine, c: Ctx, text: string, label: string, resume: RunStage = 'ci'): Promise<Outcome> {
  const t = await tokenOrAsk(e, c); if ('out' in t) return t.out;
  const m = memoOf(c);
  await c.gh.asUser(t.token, 'POST', `/repos/${c.project.repo}/issues/${m.pr}/comments`, { body: `@copilot ${text.replace(/^\[hive:[\w-]+\]\s*/, '')}` });
  e.memo(c, { copilot: { ...m, since: c.run.headSha, settledSha: null, settledAt: Date.now(), resume } });
  counted(e, c, label);
  return { next: 'plan', note: `${label}: asked on #${m.pr}` };
}
