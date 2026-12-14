import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, keyringEntries, sessions, vaultItems } from '../src/db/schema.js';
import { openFor } from '../src/lib/vault.js';
import { targetFor } from '../src/providers/target.js';
import { SoftPasskey } from './authenticator.js';
import { Client, makeApp, ORIGIN, PASSWORD, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp({}, { fetch: fakeProviders().fetch }); });
afterEach(() => t?.cleanup());
const expireStepUp = () => t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 20 * 60_000 }).run();

async function addPasskey(c: Client) {
  const pk = new SoftPasskey('hive.test', ORIGIN);
  const o = await c.post('/api/passkeys/register/options');
  expect((await c.post('/api/passkeys/register/verify', { challengeId: o.json.challengeId, response: pk.register(o.json.options) })).status).toBe(200);
  return pk;
}
async function enroll(c: Client, pk: SoftPasskey, prf?: string | null) {
  const o = await c.post('/api/lock/enroll/options');
  if (o.status !== 200) return o;
  return c.post('/api/lock/enroll/verify', { challengeId: o.json.challengeId, response: pk.assert(o.json.options), prf: prf === null ? undefined : prf ?? pk.prfFor(o.json.options) });
}
async function unlock(c: Client, pk: SoftPasskey, prf?: (salt: string) => string) {
  const o = await c.post('/api/lock/unlock/options');
  const salt = o.json.options.extensions.prf.evalByCredential[pk.assert(o.json.options).id]?.first;
  return c.post('/api/lock/unlock/verify', { challengeId: o.json.challengeId, response: pk.assert(o.json.options), prf: prf ? prf(salt) : pk.prfFor(o.json.options) });
}
async function lockedGroq(c: Client, pk: SoftPasskey) {
  expect((await enroll(c, pk)).status).toBe(200);
  const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD, label: 'Personal' })).json.entry;
  const r = await c.post(`/api/lock/items/${e.vaultItemId}`, { locked: true });
  expect(r.json).toEqual({ ok: true, locked: true });
  return e;
}
const tryIt = (c: Client, id: string) => c.post(`/api/keyring/${id}/try`, { model: 'llama', prompt: 'hi' });

describe('passkey-locked keys', () => {
  it('sets up with a PRF passkey and refuses one without PRF', async () => {
    const { c } = await setupOwner(t);
    expect((await c.post('/api/lock/enroll/options')).json.error).toBe('no_passkey');
    const pk = await addPasskey(c);
    const no = await enroll(c, pk, null);
    expect(no.status).toBe(400);
    expect(no.json.error).toBe('prf_unsupported');
    expect((await c.get('/api/lock')).json.setUp).toBe(false);
    expireStepUp();
    expect((await c.post('/api/lock/enroll/options')).status).toBe(403); // needs a fresh check
    await c.post('/api/auth/stepup/password', { password: PASSWORD });
    const ok = await enroll(c, pk);
    expect(ok.status).toBe(200);
    const s = (await c.get('/api/lock')).json;
    expect(s).toMatchObject({ setUp: true, lockedItems: 0 });
    expect(s.unlockedUntil).toBeGreaterThan(Date.now());
  });

  it('a locked key is sealed so the server alone cannot open it', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const e = await lockedGroq(c, pk);
    expect((await c.get('/api/keyring')).json.entries[0]).toMatchObject({ locked: true, hint: '…7890' });
    const raw = t.app.hive.db.select().from(vaultItems).get()!;
    expect(raw.locked).toBe(true);
    // Database + instance key are not enough.
    expect(() => openFor(t.app.hive, raw.userId, raw.id, raw.sealed)).toThrow();
    // Unattended work (no session) can never open it.
    const entry = t.app.hive.db.select().from(keyringEntries).get()!;
    expect(() => targetFor(t.app.hive, entry)).toThrow(/locked/);
    expect((await tryIt(c, e.id)).status).toBe(200); // this session unlocked it
  });

  it('locks again, unlocks only with the right passkey answer, and only for this session', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const e = await lockedGroq(c, pk);
    await c.post('/api/lock/lock');
    expect((await c.get('/api/lock')).json.unlockedUntil).toBeNull();
    const locked = await tryIt(c, e.id);
    expect(locked.status).toBe(423);
    expect(locked.json.error).toBe('locked');
    const route = (await c.get('/api/fuel')).json.routing[0];
    expect(route).toMatchObject({ usable: false, reason: expect.stringContaining('Locked') });
    expect((await c.get(`/api/keyring/${e.id}/models`)).status).toBe(423);

    const other = new SoftPasskey('hive.test', ORIGIN);
    const wrong = await unlock(c, pk, (salt) => other.prf(salt));
    expect(wrong.json.error).toBe('prf_mismatch');
    expect(t.app.hive.db.select().from(auditLog).all().some((a) => a.action === 'lock.unlock_failed')).toBe(true);
    expect((await unlock(c, pk)).status).toBe(200);
    expect((await tryIt(c, e.id)).status).toBe(200);

    // A second sign-in is a separate session: still locked there.
    const c2 = new Client(t.app);
    await c2.post('/api/auth/login', { username: 'gurudeep', password: PASSWORD });
    expect((await tryIt(c2, e.id)).status).toBe(423);
    // Signing out drops the unlocked key from memory.
    await c.post('/api/auth/logout');
    expect(t.app.hive.unlocks.size).toBe(0);
  });

  it('keeps a replaced key locked, and needs a fresh check to unlock a key for good', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const e = await lockedGroq(c, pk);
    await c.post('/api/lock/lock');
    expect((await c.req('PUT', `/api/keyring/${e.id}/secret`, { secret: GOOD })).status).toBe(423);
    await unlock(c, pk);
    const rep = await c.req('PUT', `/api/keyring/${e.id}/secret`, { secret: GOOD });
    expect(rep.json.entry.locked).toBe(true);
    expireStepUp();
    expect((await c.post(`/api/lock/items/${rep.json.entry.vaultItemId}`, { locked: false })).status).toBe(403);
    await c.post('/api/auth/stepup/password', { password: PASSWORD });
    expect((await c.post(`/api/lock/items/${rep.json.entry.vaultItemId}`, { locked: false })).json.locked).toBe(false);
    const raw = t.app.hive.db.select().from(vaultItems).get()!;
    expect(openFor(t.app.hive, raw.userId, raw.id, raw.sealed)).toBe(GOOD);
  });

  it('adds a second passkey only while unlocked, and guards removing the last one', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const pk2 = await addPasskey(c);
    await lockedGroq(c, pk);
    const pkId = (await c.get('/api/lock')).json.passkeys[0].id;
    const del = await c.del(`/api/passkeys/${pkId}`);
    expect(del.json.error).toBe('locked_keys');
    await c.post('/api/lock/lock');
    expect((await c.post('/api/lock/enroll/options')).json.error).toBe('unlock_first');
    await unlock(c, pk);
    expect((await enroll(c, pk2)).status).toBe(200);
    await c.post('/api/lock/lock');
    expect((await unlock(c, pk2)).status).toBe(200); // either passkey opens the same lock key
    expect((await c.del(`/api/passkeys/${pkId}`)).status).toBe(200);
    expect((await c.get('/api/lock')).json.passkeys).toHaveLength(1);
  });

  it('a restart forgets every unlocked key', async () => {
    const { c } = await setupOwner(t);
    const pk = await addPasskey(c);
    const e = await lockedGroq(c, pk);
    t.app.hive.unlocks.clear();
    expect((await tryIt(c, e.id)).status).toBe(423);
  });
});
