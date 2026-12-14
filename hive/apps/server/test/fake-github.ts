// A fake GitHub for tests: the REST calls Hive makes, backed by real bare git repositories on disk.
// Nothing here talks to github.com.
import { createVerify, generateKeyPairSync, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { deriveKey, seal } from '../src/lib/crypto.js';
import { setSetting } from '../src/lib/settings.js';

export const GH_API = 'https://api.github.test';
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();

type Check = { name: string; conclusion: 'success' | 'failure' | null; title?: string; summary?: string; annotations?: { path: string; line: number; message: string }[] };
type Pull = { number: number; title: string; head: string; base: string; body: string; state: 'open' | 'closed'; merged: boolean; mergeSha: string | null };

export class FakeGitHub {
  readonly root = mkdtempSync(join(tmpdir(), 'hive-gh-'));
  readonly gitBase = join(this.root, 'remotes');
  readonly keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly appId = 4242;
  readonly webhookSecret = 'whsec-test';
  installations = [{ id: 77, account: { login: 'acme' }, repos: ['acme/shop'] }];
  pulls = new Map<string, Pull[]>();
  /** Status https://shop.test/health answers with. */
  health = 200;
  comments: { repo: string; n: number; body: string }[] = [];
  tokensIssued: { installation: number; repos?: string[]; permissions?: Record<string, string> }[] = [];
  /** CI per head SHA, in push order: each push takes the next plan; the last one repeats. */
  ciPlan: Check[][] = [[{ name: 'test', conclusion: 'success' }]];
  ciBySha = new Map<string, Check[]>();
  dependencyGraph: unknown[] | null = null;
  /** Make a merge fail like branch protection does. */
  protectMerge: string | null = null;
  calls: string[] = [];

  constructor() {
    mkdirSync(this.gitBase, { recursive: true });
    for (const i of this.installations) for (const r of i.repos) this.createRepo(r);
  }

  /** A bare remote with one commit on main: a package.json and a passing test. */
  createRepo(fullName: string) {
    const bare = this.bare(fullName);
    mkdirSync(bare, { recursive: true });
    git(bare, 'init', '-q', '--bare', '-b', 'main');
    const work = mkdtempSync(join(this.root, 'seed-'));
    git(work, 'init', '-q', '-b', 'main');
    writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'shop', scripts: { test: 'node test.js' } }, null, 2));
    mkdirSync(join(work, 'src'));
    writeFileSync(join(work, 'src', 'cart.js'), 'export const total = (items) => items.reduce((s, i) => s + i.price, 0);\n');
    mkdirSync(join(work, 'test'));
    writeFileSync(join(work, 'test', 'cart.test.js'), "import { total } from '../src/cart.js';\nit('adds prices', () => {\n  expect(total([{ price: 2 }, { price: 3 }])).toBe(5);\n});\n");
    git(work, 'add', '.'); git(work, 'commit', '-q', '-m', 'init');
    git(bare, 'fetch', '-q', work, 'main:main');
    return bare;
  }
  bare(fullName: string) { return join(this.gitBase, `${fullName}.git`); }
  sha(fullName: string, ref: string) { try { return git(this.bare(fullName), 'rev-parse', ref); } catch { return null; } }

  /** Puts the app record (with this fake's private key) into Hive, as the manifest flow would. */
  connect(app: FastifyInstance) {
    const pem = this.keys.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const sealed = seal(deriveKey(app.hive.instanceKey, 'github-app'), Buffer.from(JSON.stringify({ pem, webhookSecret: this.webhookSecret, clientSecret: 'x' })), 'github-app').toString('base64');
    setSetting(app.hive.db, 'github.app', { id: this.appId, slug: 'hive-test', owner: 'acme', htmlUrl: 'https://github.test/apps/hive-test', clientId: 'Iv1', sealed, createdAt: Date.now() });
  }

  /** Signs a webhook body like GitHub. */
  sign(body: string) { return 'sha256=' + createHmac('sha256', this.webhookSecret).update(body).digest('hex'); }

  private verifyJwt(auth: string) {
    const [h, b, s] = auth.replace(/^Bearer /, '').split('.');
    const ok = createVerify('RSA-SHA256').update(`${h}.${b}`).verify(this.keys.publicKey, Buffer.from(s!, 'base64url'));
    const claims = JSON.parse(Buffer.from(b!, 'base64url').toString());
    if (!ok || claims.iss !== String(this.appId) || claims.exp * 1000 < Date.now()) throw new Error('bad jwt');
  }

  checksFor(repo: string, sha: string): Check[] {
    if (!this.ciBySha.has(sha)) {
      const plan = this.ciPlan.length > 1 ? this.ciPlan.shift()! : this.ciPlan[0]!;
      this.ciBySha.set(sha, plan);
    }
    return this.ciBySha.get(sha)!;
  }

  /** A PR's files the way GitHub lists them: status, line counts and the patch without the diff header. */
  pullFiles(repo: string, p: Pull) {
    const bare = this.bare(repo), range = `${p.base}...${p.head}`;
    const status: Record<string, string> = { A: 'added', M: 'modified', D: 'removed', R: 'renamed' };
    const names = git(bare, 'diff', '--name-status', range).split('\n').filter(Boolean).map((l) => l.split('\t'));
    const counts = new Map(git(bare, 'diff', '--numstat', range).split('\n').filter(Boolean).map((l) => { const [a, d, f] = l.split('\t'); return [f!, { a: Number(a), d: Number(d) }]; }));
    return names.map(([st, file]) => {
      const patch = git(bare, 'diff', range, '--', file!).split('\n');
      const at = patch.findIndex((l) => l.startsWith('@@'));
      return { filename: file, status: status[st![0]!] ?? 'modified', additions: counts.get(file!)?.a ?? 0, deletions: counts.get(file!)?.d ?? 0, patch: at >= 0 ? patch.slice(at).join('\n') : undefined };
    });
  }

  /** Squash or merge a PR inside the bare repo, the way GitHub would. */
  private mergePull(repo: string, p: Pull, method: string) {
    const work = mkdtempSync(join(this.root, 'merge-'));
    git(work, 'clone', '-q', this.bare(repo), '.');
    git(work, 'checkout', '-q', p.base);
    if (method === 'squash') { git(work, 'merge', '--squash', `origin/${p.head}`); git(work, 'commit', '-q', '-m', `${p.title} (#${p.number})`); }
    else git(work, 'merge', '--no-ff', '-q', '-m', `Merge #${p.number}`, `origin/${p.head}`);
    git(this.bare(repo), 'fetch', '-q', work, `${p.base}:${p.base}`);
    return git(work, 'rev-parse', 'HEAD');
  }

  fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === 'https://shop.test') return new Response('', { status: this.health }); // the project's health URL
    if (url.origin !== GH_API) return new Response('not found', { status: 404 });
    const method = (init?.method ?? 'GET').toUpperCase();
    const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const p = url.pathname;
    this.calls.push(`${method} ${p}`);
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    let m: RegExpMatchArray | null;
    try {
      if (p === '/app/installations') { this.verifyJwt(auth); return json(this.installations.map(({ id, account }) => ({ id, account }))); }
      if ((m = p.match(/^\/app\/installations\/(\d+)\/access_tokens$/))) {
        this.verifyJwt(auth);
        this.tokensIssued.push({ installation: Number(m[1]), repos: body.repositories, permissions: body.permissions });
        return json({ token: `ghs_${m[1]}_${Math.random().toString(36).slice(2)}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }, 201);
      }
      if (!auth.startsWith('token ghs_')) return json({ message: 'Bad credentials' }, 401);
      const inst = this.installations.find((i) => auth.startsWith(`token ghs_${i.id}_`))!;
      if (p === '/installation/repositories') return json({ repositories: inst.repos.map((r) => ({ full_name: r, default_branch: 'main', private: true, html_url: `https://github.test/${r}` })) });
      if (!(m = p.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/))) return json({ message: 'Not Found' }, 404);
      const repo = m[1]!, rest = m[2] ?? '';
      if (!inst.repos.includes(repo)) return json({ message: 'Not Found' }, 404);
      if (rest === '') return json({ full_name: repo, default_branch: 'main' });
      if ((m = rest.match(/^\/git\/ref\/heads\/(.+)$/))) { const s = this.sha(repo, decodeURIComponent(m[1]!)); return s ? json({ object: { sha: s } }) : json({ message: 'Not Found' }, 404); }
      if (rest === '/pulls' && method === 'POST') {
        if (!this.sha(repo, body.head)) return json({ message: 'Validation Failed: head not found' }, 422);
        const list = this.pulls.get(repo) ?? []; this.pulls.set(repo, list);
        const pr: Pull = { number: list.length + 1, title: body.title, head: body.head, base: body.base, body: body.body, state: 'open', merged: false, mergeSha: null };
        list.push(pr);
        return json({ number: pr.number, html_url: `https://github.test/${repo}/pull/${pr.number}`, head: { sha: this.sha(repo, body.head) } }, 201);
      }
      if ((m = rest.match(/^\/pulls\/(\d+)\/files$/))) {
        const pr = (this.pulls.get(repo) ?? []).find((x) => x.number === Number(m![1]));
        if (!pr) return json({ message: 'Not Found' }, 404);
        return json(this.pullFiles(repo, pr));
      }
      if ((m = rest.match(/^\/pulls\/(\d+)(\/merge)?$/))) {
        const pr = (this.pulls.get(repo) ?? []).find((x) => x.number === Number(m![1]));
        if (!pr) return json({ message: 'Not Found' }, 404);
        if (m[2] && method === 'PUT') {
          if (this.protectMerge) return json({ message: this.protectMerge }, 405);
          if (body.sha && body.sha !== this.sha(repo, pr.head)) return json({ message: 'Head branch was modified. Review and try the merge again.' }, 409);
          pr.mergeSha = this.mergePull(repo, pr, body.merge_method ?? 'merge'); pr.merged = true; pr.state = 'closed';
          return json({ merged: true, sha: pr.mergeSha });
        }
        if (method === 'PATCH') { Object.assign(pr, body); return json({ number: pr.number, state: pr.state }); }
        return json({ number: pr.number, state: pr.state, merged: pr.merged, merge_commit_sha: pr.mergeSha, head: { sha: this.sha(repo, pr.head), ref: pr.head }, html_url: `https://github.test/${repo}/pull/${pr.number}` });
      }
      if ((m = rest.match(/^\/issues\/(\d+)\/comments$/))) { this.comments.push({ repo, n: Number(m[1]), body: body.body }); return json({ id: this.comments.length }, 201); }
      if ((m = rest.match(/^\/commits\/([0-9a-f]{40})\/check-runs$/))) {
        const checks = this.checksFor(repo, m[1]!);
        return json({ check_runs: checks.map((c, i) => ({ id: i + 1, name: c.name, status: c.conclusion ? 'completed' : 'in_progress', conclusion: c.conclusion, html_url: `https://github.test/${repo}/runs/${i + 1}`, output: { title: c.title ?? null, summary: c.summary ?? null, text: null, annotations_count: c.annotations?.length ?? 0 } })) });
      }
      if ((m = rest.match(/^\/commits\/([0-9a-f]{40})\/status$/))) return json({ state: 'success', statuses: [] });
      if ((m = rest.match(/^\/check-runs\/(\d+)\/annotations$/))) {
        const all = [...this.ciBySha.values()].flat(); // ids are per SHA; good enough for tests
        const c = all.filter((x) => x.annotations).at(-1);
        return json((c?.annotations ?? []).map((a) => ({ path: a.path, start_line: a.line, annotation_level: 'failure', message: a.message })));
      }
      if (rest.startsWith('/dependency-graph/compare/')) return this.dependencyGraph ? json(this.dependencyGraph) : json({ message: 'Dependency graph not enabled' }, 403);
      return json({ message: 'Not Found' }, 404);
    } catch (e) {
      return json({ message: (e as Error).message }, 401);
    }
  }) as typeof fetch;
}
