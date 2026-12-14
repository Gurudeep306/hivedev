import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeApp, invite, setupOwner } from './helpers.js';
import { FakeBridge, pair } from './fake-bridge.js';
import { FakeGitHub, GH_API } from './fake-github.js';
import { appJwt, GitHub } from '../src/github/client.js';
import { markStepUpFor } from './step-up.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let gh: FakeGitHub;
beforeEach(async () => { gh = new FakeGitHub(); t = await makeApp({ githubApi: GH_API, gitBase: gh.gitBase }, { fetch: gh.fetch }); });
afterEach(() => t?.cleanup());

async function owner() {
  const { c } = await setupOwner(t);
  const code = (await c.post('/api/bridges/pair-code')).json.code as string;
  const b = await new FakeBridge(t.app, await pair(t.app, code)).connect({ folders: [{ id: 'f1', label: 'shop' }] });
  return { c, b };
}

describe('GitHub client', () => {
  it('signs as the app, then uses a token limited to one repository', async () => {
    gh.connect(t.app);
    const g = new GitHub(t.app.hive, 77, 'acme/shop');
    expect((await g.getRepo()).full_name).toBe('acme/shop');
    expect(gh.tokensIssued.at(-1)).toEqual({ installation: 77, repos: ['shop'], permissions: undefined });
    await g.getRepo(); // token reused
    expect(gh.tokensIssued.length).toBe(1);
    expect(await g.branchSha('main')).toMatch(/^[0-9a-f]{40}$/);
    expect(g.remote()).toBe(`${gh.gitBase}/acme/shop.git`);
  });
  it('JWT is RS256 with the app id and a short life', () => {
    const pem = gh.keys.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const [, b] = appJwt(gh.appId, pem).split('.');
    const c = JSON.parse(Buffer.from(b!, 'base64url').toString());
    expect(c.iss).toBe('4242');
    expect(c.exp - c.iat).toBeLessThanOrEqual(600);
  });
  it('says plainly when no app is connected', async () => {
    const { c } = await owner();
    expect((await c.get('/api/github/repos')).json).toEqual({ connected: false, repos: [] });
    const r = await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77 });
    expect(r.status).toBe(409);
  });
});

describe('projects', () => {
  it('creates a project for a repo the app can reach, with your own folder, and keeps a dossier', async () => {
    gh.connect(t.app);
    const { c, b } = await owner();
    const repos = (await c.get('/api/github/repos')).json;
    expect(repos.repos).toEqual([expect.objectContaining({ installationId: 77, fullName: 'acme/shop', defaultBranch: 'main' })]);
    expect((await c.post('/api/projects', { name: 'Nope', repo: 'acme/other', installationId: 77 })).status).toBe(400);
    expect((await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77, bridgeId: b.p.bridgeId, folderId: 'nope' })).status).toBe(400);
    const id = (await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77, bridgeId: b.p.bridgeId, folderId: 'f1' })).json.id;
    const p = (await c.get(`/api/projects/${id}`)).json;
    expect(p.project).toMatchObject({ name: 'Shop', repo: 'acme/shop', defaultBranch: 'main', role: 'owner', myFolder: { label: 'shop', online: true } });
    expect(p.project.rules).toMatchObject({ ciRequired: true, merge: { mode: 'hold' }, mergeMethod: 'squash' });
    expect((await c.get('/api/projects')).json.projects).toHaveLength(1);
    expect((await c.get(`/api/projects/${id}/dossier`)).json.entries[0].text).toContain('acme/shop');
  });

  it('is private: others get 404 until added; viewers can’t change things; sealed rules need a fresh check', async () => {
    gh.connect(t.app);
    const { c } = await owner();
    const id = (await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77 })).json.id;
    const asha = await invite(c, 'member', 'asha');
    expect((await asha.c.get(`/api/projects/${id}`)).status).toBe(404);
    expect((await asha.c.get('/api/projects')).json.projects).toEqual([]);
    expect((await c.post(`/api/projects/${id}/members`, { username: 'asha', role: 'viewer' })).status).toBe(200);
    expect((await asha.c.get(`/api/projects/${id}`)).status).toBe(200);
    expect((await asha.c.post(`/api/projects/${id}/dossier`, { text: 'hi' })).status).toBe(403);
    expect((await asha.c.patch(`/api/projects/${id}`, { name: 'x' })).status).toBe(403);

    const rules = (await c.get(`/api/projects/${id}`)).json.project.rules;
    // Seal needs step-up; the session from setup counts as fresh.
    expect((await c.post(`/api/projects/${id}/seal`, { sealed: true })).status).toBe(200);
    expect((await c.patch(`/api/projects/${id}`, { rules: { ...rules, ciRequired: false } })).status).toBe(200);
    markStepUpFor(t.app, c, 0); // the check is now old
    expect((await c.patch(`/api/projects/${id}`, { rules: { ...rules, ciRequired: true } })).json.error).toBe('step_up_required');
    expect((await c.patch(`/api/projects/${id}`, { name: 'Shop 2' })).status).toBe(200); // the name isn't a rule
    const dossier = (await c.get(`/api/projects/${id}/dossier?q=sealed`)).json.entries;
    expect(dossier.map((e: { text: string }) => e.text).join('|')).toContain('Rules changed: ciRequired (sealed project)');
    expect((await c.patch(`/api/projects/${id}`, { rules: { ...rules, healthUrl: 'http://x.test' } })).status).toBe(400);
  });

  it('each member points at their own folder on their own Bridge only', async () => {
    gh.connect(t.app);
    const { c, b } = await owner();
    const id = (await c.post('/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77 })).json.id;
    const asha = await invite(c, 'member', 'asha');
    await c.post(`/api/projects/${id}/members`, { username: 'asha', role: 'member' });
    expect((await asha.c.req('PUT', `/api/projects/${id}/folder`, { bridgeId: b.p.bridgeId, folderId: 'f1' })).status).toBe(400);
    expect((await c.req('PUT', `/api/projects/${id}/folder`, { bridgeId: b.p.bridgeId, folderId: 'f1' })).status).toBe(200);
  });
});
