import { createSign } from 'node:crypto';
import type { Hive } from '../app.js';
import { deriveKey, open } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../lib/settings.js';

export type AppRecord = { id: number; slug: string; owner: string; htmlUrl: string; clientId: string; sealed: string; createdAt: number };
export type AppSecrets = { pem: string; webhookSecret: string; clientSecret: string };

export const appRecord = (hive: Hive) => getSetting<AppRecord>(hive.db, 'github.app');
export function appSecrets(hive: Hive, r: AppRecord): AppSecrets {
  return JSON.parse(open(deriveKey(hive.instanceKey, 'github-app'), Buffer.from(r.sealed, 'base64'), 'github-app').toString('utf8'));
}

const b64u = (x: string | Buffer) => Buffer.from(x).toString('base64url');

/** The app's own identity: a JWT signed with its private key, valid 9 minutes (GitHub allows 10). */
export function appJwt(appId: number, pem: string, now = Date.now()) {
  const iat = Math.floor(now / 1000) - 60; // allow for clock drift
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iat, exp: iat + 9 * 60, iss: String(appId) }));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(pem);
  return `${head}.${body}.${b64u(sig)}`;
}

type Tok = { token: string; expiresAt: number };
const tokens = new WeakMap<Hive, Map<string, Tok>>();

export class GitHubError extends HttpError {
  constructor(public httpStatus: number, msg: string) { super(502, 'github', msg); }
}

/** GitHub calls for one installation, limited to one repository when `repo` is given. Tokens stay in memory. */
export class GitHub {
  constructor(private hive: Hive, public installationId: number, public repo?: string) {}

  static connected(hive: Hive) { return !!appRecord(hive); }

  private app() {
    const r = appRecord(this.hive);
    if (!r) throw new HttpError(409, 'no_github', 'Connect the GitHub App first (Admin panel → GitHub).');
    return { r, s: appSecrets(this.hive, r) };
  }

  private async raw(method: string, path: string, auth: string, body?: unknown) {
    const res = await this.hive.fetch(`${this.hive.config.githubApi}${path}`, {
      method,
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hive-server', 'X-GitHub-Api-Version': '2022-11-28', Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    if (!res.ok) throw new GitHubError(res.status, `GitHub said ${res.status}: ${String(json?.message ?? text).slice(0, 300)}`);
    return json;
  }

  /** As a person, with their own user-to-server token (Copilot only works for people, not apps). */
  asUser(token: string, method: string, path: string, body?: unknown) { return this.raw(method, path, `token ${token}`, body); }

  /** As the app itself (JWT). */
  asApp(method: string, path: string, body?: unknown) {
    const { r, s } = this.app();
    return this.raw(method, path, `Bearer ${appJwt(r.id, s.pem)}`, body);
  }

  /** A 1-hour installation token, limited to this repository; reused until 5 minutes before it ends. */
  async token(): Promise<Tok> {
    let m = tokens.get(this.hive);
    if (!m) { m = new Map(); tokens.set(this.hive, m); }
    const k = `${this.installationId}:${this.repo ?? '*'}`;
    const t = m.get(k);
    if (t && t.expiresAt - Date.now() > 5 * 60_000) return t;
    // With no repository, the token can only list what the app may reach (metadata), nothing more.
    const body = this.repo ? { repositories: [this.repo.split('/')[1]] } : { permissions: { metadata: 'read' } };
    const j = await this.asApp('POST', `/app/installations/${this.installationId}/access_tokens`, body);
    const fresh = { token: String(j.token), expiresAt: Date.parse(j.expires_at) || Date.now() + 3600_000 };
    m.set(k, fresh);
    return fresh;
  }

  async call(method: string, path: string, body?: unknown) {
    return this.raw(method, path, `token ${(await this.token()).token}`, body);
  }

  private r() { if (!this.repo) throw new Error('No repository'); return `/repos/${this.repo}`; }

  // ── Calls the pipeline uses ──
  listInstallations = async () => (await this.asApp('GET', '/app/installations?per_page=100')) as { id: number; account: { login: string } }[];
  async listRepos() {
    const j = await this.call('GET', '/installation/repositories?per_page=100');
    return (j.repositories as any[]).map((x) => ({ fullName: String(x.full_name), defaultBranch: String(x.default_branch ?? 'main'), private: !!x.private, htmlUrl: String(x.html_url) }));
  }
  getRepo = () => this.call('GET', this.r());
  branchSha = async (branch: string) => String((await this.call('GET', `${this.r()}/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha);
  /** Every file on a branch (blobs only), for importing a repository into the Builder. */
  readTree = async (ref: string) => ((await this.call('GET', `${this.r()}/git/trees/${encodeURIComponent(ref)}?recursive=1`)).tree as any[])
    .filter((e) => e.type === 'blob').map((e) => ({ path: String(e.path), sha: String(e.sha), size: Number(e.size ?? 0) }));
  readBlob = async (sha: string) => Buffer.from(String((await this.call('GET', `${this.r()}/git/blobs/${sha}`)).content ?? ''), 'base64');
  /** One commit with these files on `branch` (made from `base` when it doesn't exist yet). Returns the new commit's sha. */
  async commitFiles(base: string, branch: string, files: Record<string, string>, removed: string[], message: string) {
    const head = await this.branchSha(branch).catch(() => null);
    const parent = head ?? await this.branchSha(base);
    const baseTree = String((await this.call('GET', `${this.r()}/git/commits/${parent}`)).tree.sha);
    const tree = [...Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })), ...removed.map((path) => ({ path, mode: '100644', type: 'blob', sha: null }))];
    const t = await this.call('POST', `${this.r()}/git/trees`, { base_tree: baseTree, tree });
    const c = await this.call('POST', `${this.r()}/git/commits`, { message, tree: t.sha, parents: [parent] });
    if (head) await this.call('PATCH', `${this.r()}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: c.sha, force: true });
    else await this.call('POST', `${this.r()}/git/refs`, { ref: `refs/heads/${branch}`, sha: c.sha });
    return String(c.sha);
  }
  createPull = (p: { title: string; head: string; base: string; body: string }) => this.call('POST', `${this.r()}/pulls`, { ...p, maintainer_can_modify: false });
  getPull = (n: number) => this.call('GET', `${this.r()}/pulls/${n}`);
  updatePull = (n: number, p: { body?: string; state?: 'closed' | 'open' }) => this.call('PATCH', `${this.r()}/pulls/${n}`, p);
  merge = (n: number, sha: string, method: 'squash' | 'merge' | 'rebase', title: string) => this.call('PUT', `${this.r()}/pulls/${n}/merge`, { sha, merge_method: method, commit_title: title });
  pullFiles = async (n: number) => ((await this.call('GET', `${this.r()}/pulls/${n}/files?per_page=100`)) as any[]).map((f) => ({ path: String(f.filename), status: String(f.status), added: Number(f.additions ?? 0), removed: Number(f.deletions ?? 0), patch: typeof f.patch === 'string' ? f.patch : null }));
  comment = (n: number, body: string) => this.call('POST', `${this.r()}/issues/${n}/comments`, { body });
  /** Recent pull requests, newest first. */
  listPulls = async (state: 'open' | 'all' = 'all') => (await this.call('GET', `${this.r()}/pulls?state=${state}&sort=created&direction=desc&per_page=30`)) as any[];
  /** base...head as a unified diff, built from GitHub's compare (for runs whose code never touched your laptop). */
  async compareDiff(base: string, head: string) {
    const j = await this.call('GET', `${this.r()}/compare/${base}...${head}?per_page=300`);
    const files = (j?.files ?? []) as any[];
    const diff = files.map((f) => {
      const p = String(f.filename);
      const st = String(f.status);
      return [`diff --git a/${p} b/${p}`, st === 'added' ? 'new file mode 100644' : st === 'removed' ? 'deleted file mode 100644' : '', `--- ${st === 'added' ? '/dev/null' : `a/${p}`}`, `+++ ${st === 'removed' ? '/dev/null' : `b/${p}`}`, typeof f.patch === 'string' ? f.patch : '']
        .filter((x) => x !== '').join('\n');
    }).join('\n');
    return { diff: `${diff}\n`, truncated: files.length >= 300, mergeBase: String(j?.merge_base_commit?.sha ?? base) };
  }
  /** GitHub's own "Revert" button, for when your Bridge isn't there to do it. */
  async revertPull(nodeId: string, title: string, body: string) {
    const j = await this.call('POST', '/graphql', { query: 'mutation($id: ID!, $title: String, $body: String) { revertPullRequest(input: { pullRequestId: $id, title: $title, body: $body }) { revertPullRequest { number url headRefOid } } }', variables: { id: nodeId, title, body } });
    const p = j?.data?.revertPullRequest?.revertPullRequest;
    if (!p) throw new GitHubError(422, `GitHub didn't open the revert: ${String(j?.errors?.[0]?.message ?? 'no reason given').slice(0, 200)}`);
    return { number: Number(p.number), url: String(p.url ?? ''), sha: String(p.headRefOid ?? '') };
  }
  async checks(sha: string) {
    const runs = ((await this.call('GET', `${this.r()}/commits/${sha}/check-runs?per_page=100`))?.check_runs ?? []) as any[];
    let statuses: any[] = [];
    try { statuses = ((await this.call('GET', `${this.r()}/commits/${sha}/status`))?.statuses ?? []) as any[]; } catch { /* no statuses:read yet */ }
    return [
      ...runs.map((c) => ({ id: Number(c.id), name: String(c.name), kind: 'check' as const, status: c.status === 'completed' ? 'completed' as const : 'pending' as const, conclusion: (c.conclusion ?? null) as string | null, url: String(c.html_url ?? ''), title: c.output?.title ?? null, summary: c.output?.summary ?? null, text: c.output?.text ?? null, annotations: Number(c.output?.annotations_count ?? 0) })),
      ...statuses.map((s) => ({ id: 0, name: String(s.context), kind: 'status' as const, status: s.state === 'pending' ? 'pending' as const : 'completed' as const, conclusion: s.state === 'success' ? 'success' : s.state === 'pending' ? null : 'failure', url: String(s.target_url ?? ''), title: s.description ?? null, summary: null, text: null, annotations: 0 })),
    ];
  }
  async annotations(checkRunId: number) {
    const j = (await this.call('GET', `${this.r()}/check-runs/${checkRunId}/annotations?per_page=50`)) as any[];
    return j.map((a) => ({ path: String(a.path), line: Number(a.start_line ?? 0), level: String(a.annotation_level), message: String(a.message).slice(0, 500) }));
  }
  async dependencyChanges(base: string, head: string) {
    const j = (await this.call('GET', `${this.r()}/dependency-graph/compare/${base}...${head}`)) as any[];
    return j.map((d) => ({ change: String(d.change_type), name: String(d.name), version: String(d.version ?? ''), ecosystem: String(d.ecosystem ?? ''), manifest: String(d.manifest ?? ''), vulnerabilities: ((d.vulnerabilities ?? []) as any[]).map((v) => ({ severity: String(v.severity), id: String(v.advisory_ghsa_id ?? ''), summary: String(v.advisory_summary ?? '') })) }));
  }

  /** The git remote a Bridge pushes to. The token goes in a one-off header, never in the URL or on disk. */
  remote() { return `${this.hive.config.gitBase}/${this.repo}.git`; }
}
