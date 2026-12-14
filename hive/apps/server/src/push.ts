/// <reference path="./web-push.d.ts" />
import { and, eq } from 'drizzle-orm';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import type { Hive } from './app.js';
import { pushSubscriptions } from './db/schema.js';
import { open, seal } from './lib/crypto.js';
import { getSetting, setSetting } from './lib/settings.js';

export type Quiet = { enabled: boolean; from: string; to: string; tz: string };
export type PushMessage = { title: string; body?: string; url: string; tag?: string };
type Vapid = { publicKey: string; sealed: string };

/** The Hive's VAPID keys, made once. The private key is sealed with the instance key, like every other secret. */
export function vapid(hive: Hive) {
  let v = getSetting<Vapid>(hive.db, 'push.vapid');
  if (!v) {
    const k = generateVAPIDKeys();
    v = { publicKey: k.publicKey, sealed: seal(hive.instanceKey, Buffer.from(k.privateKey), 'push-vapid').toString('base64') };
    setSetting(hive.db, 'push.vapid', v);
  }
  return { publicKey: v.publicKey, privateKey: () => open(hive.instanceKey, Buffer.from(v.sealed, 'base64'), 'push-vapid').toString('utf8') };
}

export const quietFor = (hive: Hive, userId: string) => getSetting<Quiet>(hive.db, `push.quiet.${userId}`) ?? { enabled: false, from: '22:00', to: '07:00', tz: 'UTC' };

/** Is it quiet time for this person right now? A window can cross midnight (22:00 → 07:00). */
export function isQuiet(q: Quiet, now = Date.now()) {
  if (!q.enabled) return false;
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: q.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
  return q.from <= q.to ? hm >= q.from && hm < q.to : hm >= q.from || hm < q.to;
}

/** Sends to every device the person turned notifications on for. Dead subscriptions are dropped. */
export async function sendPush(hive: Hive, userId: string, msg: PushMessage, opts: { ignoreQuiet?: boolean } = {}) {
  if (!opts.ignoreQuiet && isQuiet(quietFor(hive, userId))) return { sent: 0, quiet: true };
  const subs = hive.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).all();
  if (!subs.length) return { sent: 0, quiet: false };
  const v = vapid(hive);
  const subject = hive.config.origin.startsWith('https://') ? hive.config.origin : 'mailto:push@hive.invalid';
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const d = generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { vapidDetails: { subject, publicKey: v.publicKey, privateKey: v.privateKey() }, TTL: 6 * 3600, urgency: 'normal', topic: msg.tag?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined });
      const res = await hive.fetch(d.endpoint, { method: d.method, headers: Object.fromEntries(Object.entries(d.headers).map(([k, x]) => [k, String(x)])), body: d.body ? new Uint8Array(d.body) : null });
      if (res.status === 404 || res.status === 410) { hive.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id)).run(); return; }
      if (res.ok) { sent++; hive.db.update(pushSubscriptions).set({ lastOkAt: Date.now(), failures: 0 }).where(eq(pushSubscriptions.id, s.id)).run(); return; }
      throw new Error(String(res.status));
    } catch {
      if (s.failures >= 9) hive.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.id, s.id))).run();
      else hive.db.update(pushSubscriptions).set({ failures: s.failures + 1 }).where(eq(pushSubscriptions.id, s.id)).run();
    }
  }));
  return { sent, quiet: false };
}

/** What reaches a phone: questions and reviews that need you, and runs that end. */
export function wirePush(hive: Hive) {
  hive.engine.inbox.on('created', (it: { id: string; userId: string; kind: string; title: string; body: string | null; runId: string | null }) => {
    if (it.kind === 'notify') return;
    void sendPush(hive, it.userId, { title: it.title, body: it.body?.slice(0, 200) ?? undefined, url: it.runId ? `/runs/${it.runId}` : '/inbox', tag: it.id }).catch(() => undefined);
  });
  hive.engine.finishers.push((r) => {
    if (r.state === 'cancelled') return;
    void sendPush(hive, r.userId, { title: `${r.state === 'done' ? 'Done' : 'Failed'}: ${r.title}`, body: r.note ?? undefined, url: `/runs/${r.id}`, tag: r.id }).catch(() => undefined);
  });
}
