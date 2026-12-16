import { notFound } from '../lib/errors.js';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { pushSubscriptions } from '../db/schema.js';
import { requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { setSetting } from '../lib/settings.js';
import { isQuiet, quietFor, sendPush, vapid, wirePush } from '../push.js';
import { validTz } from '../pipeline/playbooks.js';

/** Browsers' push services. Hive only ever posts to these, never to an address someone typed. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
const PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com'];
export function pushHostOk(endpoint: string) {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === 'https:' && !u.port && (PUSH_HOSTS.includes(u.hostname) || PUSH_SUFFIXES.some((s) => u.hostname.endsWith(s)));
}

const HM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function pushRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db;
  wirePush(hive);

  app.get('/api/push', async (req) => {
    const u = requireUser(req);
    const q = quietFor(hive, u.id);
    return {
      publicKey: vapid(hive).publicKey,
      devices: db.select({ id: pushSubscriptions.id, label: pushSubscriptions.label, createdAt: pushSubscriptions.createdAt, lastOkAt: pushSubscriptions.lastOkAt, endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, u.id)).all()
        .map(({ endpoint, ...d }) => ({ ...d, host: new URL(endpoint).hostname })),
      quiet: q, quietNow: isQuiet(q),
    };
  });

  app.post('/api/push/subscribe', async (req) => {
    const u = requireUser(req);
    const b = z.object({ endpoint: z.string().url().max(2000), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }), label: z.string().trim().max(80).optional() }).parse(req.body);
    if (!pushHostOk(b.endpoint)) throw badRequest('endpoint', 'That isn’t a browser push service Hive knows.');
    const label = b.label || String(req.headers['user-agent'] ?? 'This device').replace(/\s*\(.*$/, '').slice(0, 80);
    const existing = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, b.endpoint)).get();
    if (existing) db.update(pushSubscriptions).set({ userId: u.id, p256dh: b.keys.p256dh, auth: b.keys.auth, label, failures: 0 }).where(eq(pushSubscriptions.id, existing.id)).run();
    else db.insert(pushSubscriptions).values({ id: newId('ps_'), userId: u.id, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth, label }).run();
    audit(req, 'push.subscribed', u.id, { host: new URL(b.endpoint).hostname });
    return { ok: true };
  });

  app.delete('/api/push/:id', async (req) => {
    const u = requireUser(req);
    const r = db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.id, (req.params as { id: string }).id), eq(pushSubscriptions.userId, u.id))).run();
    if (!r.changes) throw notFound();
    return { ok: true };
  });

  app.put('/api/push/quiet', async (req) => {
    const u = requireUser(req);
    const q = z.object({ enabled: z.boolean(), from: HM, to: HM, tz: z.string().max(60).refine(validTz, 'Unknown time zone.') }).parse(req.body);
    setSetting(db, `push.quiet.${u.id}`, q);
    return { ok: true, quietNow: isQuiet(q) };
  });

  app.post('/api/push/test', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    return sendPush(hive, u.id, { title: 'Hive notifications work', body: 'Questions and reviews that need you will show up like this.', url: '/inbox', tag: 'test' }, { ignoreQuiet: true });
  });
}
