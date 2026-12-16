import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createECDH, randomBytes } from 'node:crypto';
import { makeApp, setupOwner } from './helpers.js';
import { isQuiet, sendPush } from '../src/push.js';
import { pushHostOk } from '../src/routes/push.js';
import { pushSubscriptions } from '../src/db/schema.js';

type Sent = { url: string; headers: Record<string, string>; body: Uint8Array };
let t: Awaited<ReturnType<typeof makeApp>>;
let sent: Sent[];
let answer: (url: string) => number;
beforeEach(async () => {
  sent = []; answer = () => 201;
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, headers: init?.headers as Record<string, string>, body: init?.body as Uint8Array });
    return new Response('', { status: answer(url) });
  }) as typeof globalThis.fetch;
  t = await makeApp({}, { fetch });
});
afterEach(() => t?.cleanup());

const device = (id: string) => {
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
};

describe('web push', () => {
  it('only accepts browser push services', () => {
    expect(pushHostOk('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(pushHostOk('https://web.push.apple.com/abc')).toBe(true);
    expect(pushHostOk('https://wns2-par02p.notify.windows.com/w/?token=1')).toBe(true);
    expect(pushHostOk('https://evil.example/fcm.googleapis.com')).toBe(false);
    expect(pushHostOk('http://fcm.googleapis.com/x')).toBe(false);
    expect(pushHostOk('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(pushHostOk('https://169.254.169.254/latest')).toBe(false);
  });

  it('subscribes a device, sends encrypted VAPID-signed messages, and drops dead devices', async () => {
    const { c } = await setupOwner(t);
    const info = (await c.get('/api/push')).json;
    expect(info.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect((await c.post('/api/push/subscribe', { ...device('a'), endpoint: 'https://attacker.test/x' })).status).toBe(400);
    expect((await c.post('/api/push/subscribe', device('a'))).json.ok).toBe(true);
    expect((await c.post('/api/push/subscribe', device('b'))).json.ok).toBe(true);
    expect((await c.get('/api/push')).json.devices.map((d: { host: string }) => d.host)).toEqual(['fcm.googleapis.com', 'fcm.googleapis.com']);

    answer = (url) => (url.endsWith('/b') ? 410 : 201);
    const r = (await c.post('/api/push/test')).json;
    expect(r).toEqual({ sent: 1, quiet: false });
    expect(sent.length).toBe(2);
    const h = sent[0]!.headers;
    expect(h['Content-Encoding'] ?? h['content-encoding']).toBe('aes128gcm');
    expect(h.Authorization ?? h.authorization).toMatch(/^vapid t=.+, k=/);
    expect(Buffer.from(sent[0]!.body).toString('utf8')).not.toContain('Hive notifications work'); // encrypted
    expect((await c.get('/api/push')).json.devices.length).toBe(1); // the 410 device is gone
    // The private key is sealed at rest.
    const row = t.app.hive.db.$client.prepare("select value from settings where key = 'push.vapid'").get() as { value: string };
    expect(JSON.parse(row.value).sealed).toBeTruthy();
    expect(row.value).not.toMatch(/privateKey/);
  });

  it('quiet hours hold pushes back, across midnight and in your time zone', async () => {
    const q = { enabled: true, from: '22:00', to: '07:00', tz: 'Asia/Kolkata' };
    expect(isQuiet(q, Date.UTC(2026, 11, 14, 18, 0))).toBe(true); // 23:30 IST
    expect(isQuiet(q, Date.UTC(2026, 11, 14, 1, 0))).toBe(true); // 06:30 IST
    expect(isQuiet(q, Date.UTC(2026, 11, 14, 4, 0))).toBe(false); // 09:30 IST
    expect(isQuiet({ ...q, enabled: false }, Date.UTC(2026, 11, 14, 18, 0))).toBe(false);

    const { c } = await setupOwner(t);
    await c.post('/api/push/subscribe', device('a'));
    const all = { enabled: true, from: '00:00', to: '23:59', tz: 'UTC' };
    expect((await c.req('PUT', '/api/push/quiet', all)).json.quietNow).toBe(true);
    const me = (await c.get('/api/auth/me')).json.user.id;
    expect(await sendPush(t.app.hive, me, { title: 'x', url: '/' })).toEqual({ sent: 0, quiet: true });
    expect(sent.length).toBe(0);
  });

  it('a new Inbox question reaches the phone', async () => {
    const { c } = await setupOwner(t);
    await c.post('/api/push/subscribe', device('a'));
    const me = (await c.get('/api/auth/me')).json.user.id;
    t.app.hive.engine.inbox.ask({ userId: me, kind: 'question', topic: 'test', title: 'Merge “Discount codes”?', options: [{ id: 'yes', label: 'Yes' }] });
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.length).toBe(1);
    t.app.hive.engine.inbox.notify(me, 'Just so you know');
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.length).toBe(1); // notes don't buzz your phone
    expect(t.app.hive.db.select().from(pushSubscriptions).all()[0]!.lastOkAt).toBeTruthy();
  });
});
