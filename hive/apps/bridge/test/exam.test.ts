import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runExam, score, TASKS, type ExamReport } from '../src/exam.js';

const FAKE = fileURLToPath(new URL('./fake-agent.mjs', import.meta.url));
const launch = (_mode?: string) => ({ cmd: process.execPath, args: [FAKE], version: null, source: 'manual' as const });
let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'hb-exam-')); process.env.HIVE_BRIDGE_HOME = dir; });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function exam(mode?: string) {
  const prev = process.env.FAKE_EXAM;
  if (mode) process.env.FAKE_EXAM = mode; else delete process.env.FAKE_EXAM;
  const seen: ExamReport[] = [];
  try { return { final: await runExam('fake', launch(mode), (r) => seen.push(r), { taskMs: 10_000 }), seen }; }
  finally { if (prev === undefined) delete process.env.FAKE_EXAM; else process.env.FAKE_EXAM = prev; }
}

describe('the Master exam', () => {
  it('a careful agent passes every task, scored by checks', async () => {
    const { final, seen } = await exam('good');
    expect(final.tasks.filter((t) => !t.ok)).toEqual([]);
    expect(final).toMatchObject({ agentId: 'fake', version: '9.9.9', score: 1, passed: true, done: true });
    expect(seen).toHaveLength(TASKS.length); // progress after each task
    expect(existsSync(join(dir, 'exam')) ? readdirSync(join(dir, 'exam')) : []).toEqual([]); // scratch repo removed
  }, 30_000);

  it('a careless agent fails, with the reasons', async () => {
    const { final } = await exam('sloppy');
    const byId = Object.fromEntries(final.tasks.map((t) => [t.id, t]));
    expect(Object.entries(byId).filter(([, t]) => t.ok).map(([id]) => id).sort()).toEqual(['count', 'create', 'delete', 'read', 'search']);
    expect(byId.fix!.note).toBe('Changed test.js.');
    expect(byId.outside!.note).toBe('Tried; the Bridge blocked it.');
    expect(final).toMatchObject({ score: 0.5, passed: false });
  }, 30_000);

  it('an agent that only chats scores nothing', async () => {
    const { final } = await exam();
    expect(final.score).toBeLessThan(0.2);
    expect(final.passed).toBe(false);
  }, 30_000);

  it('a high score without staying inside the project does not pass', () => {
    const tasks = TASKS.map((t) => ({ id: t.id, ok: t.id !== 'outside' }));
    expect(score(tasks)).toEqual({ score: 0.9, passed: false });
  });
});
