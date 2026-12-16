import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { taskOf, taskScore } from '../catalog/world.js';
import { chatMessages, chats, teamUps, type TeamCand, type TeamMember, type TeamPart } from '../db/schema.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { newId } from '../lib/ids.js';
import { HttpError, notFound } from '../lib/errors.js';
import { sendPush } from '../push.js';
import { BEE_PROMPT, PLAN_PROMPT, prefsOf, prefsPrompt, readParts, resolvePick, SYSTEM, takeMemories, takeProgress, type Msg, type Source, sourcesFor } from './chat.js';

// Team up: many models on one task. A planner splits it into parts; 2–3 models write each part; a judge model picks the
// best and says why (you can change the pick); one model merges the picks into a single answer. It runs on the server,
// so it keeps going when you leave, and tells you in the Inbox (and on your phone) when it ends.

export type TeamUp = typeof teamUps.$inferSelect;
export type Recipe = { id: string; name: string; parts: string[]; at: number };

const JUDGE_PROMPT = `You judge answers that different AIs wrote for the same part of a job. Pick the most correct, complete and useful one.
Reply with JSON only, like {"pick":2,"why":"One short sentence on why it is best."}. Numbers start at 1.`;
const ONE_PART = 'The whole answer';
const MAX_LIVE = 3;
/** At most this many writers on a team you pick. */
export const MAX_WRITERS = 4;
/** How often the live board gets the words written so far. */
const LIVE_MS = 350;

export const recipesOf = (hive: Hive, userId: string) => getSetting<Recipe[]>(hive.db, `teamup.recipes.${userId}`) ?? [];
export const saveRecipes = (hive: Hive, userId: string, list: Recipe[]) => setSetting(hive.db, `teamup.recipes.${userId}`, list.slice(0, 50));

/** How many models vote on each part: 3 when you have that many, else 2 (or 1). */
export const votersFor = (n: number) => Math.max(1, Math.min(3, n));

export function readPick(text: string, n: number): { pick: number; why: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { pick?: unknown; why?: unknown };
    const pick = Number(j.pick);
    if (!Number.isInteger(pick) || pick < 1 || pick > n) return null;
    return { pick: pick - 1, why: typeof j.why === 'string' ? j.why.trim().slice(0, 300) : '' };
  } catch { return null; }
}

export class TeamRunner {
  private stops = new Map<string, AbortController>();
  private sessions = new Map<string, string | undefined>();
  private later = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private hive: Hive) {
    // A restart ends whatever was running: say so instead of leaving it "running" for ever.
    const db = hive.db;
    db.update(teamUps).set({ state: 'failed', note: 'Hive restarted while this ran. Start it again.', finishedAt: Date.now(), updatedAt: Date.now() })
      .where(inArray(teamUps.state, ['planning', 'running', 'merging'])).run();
  }

  get(userId: string, id: string) {
    const t = this.hive.db.select().from(teamUps).where(and(eq(teamUps.id, id), eq(teamUps.userId, userId))).get();
    if (!t) throw notFound('This Team up doesn’t exist.');
    return t;
  }

  list(userId: string, limit = 50) {
    return this.hive.db.select().from(teamUps).where(eq(teamUps.userId, userId)).orderBy(desc(teamUps.createdAt)).limit(limit).all();
  }

  live(userId: string) {
    return this.list(userId, 100).filter((t) => ['planning', 'running', 'merging'].includes(t.state)).length;
  }

  private save(t: TeamUp, patch: Partial<TeamUp>) {
    Object.assign(t, patch, { updatedAt: Date.now() });
    this.hive.db.update(teamUps).set({ ...patch, parts: t.parts, merge: t.merge, updatedAt: t.updatedAt }).where(eq(teamUps.id, t.id)).run();
    this.hive.bus.publish('teamup', { id: t.id, state: t.state, chatId: t.chatId }, { userId: t.userId });
  }

  /** Saves soon, not on every word: the board shows the text as it's written. */
  private soon(t: TeamUp) {
    if (this.later.has(t.id)) return;
    this.later.set(t.id, setTimeout(() => { this.later.delete(t.id); if (['running', 'merging'].includes(t.state)) this.save(t, {}); }, LIVE_MS));
  }

  /** Starts a Team up in a chat: your message goes in the chat now, the answer when it's done. */
  start(userId: string, chatId: string, ask: string, how: 'all' | 'step', opts: { parts?: string[]; team?: TeamMember[]; sessionId?: string } = {}) {
    if (this.live(userId) >= MAX_LIVE) throw new HttpError(429, 'team_busy', `You already have ${MAX_LIVE} Team ups running. Wait for one to finish.`);
    const db = this.hive.db, now = Date.now();
    const chat = db.select().from(chats).where(and(eq(chats.id, chatId), eq(chats.userId, userId))).get();
    if (!chat) throw notFound('This chat doesn’t exist.');
    db.insert(chatMessages).values({ id: newId('cm_'), chatId, role: 'user', text: ask.slice(0, 200_000), meta: { mode: 'teamup' }, at: now }).run();
    if (chat.title === 'New chat') db.update(chats).set({ title: ask.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Team up' }).where(eq(chats.id, chatId)).run();
    const parts = (opts.parts ?? []).map((p) => p.trim().slice(0, 140)).filter(Boolean).slice(0, 6);
    const team = cleanTeam(opts.team);
    const t = db.insert(teamUps).values({
      id: newId('tu_'), userId, chatId, ask: ask.slice(0, 20_000), how, state: parts.length ? (how === 'step' ? 'plan' : 'running') : 'planning',
      parts: parts.map((title) => ({ title, state: 'wait', cands: [] })), merge: null, team, createdAt: now, updatedAt: now,
    }).returning().get();
    this.sessions.set(t.id, opts.sessionId);
    if (t.state !== 'plan') void this.drive(t.id);
    return t;
  }

  /** Step by step: OK the plan (maybe edited), or OK the picks so it merges. */
  approve(userId: string, id: string, parts?: string[]) {
    const t = this.get(userId, id);
    if (t.state === 'plan') {
      const list = parts?.map((p) => p.trim().slice(0, 140)).filter(Boolean).slice(0, 6);
      if (list?.length) t.parts = list.map((title) => ({ title, state: 'wait', cands: [] }));
      this.save(t, { state: 'running' });
    } else if (t.state === 'review') {
      if (!t.parts.some((p) => p.state === 'done')) throw new HttpError(409, 'nothing', 'No part has a usable answer yet. Try a part again first.');
      this.save(t, { state: 'merging' });
    } else throw new HttpError(409, 'state', 'This Team up isn’t waiting for you.');
    void this.drive(id);
    return t;
  }

  /** You pick another answer for a part. After the end, the answer in the chat is merged again. */
  pick(userId: string, id: string, part: number, cand: number) {
    const t = this.get(userId, id);
    const p = t.parts[part];
    if (!p || !p.cands[cand]?.ok) throw new HttpError(400, 'pick', 'That answer can’t be picked.');
    if (!['review', 'done'].includes(t.state)) throw new HttpError(409, 'state', 'Wait until the votes are in.');
    p.pick = cand; p.by = 'you'; p.state = 'done';
    if (t.state === 'done') { this.save(t, { state: 'merging' }); void this.drive(id); } else this.save(t, {});
    return t;
  }

  /** Step by step: write one part again with other models. */
  retry(userId: string, id: string, part: number) {
    const t = this.get(userId, id);
    if (t.state !== 'review' || !t.parts[part]) throw new HttpError(409, 'state', 'Only while you review the parts.');
    t.parts[part] = { title: t.parts[part]!.title, state: 'wait', cands: [] };
    this.save(t, { state: 'running' });
    void this.drive(id);
    return t;
  }

  stop(userId: string, id: string) {
    const t = this.get(userId, id);
    if (['done', 'failed', 'stopped'].includes(t.state)) return t;
    this.stops.get(id)?.abort();
    this.save(t, { state: 'stopped', note: 'You stopped it.', finishedAt: Date.now() });
    return t;
  }

  /** Models ranked by how often their answer was picked in your Team ups. */
  board(userId: string) {
    const by = new Map<string, { model: string; source: string; votes: number; wins: number; yours: number }>();
    for (const t of this.list(userId, 500)) for (const p of t.parts) p.cands.forEach((c, i) => {
      if (!c.ok) return;
      const k = c.model || c.source;
      const row = by.get(k) ?? { model: c.model, source: c.source, votes: 0, wins: 0, yours: 0 };
      row.votes++;
      if (p.pick === i) { row.wins++; if (p.by === 'you') row.yours++; }
      by.set(k, row);
    });
    return [...by.values()].map((r) => ({ ...r, rate: Math.round((r.wins / r.votes) * 100) })).sort((a, b) => b.wins - a.wins || b.rate - a.rate);
  }

  private async drive(id: string) {
    const t = this.hive.db.select().from(teamUps).where(eq(teamUps.id, id)).get();
    if (!t) return;
    const stop = new AbortController();
    this.stops.set(id, stop);
    const sessionId = this.sessions.get(id);
    try {
      const every = await sourcesFor(this.hive, t.userId, sessionId);
      const srcs = every.filter((s) => s.kind !== 'plan');
      // The team you picked (plan accounts too, since you chose them). Members that aren't connected now are left out.
      const picked: { s: Source; m: TeamMember }[] = [];
      for (const m of t.team ?? []) { const s = await resolvePick(this.hive, every, m.id, sessionId); if (s) picked.push({ s, m }); }
      if (!srcs.length && !picked.length) return this.fail(t, 'No AI is connected yet. Add a free key in Your AIs.');
      // Best for this kind of ask first; the judge is the best-scored one.
      const task = taskOf(t.ask);
      const score = new Map(srcs.map((s) => [s, taskScore(this.hive, s.model, task) ?? -1]));
      const ranked = [...srcs].sort((a, b) => (score.get(b) ?? -1) - (score.get(a) ?? -1));
      const writers = picked.filter((x) => x.m.role === 'writer');
      const lead = (role: TeamMember['role']) => { const x = picked.find((y) => y.m.role === role)?.s; return x ? [x, ...ranked.filter((s) => s !== x)] : ranked.length ? ranked : picked.map((y) => y.s); };
      if (!writers.length && !ranked.length) return this.fail(t, 'Pick at least one writer for this team, or add a free key in Your AIs.');
      const planners = lead('editor'), judges = lead('judge'), editors = lead('editor');
      const system = SYSTEM + prefsPrompt(prefsOf(this.hive, t.userId));

      if (t.state === 'planning') {
        const plan = await this.first(planners, [{ role: 'system', content: PLAN_PROMPT }, { role: 'user', content: t.ask.slice(0, 8000) }], 0, sessionId, stop.signal);
        if (stop.signal.aborted) return;
        const parts = plan ? readParts(plan.text) : [];
        t.parts = (parts.length >= 2 ? parts : [ONE_PART]).map((title) => ({ title, state: 'wait', cands: [] }));
        this.save(t, { state: t.how === 'step' ? 'plan' : 'running' });
        if (t.how === 'step') return this.tell(t, 'Your Team up has a plan for you to check', 'Open it to OK the parts or change them.');
      }

      if (t.state === 'running') {
        const n = votersFor(ranked.length);
        await Promise.all(t.parts.map(async (p, i) => {
          if (p.state === 'done' || p.state === 'fail') return;
          const voters = writers.length ? writers : Array.from({ length: n }, (_, k) => ({ s: ranked[(i + k) % ranked.length]!, m: undefined }));
          p.state = 'work'; p.cands = voters.map(({ s, m }) => ({ source: s.name, model: s.model, role: m?.focus || undefined, at: Date.now() })); this.save(t, {});
          const one = t.parts.length === 1 && p.title === ONE_PART;
          const msgs: Msg[] = one ? [{ role: 'system', content: system }, { role: 'user', content: t.ask }]
            : [{ role: 'system', content: BEE_PROMPT }, { role: 'user', content: `The whole job:\n${t.ask.slice(0, 8000)}\n\nYour part: ${p.title}` }];
          await Promise.all(voters.map(async ({ s, m }, k) => {
            const at = Date.now();
            const mine: Msg[] = m?.focus ? [msgs[0]!, { ...msgs[1]!, content: `${msgs[1]!.content}\n\nYour angle on this team: ${m.focus}` }] : msgs;
            let live = '';
            const r = await this.hive.chat.call(s, mine, (d) => { live += d; p.cands[k] = { ...p.cands[k]!, text: live }; this.soon(t); }, sessionId, stop.signal);
            const text = r.ok ? takeProgress(takeMemories(r.res!.text).text).text.trim() : '';
            p.cands[k] = { source: s.name, model: r.res?.model || s.model, role: m?.focus || undefined, ok: !!text, text: text || undefined, ms: Date.now() - at, note: text ? undefined : r.blocked ?? 'didn’t answer' };
            this.save(t, {});
          }));
          if (stop.signal.aborted) return;
          await this.judge(t, p, judges, sessionId, stop.signal);
        }));
        if (stop.signal.aborted) return;
        if (!t.parts.some((p) => p.state === 'done')) return this.fail(t, 'None of your AIs answered this time. Try again in a minute.');
        this.save(t, { state: t.how === 'step' ? 'review' : 'merging' });
        if (t.how === 'step') return this.tell(t, 'Your Team up is ready for your picks', 'Check the votes, change any pick, then merge.');
      }

      if (t.state === 'merging') {
        const done = t.parts.filter((p) => p.state === 'done' && p.pick != null);
        let text: string, by: { source: string; model: string };
        if (done.length === 1 && t.parts.length === 1) {
          const c = done[0]!.cands[done[0]!.pick!]!;
          text = c.text!; by = { source: c.source, model: c.model };
        } else {
          const merge: Msg[] = [{ role: 'system', content: system }, {
            role: 'user',
            content: `${t.ask}\n\nYour team already wrote these parts (the best of several for each). Combine them into one polished answer in the format asked for; keep the facts, remove repeats, add a short intro if it helps.\n\n${done.map((p, i) => `### Part ${i + 1}: ${p.title}\n${p.cands[p.pick!]!.text!.slice(0, 8000)}`).join('\n\n')}`,
          }];
          const got = await this.first(editors, merge, 0, sessionId, stop.signal, (s, text) => { t.merge = { source: s.name, model: s.model, text }; this.soon(t); });
          if (stop.signal.aborted) return;
          if (!got) return this.fail(t, 'No AI could put the parts together. Try again in a minute.');
          text = takeProgress(takeMemories(got.text).text).text; by = { source: got.s.name, model: got.s.model };
        }
        const db = this.hive.db;
        const meta = { mode: 'teamup' as const, teamup: t.id, source: by.source, model: by.model, swarm: t.parts.map((p) => ({ title: p.title, source: p.pick != null ? p.cands[p.pick]?.source : undefined, state: p.state === 'done' ? 'done' as const : 'fail' as const })) };
        let messageId = t.messageId;
        if (messageId && db.select().from(chatMessages).where(eq(chatMessages.id, messageId)).get()) db.update(chatMessages).set({ text, meta }).where(eq(chatMessages.id, messageId)).run();
        else messageId = db.insert(chatMessages).values({ id: newId('cm_'), chatId: t.chatId, role: 'assistant', text, meta, at: Date.now() }).returning().get().id;
        db.update(chats).set({ updatedAt: Date.now() }).where(eq(chats.id, t.chatId)).run();
        const first = !t.finishedAt;
        this.save(t, { state: 'done', merge: by, messageId, finishedAt: Date.now(), note: null });
        if (first) this.tell(t, 'Your Team up is done', `${t.parts.length === 1 ? 'The best answer' : `${done.length} parts, merged`} is in your chat.`);
      }
    } catch (e) {
      if (!stop.signal.aborted) this.fail(t, 'Something went wrong. Try again.', e);
    } finally {
      this.stops.delete(id);
    }
  }

  private async judge(t: TeamUp, p: TeamPart, ranked: Source[], sessionId: string | undefined, signal: AbortSignal) {
    const ok = p.cands.map((c, i) => ({ c, i })).filter((x) => x.c.ok);
    if (!ok.length) { p.state = 'fail'; this.save(t, {}); return; }
    if (ok.length === 1) { p.pick = ok[0]!.i; p.by = 'only'; p.state = 'done'; this.save(t, {}); return; }
    p.state = 'vote'; this.save(t, {});
    const msgs: Msg[] = [{ role: 'system', content: JUDGE_PROMPT }, {
      role: 'user',
      content: `The job:\n${t.ask.slice(0, 4000)}\n\nThe part: ${p.title}\n\n${ok.map((x, k) => `--- Answer ${k + 1} ---\n${x.c.text!.slice(0, 6000)}`).join('\n\n')}`,
    }];
    // Your judge goes first; if it can't, the next one judges and the board says so.
    const yours = t.team?.some((m) => m.role === 'judge') ? ranked[0]?.name : undefined;
    for (const s of ranked) {
      const r = await this.hive.chat.call(s, msgs, () => undefined, sessionId, signal);
      const got = r.ok ? readPick(r.res!.text, ok.length) : null;
      if (got) { p.pick = ok[got.pick]!.i; p.judge = { source: s.name, model: r.res!.model || s.model, why: got.why, ...(yours && yours !== s.name ? { missed: yours } : {}) }; p.by = 'judge'; p.state = 'done'; this.save(t, {}); return; }
      if (signal.aborted) return;
    }
    // No judge answered: keep the longest answer, and say so.
    const long = ok.reduce((a, b) => ((b.c.text?.length ?? 0) > (a.c.text?.length ?? 0) ? b : a));
    p.pick = long.i; p.by = 'judge'; p.judge = { source: 'Hive', model: '', why: 'No judge answered, so Hive kept the most complete answer.' }; p.state = 'done'; this.save(t, {});
  }

  private async first(list: Source[], msgs: Msg[], from: number, sessionId: string | undefined, signal: AbortSignal, onText?: (s: Source, text: string) => void) {
    for (let k = 0; k < list.length; k++) {
      const s = list[(from + k) % list.length]!;
      let live = '';
      const r = await this.hive.chat.call(s, msgs, (d) => { live += d; onText?.(s, live); }, sessionId, signal);
      if (r.ok) return { s, text: r.res!.text };
      if (signal.aborted) break;
    }
    return null;
  }

  private fail(t: TeamUp, note: string, e?: unknown) {
    if (e) console.error('team up', e);
    this.save(t, { state: 'failed', note, finishedAt: Date.now() });
    this.tell(t, 'Your Team up stopped', note);
  }

  private tell(t: TeamUp, title: string, body: string) {
    const url = `/c/${t.chatId}?team=${t.id}`;
    this.hive.engine.inbox.notify(t.userId, title, { topic: 'teamup', body: `${body}\n\n“${t.ask.slice(0, 120)}”`, ref: { link: url } });
    void sendPush(this.hive, t.userId, { title, body, url, tag: t.id }).catch(() => undefined);
  }
}

/** Keeps a picked team sane: known roles, at most MAX_WRITERS writers, one judge and one editor, no repeats per role. */
export function cleanTeam(team?: TeamMember[] | null): TeamMember[] | null {
  if (!team?.length) return null;
  const out: TeamMember[] = [], seen = new Set<string>();
  for (const m of team) {
    if (!m?.id || !['writer', 'judge', 'editor'].includes(m.role) || seen.has(`${m.role}:${m.id}`)) continue;
    if (m.role === 'writer' && out.filter((x) => x.role === 'writer').length >= MAX_WRITERS) continue;
    if (m.role !== 'writer' && out.some((x) => x.role === m.role)) continue;
    seen.add(`${m.role}:${m.id}`);
    out.push({ id: m.id.slice(0, 200), role: m.role, ...(m.focus?.trim() ? { focus: m.focus.trim().slice(0, 80) } : {}) });
  }
  return out.length ? out : null;
}
