// GitHub REST client: everything Hive does on GitHub goes through here.
import { httpError } from "./providers.js";

export function createGitHub({ db, vault, config }) {
  function token() {
    const row = db.get("SELECT value FROM settings WHERE key = 'github_token'");
    if (!row) throw httpError(400, "Add a GitHub token in Settings first.");
    return vault.open(row.value);
  }

  async function call(method, path, body) {
    const res = await fetch(`${config.githubAPI}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token()}`,
        "x-github-api-version": "2022-11-28",
        "user-agent": "hive-workspace",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? safeJson(text) : null;
    if (!res.ok) {
      const msg = data?.message || text.slice(0, 200) || res.statusText;
      if (res.status === 401) throw httpError(400, "GitHub rejected the token. Update it in Settings.");
      throw httpError(res.status === 404 ? 404 : 502, `GitHub: ${msg}`);
    }
    return data;
  }

  const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
  const repoPath = (owner, repo) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  return {
    hasToken: () => !!db.get("SELECT 1 FROM settings WHERE key = 'github_token'"),
    setToken(t) {
      db.run("INSERT INTO settings(key, value) VALUES ('github_token', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", vault.seal(t));
    },
    clearToken: () => db.run("DELETE FROM settings WHERE key = 'github_token'"),
    me: () => call("GET", "/user"),
    repo: (o, r) => call("GET", repoPath(o, r)),
    myRepos: () => call("GET", "/user/repos?per_page=100&sort=pushed"),
    branchSha: async (o, r, branch) => (await call("GET", `${repoPath(o, r)}/git/ref/heads/${enc(branch)}`)).object.sha,
    tree: async (o, r, sha) => {
      const t = await call("GET", `${repoPath(o, r)}/git/trees/${sha}?recursive=1`);
      return { truncated: !!t.truncated, entries: t.tree.filter((e) => e.type === "blob").map((e) => ({ path: e.path, size: e.size })) };
    },
    /** File text at a ref, or null if it doesn't exist. */
    file: async (o, r, path, ref) => {
      try {
        const f = await call("GET", `${repoPath(o, r)}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`);
        if (Array.isArray(f) || f.type !== "file") return null;
        if (f.encoding === "base64" && f.content) return Buffer.from(f.content, "base64").toString("utf8");
        // Files over 1 MB come without content: fetch the blob.
        const blob = await call("GET", `${repoPath(o, r)}/git/blobs/${f.sha}`);
        return Buffer.from(blob.content, "base64").toString("utf8");
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    pulls: (o, r) => call("GET", `${repoPath(o, r)}/pulls?state=open&per_page=30`),
    checks: async (o, r, ref) => {
      const c = await call("GET", `${repoPath(o, r)}/commits/${encodeURIComponent(ref)}/check-runs?per_page=50`);
      return c.check_runs.map((x) => ({ name: x.name, status: x.status, conclusion: x.conclusion, url: x.html_url }));
    },
    searchCode: async (o, r, q) => {
      const s = await call("GET", `/search/code?q=${encodeURIComponent(`${q} repo:${o}/${r}`)}&per_page=20`);
      return s.items.map((i) => i.path);
    },
    /**
     * One commit with every change on a new branch, then a pull request.
     * changes: [{ path, content }] where content null deletes the file.
     */
    async openPullRequest(o, r, { base, baseSha, branch, title, body, changes }) {
      const rp = repoPath(o, r);
      const baseCommit = await call("GET", `${rp}/git/commits/${baseSha}`);
      const tree = [];
      for (const c of changes) {
        if (c.content === null) tree.push({ path: c.path, mode: "100644", type: "blob", sha: null });
        else {
          const blob = await call("POST", `${rp}/git/blobs`, { content: Buffer.from(c.content, "utf8").toString("base64"), encoding: "base64" });
          tree.push({ path: c.path, mode: "100644", type: "blob", sha: blob.sha });
        }
      }
      const newTree = await call("POST", `${rp}/git/trees`, { base_tree: baseCommit.tree.sha, tree });
      const commit = await call("POST", `${rp}/git/commits`, { message: title, tree: newTree.sha, parents: [baseSha] });
      await call("POST", `${rp}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
      return call("POST", `${rp}/pulls`, { title, head: branch, base, body });
    },
  };
}

function safeJson(t) {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}
