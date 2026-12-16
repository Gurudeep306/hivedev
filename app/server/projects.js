// Projects: GitHub repositories you work on.
import express from "express";
import { httpError } from "./providers.js";

export function projectsRouter({ db, github }) {
  const r = express.Router();
  const getProject = (id) => {
    const p = db.get("SELECT * FROM projects WHERE id = ?", Number(id));
    if (!p) throw httpError(404, "No such project.");
    return p;
  };

  r.get("/", (_req, res) => res.json({ projects: db.all("SELECT * FROM projects ORDER BY created_at DESC") }));

  r.get("/available", async (_req, res) => {
    const repos = await github.myRepos();
    res.json({ repos: repos.map((x) => ({ fullName: x.full_name, private: x.private, description: x.description || "" })) });
  });

  r.post("/", async (req, res) => {
    const m = String(req.body?.repo || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").match(/^([\w.-]+)\/([\w.-]+)$/);
    if (!m) throw httpError(400, "Enter the repository as owner/name.");
    const info = await github.repo(m[1], m[2]);
    db.run(
      "INSERT INTO projects(owner, repo, default_branch, description, private, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, repo) DO UPDATE SET default_branch = excluded.default_branch, description = excluded.description",
      info.owner.login,
      info.name,
      info.default_branch,
      info.description || "",
      info.private ? 1 : 0,
      Date.now(),
    );
    res.json({ project: db.get("SELECT * FROM projects WHERE owner = ? AND repo = ?", info.owner.login, info.name) });
  });

  r.delete("/:id", (req, res) => {
    db.run("DELETE FROM projects WHERE id = ?", getProject(req.params.id).id);
    res.json({ ok: true });
  });

  r.get("/:id", (req, res) => {
    const p = getProject(req.params.id);
    res.json({ project: p, sessions: db.all("SELECT id, title, status, model, pr_url, updated_at FROM agent_sessions WHERE project_id = ? ORDER BY id DESC", p.id) });
  });

  // Open PRs and CI on the default branch.
  r.get("/:id/pulse", async (req, res) => {
    const p = getProject(req.params.id);
    const [pulls, checks] = await Promise.all([
      github.pulls(p.owner, p.repo),
      github.checks(p.owner, p.repo, p.default_branch).catch(() => []),
    ]);
    res.json({
      pulls: pulls.map((x) => ({ number: x.number, title: x.title, url: x.html_url, author: x.user?.login, draft: x.draft, updatedAt: x.updated_at })),
      checks,
    });
  });

  r.get("/:id/tree", async (req, res) => {
    const p = getProject(req.params.id);
    const sha = await github.branchSha(p.owner, p.repo, p.default_branch);
    res.json({ sha, ...(await github.tree(p.owner, p.repo, sha)) });
  });

  r.get("/:id/file", async (req, res) => {
    const p = getProject(req.params.id);
    const text = await github.file(p.owner, p.repo, String(req.query.path || ""), p.default_branch);
    if (text === null) throw httpError(404, "No such file.");
    res.json({ path: req.query.path, content: text });
  });

  return r;
}
