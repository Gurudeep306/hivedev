import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { invite, makeApp, setupOwner } from './helpers.js';
import { FakeBridge, pair } from './fake-bridge.js';
import { FakeGitHub, GH_API } from './fake-github.js';
import { markStepUpFor } from './step-up.js';
import { canonical, woHash } from '../src/routes/work-orders.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let gh: FakeGitHub;
beforeEach(async () => { gh = new FakeGitHub(); t = await makeApp({ githubApi: GH_API, gitBase: gh.gitBase }, { fetch: gh.fetch }); gh.connect(t.app); });
afterEach(() => t?.cleanup());

export const body = (over: Record<string, unknown> = {}) => ({
  goal: 'Add a discount code field to the cart total.', acceptance: ['total() applies a 10% code'], risks: [],
  master: null, workers: [], budget: { maxTurns: 30, maxMinutes: 60, maxPaidInr: 0 }, allowedProviders: ['claude'], ...over,
});

async function setup() {
  const { c } = await setupOwner(t);
  await c.post('/api/keyring', { provider: 'claude', plan: 'Max 5x' });
  const code = (await c.post('/api/bridges/pair-code')).json.code as string;
  const b = await new FakeBridge(t.app, await pair(t.app, code)).connect({ folders: [{ id: 'f1', label: 'shop' }], agents: [{ id: 'claude-acp', name: 'Claude Agent', version: '1', installed: true, signedIn: 'yes', detail: null, capabilities: {} }] });
  const pid = (await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77, bridgeId: b.p.bridgeId, folderId: 'f1' })).json.id as string;
  return { c, b, pid };
}

describe('Work Orders', () => {
  it('hash is stable whatever the key order', () => {
    expect(canonical({ b: 1, a: [{ y: 2, x: 1 }] })).toBe('{"a":[{"x":1,"y":2}],"b":1}');
    const b = body() as any;
    expect(woHash('p', 't', b)).toBe(woHash('p', 't', JSON.parse(JSON.stringify({ ...b }))));
  });

  it('creates, versions on every edit, and signs only the latest version with a fresh check', async () => {
    const { c, pid } = await setup();
    const r = await c.post('/api/work-orders', { projectId: pid, title: 'Discount codes', body: body() });
    expect(r.status).toBe(200);
    const id = r.json.id;
    expect((await c.req('PUT', `/api/work-orders/${id}`, { title: 'Discount codes', body: body() })).json.unchanged).toBe(true);
    const v2 = await c.req('PUT', `/api/work-orders/${id}`, { title: 'Discount codes', body: body({ risks: ['rounding'] }) });
    expect(v2.json.version).toBe(2);
    const got = (await c.get(`/api/work-orders/${id}`)).json;
    expect(got.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    const old = got.versions[1];
    expect((await c.post(`/api/work-orders/${id}/sign`, { version: 1, hash: old.hash })).json.error).toBe('stale');
    markStepUpFor(t.app, c, 0);
    expect((await c.post(`/api/work-orders/${id}/sign`, { version: 2, hash: got.versions[0].hash })).json.error).toBe('step_up_required');
    markStepUpFor(t.app, c, Date.now());
    const s = await c.post(`/api/work-orders/${id}/sign`, { version: 2, hash: got.versions[0].hash });
    expect(s.json.ok).toBe(true);
    // A later edit makes an unsigned version 3; version 2's signature stays with version 2.
    await c.req('PUT', `/api/work-orders/${id}`, { title: 'Discount codes!', body: body({ risks: ['rounding'] }) });
    const after = (await c.get(`/api/work-orders/${id}`)).json.versions;
    expect(after[0]).toMatchObject({ version: 3, signedAt: null });
    expect(after[1].signedAt).toBeGreaterThan(0);
  });

  it('keeps to the project: allowed sources, worker count, your own Bridge', async () => {
    const { c, b, pid } = await setup();
    expect((await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body({ allowedProviders: ['openai'] }) })).json.error).toBe('providers');
    const w = { agentId: 'claude-acp', task: 'tests', ownership: { owns: ['test/'], mayEdit: [], readOnly: ['src/'] } };
    expect((await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body({ workers: [w, w, w] }) })).json.error).toBe('workers');
    expect((await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body({ workers: [{ ...w, ownership: { owns: ['../etc'], mayEdit: [], readOnly: [] } }] }) })).status).toBe(400);
    expect((await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body({ master: { bridgeId: b.p.bridgeId, agentId: 'nope' } }) })).json.error).toBe('master');
    expect((await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body({ master: { bridgeId: b.p.bridgeId, agentId: 'claude-acp' } }) })).status).toBe(200);
    const warn = (await c.post('/api/work-orders/preview', { projectId: pid, body: body({ budget: { maxTurns: 5, maxMinutes: 30, maxPaidInr: 100 } }) })).json;
    expect(warn.warnings.join(' ')).toContain('₹0 guard');
    expect(warn.master.choice.kind).toBeDefined();
  });

  it('others see it only through the project; only the author edits or signs', async () => {
    const { c, pid } = await setup();
    const id = (await c.post('/api/work-orders', { projectId: pid, title: 'x', body: body() })).json.id;
    const asha = await invite(c, 'member', 'asha');
    expect((await asha.c.get(`/api/work-orders/${id}`)).status).toBe(404);
    expect((await asha.c.get('/api/work-orders')).json.workOrders).toEqual([]);
    await c.post(`/api/projects/${pid}/members`, { username: 'asha', role: 'member' });
    expect((await asha.c.get(`/api/work-orders/${id}`)).json.mine).toBe(false);
    expect((await asha.c.req('PUT', `/api/work-orders/${id}`, { title: 'y', body: body() })).status).toBe(403);
  });
});
