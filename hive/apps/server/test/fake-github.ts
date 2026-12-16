// A fake GitHub for tests: the REST calls Hive makes, backed by real bare git repositories on disk.
// Nothing here talks to github.com.
import { createVerify, generateKeyPairSync, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { deriveKey, seal } from '../src/lib/crypto.js';
import { setSetting } from '../src/lib/settings.js';

export const GH_API = 'https://api.github.test';
/** The cloud box's OAuth app, as tests register it. */
export const BOX_CLIENT = 'Ov23liBoxClient01';
export const BOX_SECRET_VALUE = 'box0secret0value0abcdef0123456789';
type Keys = { publicKey: Uint8Array; privateKey: Uint8Array };
const sodium = createRequire(import.meta.url)('libsodium-wrappers') as {
  ready: Promise<void>; crypto_box_keypair(): Keys; crypto_box_seal_open(c: Uint8Array, pk: Uint8Array, sk: Uint8Array): Uint8Array;
  from_base64(s: string, v: number): Uint8Array; to_base64(b: Uint8Array, v: number): string; to_string(b: Uint8Array): string; base64_variants: { ORIGINAL: number };
};
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();

type Check = { name: string; conclusion: 'success' | 'failure' | null; title?: string; summary?: string; annotations?: { path: string; line: number; message: string }[] };
type Pull = { number: number; title: string; head: string; base: string; body: string; state: 'open' | 'closed'; merged: boolean; mergeSha: string | null; user?: string; createdAt?: number };

export class FakeGitHub {
  readonly root = mkdtempSync(join(tmpdir(), 'hive-gh-'));
  readonly gitBase = join(this.root, 'remotes');
  readonly keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly appId = 4242;
  readonly webhookSecret = 'whsec-test';
  /** The app's webhook address, as GitHub has it. */
  hookUrl = 'https://new.hivedev.in/api/github/webhook';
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
  /** People signed in to the app (user-to-server tokens), and what they asked of Copilot. */
  userTokens = new Map<string, string>();
  userTokenTtl = 8 * 3600;
  refreshes = 0;
  issues: { repo: string; number: number; title: string; body: string; assignees: string[]; by: string; agentAssignment?: Record<string, unknown> }[] = [];
  /** A fake Copilot cloud agent: opens a pull request for issues assigned to it, and answers @copilot comments with commits. */
  copilot = { enabled: true, secret: false, answered: 0 };
  private nextIssue = 100;
  private nextPull(list: Pull[]) { return list.length + 1; }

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
  /** git's own plumbing, with a throwaway index: like GitHub's create-a-tree call. */
  writeTree(repo: string, base: string, entries: { path: string; content?: string; sha?: string | null }[]) {
    const bare = this.bare(repo);
    const env = { ...process.env, GIT_INDEX_FILE: join(this.root, `idx-${Math.random().toString(36).slice(2)}`) };
    const run = (args: string[], input?: string) => execFileSync('git', args, { cwd: bare, env, input, encoding: 'utf8' }).trim();
    run(['read-tree', base]);
    for (const e of entries) {
      if (e.content !== undefined) run(['update-index', '--add', '--cacheinfo', `100644,${run(['hash-object', '-w', '--stdin'], e.content)},${e.path}`]);
      else run(['update-index', '--force-remove', e.path]);
    }
    return run(['write-tree']);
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
  pullFiles(repo: string, p: Pull) { return this.filesBetween(repo, `${p.base}...${p.head}`); }
  filesBetween(repo: string, range: string) {
    const bare = this.bare(repo);
    const status: Record<string, string> = { A: 'added', M: 'modified', D: 'removed', R: 'renamed' };
    const names = git(bare, 'diff', '--name-status', range).split('\n').filter(Boolean).map((l) => l.split('\t'));
    const counts = new Map(git(bare, 'diff', '--numstat', range).split('\n').filter(Boolean).map((l) => { const [a, d, f] = l.split('\t'); return [f!, { a: Number(a), d: Number(d) }]; }));
    return names.map(([st, file]) => {
      const patch = git(bare, 'diff', range, '--', file!).split('\n');
      const at = patch.findIndex((l) => l.startsWith('@@'));
      return { filename: file, status: status[st![0]!] ?? 'modified', additions: counts.get(file!)?.a ?? 0, deletions: counts.get(file!)?.d ?? 0, patch: at >= 0 ? patch.slice(at).join('\n') : undefined };
    });
  }

  /** Commits to a branch of the bare repo (made from `from` if new), as Copilot would push. */
  commitTo(repo: string, branch: string, from: string, change: (work: string) => void, msg: string, author = 'Copilot') {
    const work = mkdtempSync(join(this.root, 'cp-'));
    git(work, 'clone', '-q', this.bare(repo), '.');
    if (this.sha(repo, branch)) git(work, 'checkout', '-q', branch); else git(work, 'checkout', '-q', '-b', branch, `origin/${from}`);
    change(work);
    git(work, 'add', '-A');
    git(work, '-c', `user.name=${author}`, '-c', 'user.email=copilot@github.test', 'commit', '-q', '--allow-empty', '-m', msg);
    git(this.bare(repo), 'fetch', '-q', work, `+${branch}:${branch}`);
    return git(work, 'rev-parse', 'HEAD');
  }

  private copilotStarts(repo: string, issue: { number: number; title: string }) {
    const branch = `copilot/fix-${issue.number}`;
    this.commitTo(repo, branch, 'main', () => undefined, 'Initial plan');
    const list = this.pulls.get(repo) ?? []; this.pulls.set(repo, list);
    const pr: Pull = { number: this.nextIssue++, title: `[WIP] ${issue.title}`, head: branch, base: 'main', body: `Fixes #${issue.number}.\n\nWorking on it.`, state: 'open', merged: false, mergeSha: null, user: 'Copilot', createdAt: Date.now() };
    list.push(pr);
    setTimeout(() => {
      this.commitTo(repo, branch, 'main', (w) => {
        writeFileSync(join(w, 'src', 'cart.js'), `${readFileSync(join(w, 'src', 'cart.js'), 'utf8')}export const discount = (t, code) => code === 'TEN' ? Math.round(t * 90) / 100 : t;\n`);
        writeFileSync(join(w, 'test', 'discount.test.js'), "import { discount } from '../src/cart.js';\nit('applies TEN', () => {\n  expect(discount(10, 'TEN')).toBe(9);\n});\n");
        if (this.copilot.secret) writeFileSync(join(w, 'config.js'), "export const key = 'AKIAIOSFODNN7EXAMPLQ';\n");
      }, 'Add discount codes');
      pr.title = issue.title; pr.body = `Fixes #${issue.number}.\n\nAdds discount() and a test.`;
    }, 30);
  }

  private copilotAnswers(repo: string, pr: Pull, text: string) {
    this.copilot.answered++;
    setTimeout(() => this.commitTo(repo, pr.head, pr.base, (w) => {
      if (/secret/i.test(text)) { try { rmSync(join(w, 'config.js')); } catch { /* already gone */ } }
      else writeFileSync(join(w, `fix-${this.copilot.answered}.txt`), 'fixed\n');
    }, /secret/i.test(text) ? 'Remove the secret' : 'Address feedback'), 30);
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

  // ── Codespaces, for the cloud box: an OAuth app (classic token, `codespace` scope) and the box itself ──
  boxScope = 'codespace';
  boxTokens = new Set<string>();
  codespaces = new Map<string, { name: string; state: string; repo: string; ref: string; devcontainer: string; machine: string; idle: number; displayName: string }>();
  codespaceSecrets = new Map<string, { encrypted: string; keyId: string; repos: number[] }>();
  /** Called when a box is created or started: tests pair or connect a fake Bridge here. */
  onCodespaceStart: ((name: string) => void) | null = null;
  private sodiumKeys: { publicKey: Uint8Array; privateKey: Uint8Array } | null = null;

  /** Opens a Codespaces secret the way GitHub does (tests check what Hive sealed). */
  async openSecret(name: string) {
    const s = this.codespaceSecrets.get(name);
    if (!s || !this.sodiumKeys) return null;
    await sodium.ready;
    return sodium.to_string(sodium.crypto_box_seal_open(sodium.from_base64(s.encrypted, sodium.base64_variants.ORIGINAL), this.sodiumKeys.publicKey, this.sodiumKeys.privateKey));
  }

  private boxOAuth(body: Record<string, string>, json: (x: unknown, status?: number) => Response) {
    if (body.client_secret !== BOX_SECRET_VALUE) return json({ error: 'incorrect_client_credentials' });
    if (body.code !== 'box-code') return json({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' });
    const t = `gho_${Math.random().toString(36).slice(2)}`;
    this.boxTokens.add(t);
    return json({ access_token: t, scope: this.boxScope, token_type: 'bearer' });
  }

  private async codespacesApi(token: string, method: string, p: string, body: Record<string, unknown>, json: (x: unknown, status?: number) => Response) {
    if (!this.boxTokens.has(token)) return json({ message: 'Bad credentials' }, 401);
    let m: RegExpMatchArray | null;
    if (p === '/user') return json({ login: 'box-user', id: 9 });
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)$/))) return json({ id: 555, full_name: m[1] });
    if (p === '/user/codespaces/secrets/public-key') {
      await sodium.ready;
      const keys = (this.sodiumKeys ??= sodium.crypto_box_keypair());
      return json({ key_id: 'k1', key: sodium.to_base64(keys.publicKey, sodium.base64_variants.ORIGINAL) });
    }
    if ((m = p.match(/^\/user\/codespaces\/secrets\/([A-Z_]+)$/))) {
      if (method === 'PUT') { this.codespaceSecrets.set(m[1]!, { encrypted: String(body.encrypted_value), keyId: String(body.key_id), repos: body.selected_repository_ids as number[] }); return new Response(null, { status: 201 }); }
      if (method === 'DELETE') return this.codespaceSecrets.delete(m[1]!) ? new Response(null, { status: 204 }) : json({ message: 'Not Found' }, 404);
    }
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/codespaces$/)) && method === 'POST') {
      const name = `box-${this.codespaces.size + 1}-x7k`;
      this.codespaces.set(name, { name, state: 'Starting', repo: m[1]!, ref: String(body.ref), devcontainer: String(body.devcontainer_path), machine: String(body.machine), idle: Number(body.idle_timeout_minutes), displayName: String(body.display_name) });
      this.onCodespaceStart?.(name);
      return json(this.csView(name), 201);
    }
    if ((m = p.match(/^\/user\/codespaces\/([^/]+)(\/start|\/stop)?$/))) {
      const cs = this.codespaces.get(decodeURIComponent(m[1]!));
      if (!cs) return json({ message: 'Not Found' }, 404);
      if (m[2] === '/start') { cs.state = 'Available'; this.onCodespaceStart?.(cs.name); return json(this.csView(cs.name)); }
      if (m[2] === '/stop') { cs.state = 'Shutdown'; return json(this.csView(cs.name)); }
      if (method === 'DELETE') { this.codespaces.delete(cs.name); return new Response(null, { status: 202 }); }
      return json(this.csView(cs.name));
    }
    return json({ message: 'Not Found' }, 404);
  }
  private csView(name: string) {
    const c = this.codespaces.get(name)!;
    return { name: c.name, state: c.state, web_url: `https://${c.name}.github.dev`, machine: { name: c.machine }, last_used_at: new Date().toISOString() };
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
      if (p === '/app/hook/config') {
        this.verifyJwt(auth);
        if (method === 'PATCH') this.hookUrl = String(body.url);
        return json({ url: this.hookUrl, content_type: 'json', insecure_ssl: '0' });
      }
      if (p === '/app/installations') { this.verifyJwt(auth); return json(this.installations.map(({ id, account }) => ({ id, account }))); }
      if ((m = p.match(/^\/app\/installations\/(\d+)\/access_tokens$/))) {
        this.verifyJwt(auth);
        this.tokensIssued.push({ installation: Number(m[1]), repos: body.repositories, permissions: body.permissions });
        return json({ token: `ghs_${m[1]}_${Math.random().toString(36).slice(2)}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }, 201);
      }
      if (p === '/login/oauth/access_token' && method === 'POST' && body.client_id === BOX_CLIENT) return this.boxOAuth(body, json);
      if (auth.startsWith('Bearer gho_')) return await this.codespacesApi(auth.slice(7), method, p, body, json);
      if (p === '/login/oauth/access_token' && method === 'POST') {
        if (body.client_id !== 'Iv1' || body.client_secret !== 'x') return json({ error: 'incorrect_client_credentials' });
        const ok = body.code === 'good-code' || (body.grant_type === 'refresh_token' && [...this.userTokens.values()].includes(body.refresh_token));
        if (!ok) return json({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' });
        if (body.grant_type === 'refresh_token') this.refreshes++;
        const n = Math.random().toString(36).slice(2);
        this.userTokens.set(`ghu_${n}`, `ghr_${n}`);
        return json({ access_token: `ghu_${n}`, expires_in: this.userTokenTtl, refresh_token: `ghr_${n}`, refresh_token_expires_in: 15_897_600, token_type: 'bearer' });
      }
      if (auth.startsWith('token ghu_')) {
        if (!this.userTokens.has(auth.slice(6))) return json({ message: 'Bad credentials' }, 401);
        if (p === '/user') return json({ login: 'owner', id: 1 });
        const um = p.match(/^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+)\/comments)?$/);
        if (!um || method !== 'POST' || !this.installations.some((i) => i.repos.includes(um[1]!))) return json({ message: 'Resource not accessible by integration' }, 403);
        const repo = um[1]!;
        if (um[2]) {
          const n = Number(um[2]);
          this.comments.push({ repo, n, body: body.body });
          const pr = (this.pulls.get(repo) ?? []).find((x) => x.number === n);
          if (pr?.user === 'Copilot' && this.copilot.enabled && /@copilot\b/.test(body.body)) this.copilotAnswers(repo, pr, body.body);
          return json({ id: this.comments.length }, 201);
        }
        const issue = { repo, number: this.nextIssue++, title: body.title, body: body.body, assignees: body.assignees ?? [], by: 'owner', agentAssignment: body.agent_assignment };
        this.issues.push(issue);
        if (issue.assignees.includes('copilot-swe-agent[bot]') && this.copilot.enabled) setTimeout(() => this.copilotStarts(repo, issue), 10);
        return json({ number: issue.number, html_url: `https://github.test/${repo}/issues/${issue.number}` }, 201);
      }
      if (!auth.startsWith('token ghs_')) return json({ message: 'Bad credentials' }, 401);
      const inst = this.installations.find((i) => auth.startsWith(`token ghs_${i.id}_`))!;
      if (p === '/graphql' && method === 'POST' && String(body.query).includes('revertPullRequest')) {
        for (const [repo, list] of this.pulls) {
          const pr = list.find((x) => `PR_${repo}_${x.number}` === body.variables?.id);
          if (!pr?.mergeSha) continue;
          const branch = `revert-${pr.number}-${Math.random().toString(36).slice(2, 6)}`;
          const sha = this.commitTo(repo, branch, pr.base, (w) => git(w, 'revert', '--no-commit', pr.mergeSha!), `Revert "${pr.title}"`, 'GitHub');
          const rv: Pull = { number: this.nextIssue++, title: body.variables.title ?? `Revert "${pr.title}"`, head: branch, base: pr.base, body: body.variables.body ?? '', state: 'open', merged: false, mergeSha: null, user: 'hive-test[bot]', createdAt: Date.now() };
          list.push(rv);
          return json({ data: { revertPullRequest: { revertPullRequest: { number: rv.number, url: `https://github.test/${repo}/pull/${rv.number}`, headRefOid: sha } } } });
        }
        return json({ errors: [{ message: 'Could not resolve to a merged PullRequest.' }] });
      }
      if (p === '/installation/repositories') return json({ repositories: inst.repos.map((r) => ({ full_name: r, default_branch: 'main', private: true, html_url: `https://github.test/${r}` })) });
      if (!(m = p.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/))) return json({ message: 'Not Found' }, 404);
      const repo = m[1]!, rest = m[2] ?? '';
      if (!inst.repos.includes(repo)) return json({ message: 'Not Found' }, 404);
      if (rest === '') return json({ full_name: repo, default_branch: 'main' });
      if ((m = rest.match(/^\/git\/ref\/heads\/(.+)$/))) { const s = this.sha(repo, decodeURIComponent(m[1]!)); return s ? json({ object: { sha: s } }) : json({ message: 'Not Found' }, 404); }
      // Git data, for the Builder: read a tree and blobs, write a tree, a commit and a branch.
      if ((m = rest.match(/^\/git\/trees\/([^?]+)$/)) && method === 'GET') {
        const lines = git(this.bare(repo), 'ls-tree', '-r', '-l', decodeURIComponent(m[1]!)).split('\n').filter(Boolean);
        return json({ tree: lines.map((l) => { const [meta, path] = l.split('\t'); const [mode, type, sha, size] = meta!.split(/\s+/); return { path, mode, type, sha, size: Number(size) }; }) });
      }
      if ((m = rest.match(/^\/git\/blobs\/([0-9a-f]{40})$/))) return json({ content: execFileSync('git', ['cat-file', 'blob', m[1]!], { cwd: this.bare(repo) }).toString('base64'), encoding: 'base64' });
      if ((m = rest.match(/^\/git\/commits\/([0-9a-f]{40})$/)) && method === 'GET') return json({ sha: m[1], tree: { sha: git(this.bare(repo), 'rev-parse', `${m[1]}^{tree}`) } });
      if (rest === '/git/trees' && method === 'POST') return json({ sha: this.writeTree(repo, body.base_tree, body.tree) }, 201);
      if (rest === '/git/commits' && method === 'POST') return json({ sha: git(this.bare(repo), 'commit-tree', body.tree, ...body.parents.flatMap((p: string) => ['-p', p]), '-m', body.message) }, 201);
      if (rest === '/git/refs' && method === 'POST') { git(this.bare(repo), 'update-ref', body.ref, body.sha); return json({ ref: body.ref }, 201); }
      if ((m = rest.match(/^\/git\/refs\/heads\/(.+)$/)) && method === 'PATCH') { git(this.bare(repo), 'update-ref', `refs/heads/${decodeURIComponent(m[1]!)}`, body.sha); return json({ ok: true }); }
      const view = (pr: Pull) => ({ number: pr.number, title: pr.title, body: pr.body, state: pr.state, merged: pr.merged, merge_commit_sha: pr.mergeSha, node_id: `PR_${repo}_${pr.number}`, user: { login: pr.user ?? 'hive-test[bot]' }, created_at: new Date(pr.createdAt ?? 0).toISOString(), head: { sha: this.sha(repo, pr.head), ref: pr.head }, base: { sha: this.sha(repo, pr.base), ref: pr.base }, html_url: `https://github.test/${repo}/pull/${pr.number}` });
      if (rest === '/pulls' && method === 'GET') return json([...(this.pulls.get(repo) ?? [])].reverse().filter((x) => url.searchParams.get('state') === 'all' || x.state === 'open').map(view));
      if ((m = rest.match(/^\/compare\/([^.]+)\.\.\.(.+)$/))) {
        const [b, h] = [decodeURIComponent(m[1]!), decodeURIComponent(m[2]!)];
        return json({ merge_base_commit: { sha: git(this.bare(repo), 'merge-base', b, h) }, files: this.filesBetween(repo, `${b}...${h}`) });
      }
      if (rest === '/pulls' && method === 'POST') {
        if (!this.sha(repo, body.head)) return json({ message: 'Validation Failed: head not found' }, 422);
        const list = this.pulls.get(repo) ?? []; this.pulls.set(repo, list);
        const pr: Pull = { number: this.nextPull(list), title: body.title, head: body.head, base: body.base, body: body.body, state: 'open', merged: false, mergeSha: null };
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
        return json(view(pr));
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
