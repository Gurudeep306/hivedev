// Scout, the helper on every page. It reads what you wrote, says what it would do, and does it only after you press OK.
// What it may do is fixed here: start a chat, a Team up or a project. Each one is logged and can be undone.
// The plan is worked out by rules, not by an AI, so it costs nothing and gives the same answer every time.
import { and, desc, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { builds, chats, scoutActions, teamUps } from '../db/schema.js';
import { BLANK_FILES } from '../build/templates.js';
import { newId } from '../lib/ids.js';
import { HttpError, notFound } from '../lib/errors.js';
import { dailyBlock } from '../lib/policy.js';

export type PlanKind = 'chat' | 'teamup' | 'build' | 'explain' | 'limits' | 'open';
export type Plan = { kind: PlanKind; title: string; steps: string[]; text: string; to?: string; label?: string };

/** Pages Scout can open for you when you ask for them by name. */
const PLACES: [RegExp, string, string][] = [
  [/\b(models?|ais? list|compare models?)\b/, '/models', 'Models'],
  [/\b(keys?|keyring|your ais)\b/, '/keyring', 'Your AIs'],
  [/\b(library|saved|files i made)\b/, '/library', 'Library'],
  [/\b(team ?ups?)\b/, '/team-ups', 'Team ups'],
  [/\b(projects?|builder)\b/, '/make', 'Builder'],
  [/\b(extensions?|plugins?|skills?|mcp)\b/, '/extensions', 'Extensions'],
  [/\b(settings?|preferences)\b/, '/settings', 'Settings'],
  [/\b(appearance|theme|dark mode|light mode)\b/, '/settings/appearance', 'Appearance'],
  [/\b(memory|what you remember)\b/, '/settings/memory', 'Memory'],
  [/\b(inbox)\b/, '/inbox', 'Inbox'],
  [/\b(study|quiz|flash ?cards)\b/, '/study', 'Study'],
];

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
/** A short name from what you asked: "make me a landing page for my bakery" → "Landing page for my bakery". */
export const nameFrom = (ask: string) => clip(ask.replace(/^(please |can you |could you )?(make|build|create|write|start|set up)( me)?( an?| the| new)? /i, '').replace(/^project (for|to) /i, ''), 48).replace(/^\w/, (c) => c.toUpperCase()) || 'New project';

/** What Scout would do with what you wrote. Nothing happens until you press OK on it. */
export function planFor(raw: string): Plan {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 4000);
  const t = text.toLowerCase();
  if (/^(explain|what is|what's|whats|help with)? ?(this|the) (page|screen)\b|^explain( this)?$|what can i do here/.test(t)) {
    return { kind: 'explain', title: 'Explain this page', steps: ['Say what this page is for and what you can do on it.'], text };
  }
  if (/\b(limits?|quota|how much (have i|is) (left|used)|usage|which ais?|my ais|what ais|available (ais|models))\b/.test(t) && !/\b(make|build|write)\b/.test(t)) {
    return { kind: 'limits', title: 'Check your limits and AIs', steps: ['List the AIs you can use now.', 'Show how much of today you have used.'], text };
  }
  const go = /^(open|go to|show( me)?|take me to)\b/.test(t) ? PLACES.find(([re]) => re.test(t)) : undefined;
  if (go) return { kind: 'open', title: `Open ${go[2]}`, steps: [`Go to ${go[2]}.`], text, to: go[1], label: go[2] };
  const ask = text.replace(/^(scout,? )/i, '');
  if (/\b(team ?up|several ais|many ais|more than one ai|multiple (ais|models)|compare (the )?answers|best of (all|several)|split (it|this) (up|into))\b/.test(t)) {
    return { kind: 'teamup', title: 'Start a Team up', steps: ['Open a new chat.', `Ask a team of AIs: “${clip(ask, 90)}”.`, 'Show you their plan first; nothing runs until you OK it there.'], text: ask };
  }
  if (/\b(make|build|create|code|start)\b.*\b(site|website|web ?page|landing|app|pwa|game|tool|dashboard|script|project|portfolio|calculator|tracker)\b/.test(t) || /^(new )?project\b/.test(t)) {
    const name = nameFrom(ask);
    return { kind: 'build', title: 'Start a project', steps: [`Make a new project called “${name}”.`, `Ask the builder: “${clip(ask, 90)}”.`, 'Open it so you can watch and change it.'], text: ask, label: name };
  }
  return { kind: 'chat', title: 'Start a chat', steps: ['Open a new chat.', `Ask: “${clip(ask, 90)}”.`], text: ask };
}

type Row = typeof scoutActions.$inferSelect;
const DAY = 864e5;
export const view = (r: Row) => ({ id: r.id, kind: r.kind, label: r.label, link: r.link, at: r.at, undone: !!r.undoneAt, canUndo: !r.undoneAt && Date.now() - r.at < DAY });

export class Helper {
  constructor(private hive: Hive) {}

  log(userId: string, limit = 30) {
    return this.hive.db.select().from(scoutActions).where(eq(scoutActions.userId, userId)).orderBy(desc(scoutActions.at)).limit(limit).all().map(view);
  }

  private note(userId: string, kind: Row['kind'], label: string, targetId: string, link: string) {
    return view(this.hive.db.insert(scoutActions).values({ id: newId('sa_'), userId, kind, label: clip(label, 120), targetId, link, at: Date.now() }).returning().get());
  }

  /** You pressed OK: do it. Returns where to go and the log line. */
  run(userId: string, kind: 'chat' | 'teamup' | 'build', text: string, opts: { name?: string; sessionId?: string } = {}) {
    const ask = text.trim();
    if (!ask) throw new HttpError(400, 'text', 'Say what you want first.');
    if (kind === 'chat') {
      // The chat page sends your words itself, so the answer streams in front of you.
      const c = this.hive.chat.create(userId, clip(ask, 60) || 'New chat');
      const entry = this.note(userId, 'chat', `Started a chat: ${ask}`, c.id, `/c/${c.id}`);
      return { entry, to: `/c/${c.id}?q=${encodeURIComponent(ask)}&send=1` };
    }
    const capped = dailyBlock(this.hive, userId);
    if (capped) throw new HttpError(429, 'daily_limit', capped);
    if (kind === 'teamup') {
      const c = this.hive.chat.create(userId);
      try { this.hive.team.start(userId, c.id, ask, 'step', { sessionId: opts.sessionId }); }
      catch (e) { this.hive.db.delete(chats).where(eq(chats.id, c.id)).run(); throw e; }
      const entry = this.note(userId, 'teamup', `Started a Team up: ${ask}`, c.id, `/c/${c.id}`);
      return { entry, to: `/c/${c.id}` };
    }
    const name = (opts.name ?? '').trim().slice(0, 80) || nameFrom(ask);
    const B = this.hive.builder;
    const python = /\bpython|csv|data analysis|script\b/i.test(ask) && !/\b(web|site|page|html)\b/i.test(ask);
    const id = B.create(userId, { name, kind: python ? 'python' : 'blank', source: 'chat', files: python ? { 'README.md': `# ${name}\n` } : BLANK_FILES });
    B.ask(userId, id, { text: ask, refs: [], sessionId: opts.sessionId });
    const entry = this.note(userId, 'build', `Started the project “${name}”`, id, `/make/${id}`);
    return { entry, to: `/make/${id}` };
  }

  /** Take it back: the chat, Team up or project Scout made is stopped and removed. Within a day. */
  undo(userId: string, id: string) {
    const db = this.hive.db;
    const r = db.select().from(scoutActions).where(and(eq(scoutActions.id, id), eq(scoutActions.userId, userId))).get();
    if (!r) throw notFound('Scout didn’t do that.');
    if (r.undoneAt) return view(r);
    if (Date.now() - r.at >= DAY) throw new HttpError(409, 'too_old', 'That was more than a day ago. Delete it from its own page instead.');
    if (r.kind === 'build') {
      const b = db.select().from(builds).where(and(eq(builds.id, r.targetId), eq(builds.userId, userId))).get();
      if (b) { this.hive.builder.stop(b.id); db.delete(builds).where(eq(builds.id, b.id)).run(); }
    } else {
      if (r.kind === 'teamup') {
        for (const t of db.select().from(teamUps).where(and(eq(teamUps.chatId, r.targetId), eq(teamUps.userId, userId))).all()) this.hive.team.stop(userId, t.id);
      }
      db.delete(chats).where(and(eq(chats.id, r.targetId), eq(chats.userId, userId))).run();
    }
    return view(db.update(scoutActions).set({ undoneAt: Date.now() }).where(eq(scoutActions.id, r.id)).returning().get());
  }
}
