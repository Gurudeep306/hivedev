import { and, asc, eq, lte } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { chats, scheduledAsks, users } from '../db/schema.js';
import { newId } from '../lib/ids.js';
import { sendPush } from '../push.js';
import { dailyBlock } from '../lib/policy.js';

export type Schedule = typeof scheduledAsks.$inferSelect;
export const MAX_SCHEDULES = 10;

/** Minutes the zone is ahead of UTC at that moment (India: +330). Unknown zones count as UTC. */
function offsetMin(at: number, tz: string): number {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Math.round((Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - Math.floor(at / 60_000) * 60_000) / 60_000);
  } catch { return 0; }
}

/** The next time after `after` that is `minute` past midnight in `tz`, on `weekday` for weekly asks. */
export function nextRun(after: number, s: { every: 'daily' | 'weekly'; minute: number; weekday: number | null }, tz: string | null): number {
  const zone = tz || 'UTC';
  const local = new Date(after + offsetMin(after, zone) * 60_000); // wall clock, read with UTC getters
  for (let d = 0; d <= 8; d++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d));
    if (s.every === 'weekly' && day.getUTCDay() !== (s.weekday ?? 1)) continue;
    const wall = day.getTime() + s.minute * 60_000;
    // Wall time to UTC: correct by the zone's offset at that moment (twice, for days the clocks change).
    let at = wall - offsetMin(wall, zone) * 60_000;
    at = wall - offsetMin(at, zone) * 60_000;
    if (at > after) return at;
  }
  return after + 86_400_000;
}

export const zoneOf = (hive: Hive, userId: string) => hive.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId)).get()?.tz ?? null;

/** Asks one scheduled question now: into its chat (made on first run), then a card in the Inbox and a push. */
export async function runSchedule(hive: Hive, s: Schedule): Promise<{ ok: boolean; chatId: string }> {
  // A disabled account is never asked for; a day's request limit counts scheduled asks too.
  const who = hive.db.select({ off: users.disabledAt }).from(users).where(eq(users.id, s.userId)).get();
  if (!who || who.off) return { ok: false, chatId: s.chatId ?? '' };
  const capped = dailyBlock(hive, s.userId);
  if (capped) {
    hive.db.update(scheduledAsks).set({ lastAt: Date.now(), lastOk: false }).where(eq(scheduledAsks.id, s.id)).run();
    hive.engine.inbox.notify(s.userId, `Your ${s.every} ask was skipped`, { topic: 'schedule', body: capped, ref: { link: '/settings/chat', scheduleId: s.id } });
    return { ok: false, chatId: s.chatId ?? '' };
  }
  let chatId = s.chatId && hive.chat.get(s.userId, s.chatId) ? s.chatId : null;
  if (!chatId) {
    chatId = hive.chat.create(s.userId, s.text.slice(0, 80)).id;
    hive.db.update(scheduledAsks).set({ chatId }).where(eq(scheduledAsks.id, s.id)).run();
  }
  let ok = false, answer = '', error = '';
  await hive.chat.send(s.userId, chatId, { text: s.text, source: s.source }, (e) => {
    if (e.t === 'done') { ok = !e.message.meta?.error; answer = e.message.text; }
    if (e.t === 'error') error = e.message;
  }).catch((e: unknown) => { error = e instanceof Error ? e.message : 'It failed.'; });
  const now = Date.now();
  hive.db.update(scheduledAsks).set({ lastAt: now, lastOk: ok }).where(eq(scheduledAsks.id, s.id)).run();
  hive.db.update(chats).set({ updatedAt: now }).where(eq(chats.id, chatId)).run();
  const title = ok ? `Your ${s.every} ask: ${s.text.slice(0, 80)}` : `Your ${s.every} ask didn’t get an answer`;
  const body = ok ? answer.replace(/```[\s\S]*?```/g, '[made something: open the chat]').slice(0, 600) : (error || 'No AI could answer. Open the chat to try again.');
  hive.engine.inbox.notify(s.userId, title, { topic: 'schedule', body, ref: { link: `/c/${chatId}`, scheduleId: s.id } });
  void sendPush(hive, s.userId, { title, body: body.slice(0, 200), url: `/c/${chatId}`, tag: s.id }).catch(() => undefined);
  return { ok, chatId };
}

/** Every minute: asks that are due. The next time is set first, so a slow answer is never asked twice. */
export async function scheduleTick(hive: Hive, now = Date.now()) {
  const due = hive.db.select().from(scheduledAsks).where(and(eq(scheduledAsks.enabled, true), lte(scheduledAsks.nextAt, now))).orderBy(asc(scheduledAsks.nextAt)).limit(5).all();
  for (const s of due) {
    hive.db.update(scheduledAsks).set({ nextAt: nextRun(now, s, zoneOf(hive, s.userId)) }).where(eq(scheduledAsks.id, s.id)).run();
    await runSchedule(hive, s);
  }
  return due.length;
}

export const newScheduleId = () => newId('sa_');
