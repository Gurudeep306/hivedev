// What’s new in the catalogs: free models, providers and skills that appeared lately.
// Members get one short Inbox note a week, and only when something new is free to use.
import { and, gt, inArray, isNull } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { sessions, users } from '../db/schema.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { DAY, readCatalog, recent, type CatProvider, type CatSkill } from './sync.js';

/** ISO week, like 2026-W51, so the note goes out once a week whatever the hour. */
export function isoWeek(ms: number) {
  const d = new Date(ms); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const y = d.getUTCFullYear();
  const w = 1 + Math.round(((d.getTime() - Date.UTC(y, 0, 4)) / DAY - 3 + ((new Date(Date.UTC(y, 0, 4)).getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** New free models, providers and skills first seen in the last `days` days. */
export function whatsNew(hive: Hive, days = 7, now = Date.now()) {
  const free = new Map((readCatalog<{ id: string; name: string; ctx?: number }[]>(hive, 'free-models') ?? []).map((m) => [m.id, m]));
  const provs = new Map((readCatalog<CatProvider[]>(hive, 'providers') ?? []).map((p) => [p.id, p]));
  const skills = new Map((readCatalog<CatSkill[]>(hive, 'skills') ?? []).map((s) => [s.id, s]));
  return {
    days,
    freeModels: recent(hive, 'free-models', days, now).flatMap(({ id, at }) => { const m = free.get(id); return m ? [{ id, name: m.name, ctx: m.ctx, at }] : []; }).slice(0, 50),
    providers: recent(hive, 'providers', days, now).flatMap(({ id, at }) => { const p = !id.includes('/') && provs.get(id); return p && p.api ? [{ id: `md-${id}`, name: p.name, models: p.models.length, free: p.models.every((m) => m.free), at }] : []; }).slice(0, 30),
    skills: recent(hive, 'skills', days, now).flatMap(({ id, at }) => { const s = skills.get(id); return s ? [{ id, name: s.name, description: s.description.slice(0, 200), repo: s.repo, at }] : []; }).slice(0, 30),
  };
}

/** Once a week: a note to everyone who used Hive in the last 30 days, if anything new is free to use. */
export function weeklyNote(hive: Hive, now = Date.now()) {
  const week = isoWeek(now);
  if (getSetting<string>(hive.db, 'news.week') === week) return 0;
  setSetting(hive.db, 'news.week', week);
  const n = whatsNew(hive, 7, now);
  const freeProviders = n.providers.filter((p) => p.free);
  if (!n.freeModels.length && !freeProviders.length) return 0;
  const parts = [n.freeModels.length && `${n.freeModels.length} new free model${n.freeModels.length === 1 ? '' : 's'}`, freeProviders.length && `${freeProviders.length} new free source${freeProviders.length === 1 ? '' : 's'}`].filter(Boolean);
  const title = `This week: ${parts.join(' and ')}`;
  const lines = [
    ...n.freeModels.slice(0, 5).map((m) => `• ${m.name}${m.ctx ? ` (${Math.round(m.ctx / 1000)}K context)` : ''}`),
    ...(n.freeModels.length > 5 ? [`…and ${n.freeModels.length - 5} more.`] : []),
    ...freeProviders.slice(0, 3).map((p) => `• ${p.name}: ${p.models} free model${p.models === 1 ? '' : 's'}`),
    '', 'Free models run on OpenRouter with a free key. Free tiers can change and may train on your prompts; check before private work.',
  ];
  const active = new Set(hive.db.select({ id: sessions.userId }).from(sessions).where(gt(sessions.lastSeenAt, now - 30 * DAY)).all().map((r) => r.id));
  if (!active.size) return 0;
  const people = hive.db.select({ id: users.id }).from(users).where(and(inArray(users.id, [...active]), isNull(users.disabledAt))).all();
  for (const u of people) hive.engine.inbox.notify(u.id, title, { topic: 'news', body: lines.join('\n'), ref: { link: '/keyring' } });
  return people.length;
}
