import type { WorkOrderBody } from '../db/schema.js';

// Prompts start with a [hive:stage] line: it tells the agent (and the test agent) what Hive expects in this turn.

const wo = (title: string, b: WorkOrderBody, ciRequired: boolean) => [
  `Work Order: ${title}`, '', 'Goal:', b.goal, '',
  b.acceptance.length || ciRequired ? `Acceptance checks:\n${[...b.acceptance, ...(ciRequired ? ['CI passes'] : [])].map((x) => `- ${x}`).join('\n')}` : '',
  b.risks.length ? `Risks to watch:\n${b.risks.map((x) => `- ${x}`).join('\n')}` : '',
].filter(Boolean).join('\n');

export const DECISIONS_HELP = [
  'When you finish, end your reply with a DECISIONS section listing design decisions someone may want to revisit, one per line:',
  'DECISIONS',
  '- <short title>: <why>',
  'Write "DECISIONS" followed by "- none" if there were none.',
].join('\n');

/** The issue Hive opens for Copilot's cloud agent: the signed Work Order, nothing more. */
export function copilotIssue(title: string, b: WorkOrderBody, ciRequired: boolean, woRef: string) {
  return [wo(title, b, ciRequired), '', 'Open a pull request with the change, with tests. Keep the change focused on this goal.', '',
    `<sub>Opened by Hive for ${woRef}. Hive checks CI, the test guard and a review before anything merges, and a person signs off.</sub>`].join('\n');
}

export function specPrompt(repo: string, idea: string) {
  return [`[hive:spec] You are helping write a Work Order for the repository ${repo}.`, 'Read the code you need. Do not change anything.',
    `Idea: ${idea}`, '',
    'Reply with only a JSON object in a ```json block, with these fields:',
    '{"title": "short title", "goal": "what should exist when done, 2-6 sentences", "acceptance": ["checkable statements"], "risks": ["what could go wrong"]}',
  ].join('\n');
}

export function askPrompt(repo: string, question: string) {
  return [`[hive:ask] Someone on the team asks about the repository ${repo}. Read the code you need to answer. Do not change anything.`, '',
    `Question: ${question}`, '', 'Answer in plain words, in a few short paragraphs at most. Name the files you looked at.'].join('\n');
}

export function planPrompt(title: string, b: WorkOrderBody, ciRequired: boolean, workers: { n: number; agentId: string; task: string }[]) {
  return [`[hive:plan] You are the Master for this Work Order. Read the repository; do not change files in this step.`, '', wo(title, b, ciRequired), '',
    workers.length ? `Workers will help in parallel, each on its own branch:\n${workers.map((w) => `- Worker ${w.n} (${w.agentId}): ${w.task}`).join('\n')}\nDon't do their parts yourself.` : '',
    'Reply with your plan as a numbered list of concrete steps.',
  ].filter(Boolean).join('\n');
}

export function buildPrompt(title: string, b: WorkOrderBody, ciRequired: boolean, plan: string, workers: { n: number; agentId: string; task: string }[]) {
  return [`[hive:build] Carry out the plan below. Change the code, run the project's tests, and commit your work with clear commit messages.`,
    'Work only inside this folder. Don\'t push: Hive pushes when you are done.', '', wo(title, b, ciRequired), '', 'Your plan:', plan || '(none written)', '',
    workers.length ? `Workers are doing these parts; leave them to them:\n${workers.map((w) => `- ${w.task}`).join('\n')}\n` : '',
    DECISIONS_HELP,
  ].filter(Boolean).join('\n');
}

export function workerPrompt(title: string, task: string, own: { owns: string[]; mayEdit: string[]; readOnly: string[] }) {
  return [`[hive:worker] You are a worker on the Work Order "${title}". Do only this task: ${task}`,
    own.owns.length ? `You own: ${own.owns.join(', ')}` : '',
    own.mayEdit.length ? `You may also edit (Hive will mention it): ${own.mayEdit.join(', ')}` : '',
    own.readOnly.length ? `Read-only, do not change: ${own.readOnly.join(', ')}` : '',
    'Run the tests that cover your change and commit your work. Don\'t push.',
  ].filter(Boolean).join('\n');
}

export function reworkPrompt(why: string) {
  return `[hive:rework] ${why}\nFix this, run the tests again and commit.`;
}

export function ciFixPrompt(failures: string) {
  return `[hive:fix-ci] CI failed on your pushed commit. Here is what the failing checks reported:\n\n${failures}\n\nFix the cause (don't skip, delete or weaken tests), run the tests and commit.\n\n${DECISIONS_HELP}`;
}

export function conflictPrompt(branch: string, files: string[]) {
  return `[hive:conflict] Merging ${branch} into your branch conflicts in: ${files.join(', ')}.\nRun: git merge ${branch}\nResolve the conflicts so both changes work, run the tests, and commit the merge.`;
}

export function changesPrompt(note: string) {
  return `[hive:changes] The reviewer asked for changes:\n\n${note}\n\nMake them, run the tests and commit.\n\n${DECISIONS_HELP}`;
}

export function reviewPrompt(title: string, b: WorkOrderBody, diff: string, truncated: boolean, canRead = true) {
  return [`[hive:review] Review this change as an independent reviewer. ${canRead ? 'You can read the repository; you can\'t change it.' : 'You see only the diff below and the Work Order.'}`, '', wo(title, b, false), '',
    'Look for bugs, missing tests, security problems and anything that doesn\'t meet the goal. Don\'t comment on style unless it hides a bug.',
    'Reply with only a JSON object in a ```json block:',
    '{"summary": "two sentences", "findings": [{"severity": "high|medium|low", "file": "path", "line": 12, "message": "what and why"}]}',
    '', `The diff${truncated ? ' (cut at 2 MB)' : ''}:`, '```diff', diff, '```',
  ].join('\n');
}

/** Reads the DECISIONS block an agent wrote at the end of its reply. */
export function readDecisions(text: string): { title: string; body: string }[] {
  const i = text.lastIndexOf('DECISIONS');
  if (i < 0) return [];
  const out: { title: string; body: string }[] = [];
  for (const line of text.slice(i + 9).split('\n')) {
    const m = /^\s*[-*]\s+(.+)$/.exec(line);
    if (!m) { if (out.length && line.trim() === '') break; continue; }
    const t = m[1]!.trim();
    if (/^none\.?$/i.test(t)) continue;
    const [head, ...rest] = t.split(/:\s+/);
    out.push({ title: head!.slice(0, 200), body: rest.join(': ').slice(0, 2000) });
    if (out.length >= 20) break;
  }
  return out;
}

/** The first ```json block (or the whole text) as JSON, or null. */
export function readJson<T>(text: string): T | null {
  const m = /```json\s*([\s\S]*?)```/.exec(text);
  const raw = (m?.[1] ?? text).trim();
  try { return JSON.parse(raw) as T; } catch {
    const a = raw.indexOf('{'), z = raw.lastIndexOf('}');
    if (a >= 0 && z > a) try { return JSON.parse(raw.slice(a, z + 1)) as T; } catch { /* not json */ }
    return null;
  }
}

/**
 * Scout: one message from you, read with the project's code and recent runs. The answer is one action,
 * which Hive carries out itself (the AI never calls Hive). Only these actions exist.
 */
export function scoutPrompt(repo: string, message: string, ctx: { runs: { id: string; title: string; state: string; stage: string; note: string | null; when: string }[]; timeZone: string }) {
  return [`[hive:scout] You are Scout, the assistant that runs work in Hive for the repository ${repo}. Read the code you need. Do not change anything.`, '',
    `Message: ${message}`, '',
    ctx.runs.length ? `Recent runs in this project (newest first):\n${ctx.runs.map((r) => `- ${r.id} · "${r.title}" · ${r.state} at ${r.stage}${r.note ? ` · ${r.note}` : ''} · ${r.when}`).join('\n')}` : 'No runs in this project yet.', '',
    'Decide which ONE action fits the message, and reply with only a JSON object in a ```json block:',
    '- A change to the code: {"action": "build", "title": "short title", "goal": "what should exist when done, 2-6 sentences", "acceptance": ["checkable statements"], "risks": ["what could go wrong"], "reply": "one sentence to the person"}',
    `- The same change done again on a schedule: like "build", plus "every": "day" | "weekdays" | "week", "at": "HH:MM" (${ctx.timeZone}), and for "week" "day": 0-6 (0 is Sunday).`,
    '- Stop a run listed above: {"action": "stop", "runId": "the id", "reply": "one sentence"}',
    '- Anything else (a question about the code, the runs, or what you can do): {"action": "answer", "reply": "a plain answer, a few short paragraphs at most"}',
  ].join('\n');
}
