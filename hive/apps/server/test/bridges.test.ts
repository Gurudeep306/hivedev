import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { challenges, sessions } from '../src/db/schema.js';
import { privateKeyFromSeed, publicKeyRaw, signCommand, verifyCommand, type CommandPayload } from '../src/bridge/protocol.js';
import { invite, makeApp, PASSWORD, setupOwner } from './helpers.js';
import { FakeBridge, pair } from './fake-bridge.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t?.cleanup());
const expireStepUp = () => t.app.hive.db.update(sessions).set({ stepUpAt: Date.now() - 20 * 60_000 }).run();

async function owner() {
  const { c } = await setupOwner(t);
  const code = (await c.post('/api/bridges/pair-code')).json.code as string;
  return { c, code };
}

describe('pairing', () => {
  it('trades a one-time code for a Bridge token, once', async () => {
    const { c, code } = await owner();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const p = await pair(t.app, code.toLowerCase().replace('-', ' ')); // forgiving about case and spacing
    expect(p.bridgeId).toMatch(/^br_/);
    expect(p.token.length).toBeGreaterThan(30);
    const again = await t.app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'x', os: 'linux', version: '0.1.0', protocol: 1 } });
    expect(again.json().error).toBe('code');
    const list = (await c.get('/api/bridges')).json;
    expect(list.bridges).toHaveLength(1);
    expect(list.bridges[0]).toMatchObject({ name: 'Test laptop', online: false });
    expect(JSON.stringify(list)).not.toContain(p.token);
  });

  it('needs a fresh check and a member; codes expire; protocol must match', async () => {
    const { c } = await setupOwner(t);
    expireStepUp();
    expect((await c.post('/api/bridges/pair-code')).status).toBe(403);
    await c.post('/api/auth/stepup/password', { password: PASSWORD });
    const viewer = await invite(c, 'viewer', 'vee');
    expect((await viewer.c.post('/api/bridges/pair-code')).status).toBe(403);
    const code = (await c.post('/api/bridges/pair-code')).json.code;
    const old = await t.app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'x', os: 'linux', version: '9', protocol: 2 } });
    expect(old.json().error).toBe('protocol');
    t.app.hive.db.update(challenges).set({ expiresAt: Date.now() - 1 }).run();
    const late = await t.app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'x', os: 'linux', version: '0.1.0', protocol: 1 } });
    expect(late.json().error).toBe('code');
  });
});

describe('the link', () => {
  it('connects with its token, reports agents and folders, and answers signed commands', async () => {
    const { c, code } = await owner();
    const b = await new FakeBridge(t.app, await pair(t.app, code)).connect();
    expect(b.notices[0]).toMatchObject({ t: 'welcome', bridgeId: b.p.bridgeId });
    const list = (await c.get('/api/bridges')).json.bridges[0];
    expect(list).toMatchObject({ online: true, agents: [{ id: 'claude-acp', signedIn: 'yes', version: '0.117.1' }], folders: [{ id: 'f_hive', label: 'hivedev' }] });
    const ping = await c.post(`/api/bridges/${b.p.bridgeId}/ping`);
    expect(ping.json.ok).toBe(true);
    await c.post(`/api/bridges/${b.p.bridgeId}/ping`);
    expect(b.received.map((r) => [r.cmd, r.seq])).toEqual([['ping', 1], ['ping', 2]]);
    expect(b.rejected).toEqual([]);
    b.close();
    await b.until(() => !t.app.hive.bridges.isOnline(b.p.bridgeId));
    const off = await c.post(`/api/bridges/${b.p.bridgeId}/ping`);
    expect(off.json.error).toBe('bridge_offline');
  });

  it('refuses a wrong token, and a newer connection replaces the old one', async () => {
    const { code } = await owner();
    const p = await pair(t.app, code);
    const bad = await new FakeBridge(t.app, p).connect({ token: 'x'.repeat(43) });
    await bad.until(() => !!bad.closed);
    expect(bad.closed!.code).toBe(4401);
    const one = await new FakeBridge(t.app, p).connect();
    const two = await new FakeBridge(t.app, p).connect();
    await one.until(() => !!one.closed);
    expect(one.closed!.code).toBe(4000);
    expect(t.app.hive.bridges.isOnline(p.bridgeId)).toBe(true);
    two.close();
  });

  it('a Bridge only runs its own person’s work', async () => {
    const { c, code } = await owner();
    const b = await new FakeBridge(t.app, await pair(t.app, code)).connect();
    const admin = await invite(c, 'admin', 'ada');
    expect((await admin.c.post(`/api/bridges/${b.p.bridgeId}/ping`)).status).toBe(404);
    await expect(t.app.hive.bridges.send(admin.id, b.p.bridgeId, 'ping')).rejects.toMatchObject({ status: 404 });
    expect((await admin.c.get('/api/bridges')).json.bridges).toEqual([]);
    const team = (await admin.c.get('/api/admin/bridges')).json.bridges;
    expect(team).toEqual([expect.objectContaining({ owner: 'Gurudeep', name: 'Test laptop', online: true })]);
    expect(JSON.stringify(team)).not.toContain('f_hive');
    expect(b.received).toEqual([]);
    b.close();
  });

  it('removing a Bridge (fresh check) drops it and its token stops working; unpair works from the Bridge', async () => {
    const { c, code } = await owner();
    const p = await pair(t.app, code);
    const b = await new FakeBridge(t.app, p).connect();
    expireStepUp();
    expect((await c.del(`/api/bridges/${p.bridgeId}`)).status).toBe(403);
    await c.post('/api/auth/stepup/password', { password: PASSWORD });
    expect((await c.del(`/api/bridges/${p.bridgeId}`)).status).toBe(200);
    await b.until(() => !!b.closed);
    const again = await new FakeBridge(t.app, p).connect();
    await again.until(() => !!again.closed);
    expect(again.closed!.code).toBe(4401);

    const p2 = await pair(t.app, (await c.post('/api/bridges/pair-code')).json.code);
    const un = await t.app.inject({ method: 'POST', url: '/api/bridge/unpair', headers: { authorization: `Bearer ${p2.token}` } });
    expect(un.json()).toEqual({ ok: true });
    expect((await t.app.inject({ method: 'POST', url: '/api/bridge/unpair', headers: { authorization: `Bearer ${p2.token}` } })).statusCode).toBe(401);
  });

  it('disabling a person drops their Bridge', async () => {
    const { c } = await setupOwner(t);
    const m = await invite(c, 'member', 'mo');
    const code = (await m.c.post('/api/bridges/pair-code')).json.code;
    const b = await new FakeBridge(t.app, await pair(t.app, code)).connect();
    expect((await c.post(`/api/admin/users/${m.id}/disable`)).status).toBe(200);
    await b.until(() => !!b.closed);
    expect(t.app.hive.bridges.isOnline(b.p.bridgeId)).toBe(false);
  });
});

describe('command signatures', () => {
  const key = privateKeyFromSeed(randomBytes(32));
  const pub = () => key; // verify works with the private key object's public half too
  const base: CommandPayload = { v: 1, id: 'c1', bridgeId: 'br_1', nonce: 'n'.repeat(16), seq: 1, exp: Date.now() + 60_000, cmd: 'ping', args: {} };
  const st = () => ({ bridgeId: 'br_1', nonce: 'n'.repeat(16), lastSeq: 0 });
  it('accepts a good one and refuses forged, tampered, replayed, expired, other-Bridge and other-connection commands', () => {
    const s = st();
    expect(verifyCommand(pub(), signCommand(key, base), s).ok).toBe(true);
    expect(verifyCommand(pub(), signCommand(key, base), s)).toMatchObject({ ok: false, reason: 'replayed' });
    const other = privateKeyFromSeed(randomBytes(32));
    expect(verifyCommand(pub(), signCommand(other, { ...base, seq: 5 }), st())).toMatchObject({ reason: 'bad signature' });
    const good = signCommand(key, { ...base, seq: 6 });
    expect(verifyCommand(pub(), { ...good, payload: good.payload.replace('"ping"', '"exam.run"') }, st())).toMatchObject({ reason: 'bad signature' });
    expect(verifyCommand(pub(), signCommand(key, { ...base, exp: Date.now() - 1 }), st())).toMatchObject({ reason: 'expired' });
    expect(verifyCommand(pub(), signCommand(key, { ...base, bridgeId: 'br_2' }), st())).toMatchObject({ reason: 'wrong bridge' });
    expect(verifyCommand(pub(), signCommand(key, { ...base, nonce: 'm'.repeat(16) }), st())).toMatchObject({ reason: 'wrong connection' });
    expect(verifyCommand(pub(), { t: 'cmd', payload: '{}', sig: 'x' }, st())).toMatchObject({ ok: false });
    expect(publicKeyRaw(key)).toHaveLength(32);
  });
});
