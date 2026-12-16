// What Scout handles by itself in runs it started, and what it always brings to you.
// These are fixed rules in code: the AI has no say in them.
import type { Hive } from '../app.js';
import type { inboxItems, runs } from '../db/schema.js';
import { auditAs } from '../lib/audit.js';
import { scoutSettings } from './scout.js';

type Item = typeof inboxItems.$inferSelect;
type Run = typeof runs.$inferSelect;

/** Questions Scout may answer, once per run each: which choice, and the line it writes about it. */
export const ROUTINE: Record<string, { pick: (it: Item) => string | null; line: (title: string) => string }> = {
  ci: {
    // "CI still fails after 3 rounds" → 3 more tries; "no CI ran" → wait once more.
    pick: (it) => it.options.some((o) => o.id === 'more') ? 'more' : it.options.some((o) => o.id === 'wait') ? 'wait' : null,
    line: (t) => `Tests on “${t}” still needed work, so I let the builder keep fixing them.`,
  },
  budget: { pick: () => 'more', line: (t) => `“${t}” used its time and turns; I gave it 10 more turns and 30 minutes, once.` },
  copilot: { pick: () => 'wait', line: (t) => `Copilot is slow on “${t}”; I’m giving it more time, once.` },
  offline: { pick: () => 'wait', line: (t) => `Your laptop went offline during “${t}”. It continues by itself when your Bridge is back.` },
};
/** Never answered by Scout, whatever the rules above say: merging, weaker tests, secrets, deploys, permissions, GitHub sign-in. */
export const ALWAYS_YOURS = new Set(['merge', 'guard', 'secret', 'deploy', 'permission', 'github']);

const turnLine = (label: string, who: string) => {
  if (/plans$/.test(label)) return `${who} is planning the change.`;
  if (/^Master builds$/.test(label)) return `${who} is building it on your laptop.`;
  if (/^Copilot|works on GitHub/i.test(label)) return `${who} is building it on GitHub.`;
  if (/fixes CI/.test(label)) return `Tests failed on GitHub; ${who} is fixing them.`;
  if (/reviews$/.test(label)) return `${who} is reviewing the change.`;
  if (/addresses the review|requested changes/.test(label)) return `The review asked for changes; ${who} is making them.`;
  if (/undoes weakened tests/.test(label)) return `${who} is putting the tests back as they were.`;
  if (/removes a possible secret/.test(label)) return `${who} is removing something that looked like a secret.`;
  return null;
};

/** Wires Scout into runs: progress lines, the routine answers, and "needs you". */
export function wireScout(hive: Hive) {
  const { engine, scout } = hive;
  const last = new Map<string, string>();
  const scoutRun = (id: string | null | undefined) => { const r = id ? engine.get(id) : undefined; return r?.memo.scout ? r : null; };
  const line = (r: Run, text: string, tone: 'work' | 'done' | 'need' | 'fail' = 'work') => {
    if (last.get(r.id) === text) return; // no repeats
    last.set(r.id, text);
    scout.say(r.userId, tone === 'work' ? 'step' : 'scout', text, { runId: r.id, projectId: r.projectId, tone });
  };

  engine.observers.push((runId, kind, data) => {
    const r = scoutRun(runId);
    if (!r) return;
    if (kind === 'turn') { const t = turnLine(String(data.label ?? ''), String(data.agentName ?? 'The builder')); if (t) line(r, t); }
    else if (kind === 'handoff') line(r, `${data.from} reached its limit; ${data.to} took over.`);
    else if (kind === 'state' && data.state === 'running' && data.stage === 'ci') line(r, 'Pushed to GitHub. Waiting for the tests there.');
    else if (kind === 'state' && data.state === 'running' && data.stage === 'pr') line(r, 'Checks passed. Opening the pull request.');
  });

  engine.inbox.on('created', (it) => {
    const r = scoutRun(it.runId);
    if (!r || it.kind === 'notify') return;
    if (it.topic === 'merge') { line(r, `“${r.title}” is ready to merge. ${it.body?.split('\n')[0] ?? ''} Look it over and press Merge.`.trim(), 'need'); return; }
    const rule = ROUTINE[it.topic];
    const done = (r.memo.scoutAnswered ?? {}) as Record<string, number>;
    const on = scoutSettings(hive, r.userId).on;
    if (rule && on && !ALWAYS_YOURS.has(it.topic) && (it.topic === 'offline' || !done[it.topic])) {
      const pick = rule.pick(it);
      if (pick && it.options.some((o) => o.id === pick)) {
        // After the stage that asked has returned, so the answer lands where the stage looks for it.
        setImmediate(() => {
          try {
            const fresh = engine.get(r.id);
            engine.update(r.id, { memo: { ...(fresh?.memo ?? r.memo), scoutAnswered: { ...done, [it.topic]: (done[it.topic] ?? 0) + 1 } } });
            engine.inbox.answer(r.userId, it.id, pick, 'Answered by Scout');
            auditAs(hive, r.userId, 'scout.answered', it.id, { topic: it.topic, answer: pick, run: r.id });
            line(r, rule.line(r.title));
          } catch { /* already answered by you: fine */ }
        });
        return;
      }
    }
    line(r, `“${r.title}” needs you: ${it.title.replace(/^“[^”]*”:?\s*/, '')}`, 'need');
  });

  engine.finishers.push((r) => {
    if (!r.memo.scout) return;
    if (r.state === 'done') line(r, `“${r.title}” is merged and done.`, 'done');
    else if (r.state === 'failed') line(r, `“${r.title}” stopped: ${r.note ?? 'no reason given'}`, 'fail');
    else if (r.state === 'cancelled') line(r, `“${r.title}” was cancelled.`, 'fail');
    last.delete(r.id);
  });
}
