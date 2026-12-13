// Agent sessions: Claude works on a GitHub repository through tools. Its edits
// are staged in Hive (nothing touches GitHub) until you open a pull request.
import express from "express";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { createTwoFilesPatch } from "diff";
import { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, claudeRequestExtras, httpError } from "./providers.js";
import { describeError } from "./chat.js";

const MAX_FILE_CHARS = 200_000;

const SYSTEM = `You are a software engineer working inside Hive on one GitHub repository.
You can read the repository and change files with your tools. Your changes are staged: the person reviews the diff and opens a pull request themselves, so never claim anything was committed, pushed or deployed.
Work like a careful senior engineer: look at the relevant code before you change it, keep to the project's style, and make the smallest complete change that does the job. Prefer edit_file for changes to existing files.
You cannot run commands or tests. When you finish, reply with a short summary of what you changed and anything the person should check.`;

const TOOLS = [
  {
    name: "list_files",
    description: "List file paths in the repository (with your staged changes applied). Optionally only those under a folder.",
    input_schema: { type: "object", properties: { folder: { type: "string", description: "Folder to list, e.g. src/api. Omit for the whole repository." } }, required: [] },
  },
  {
    name: "read_file",
    description: "Read a text file. Shows your staged version if you changed it.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "search_code",
    description: "Search the repository's code on GitHub (default branch, not your staged changes). Returns matching file paths.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Words or an identifier to look for." } }, required: ["query"] },
  },
  {
    name: "edit_file",
    description: "Replace one exact piece of text in a file. old_text must occur exactly once.",
    eager_input_streaming: true,
    input_schema: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"] },
  },
  {
    name: "write_file",
    description: "Create a file, or replace a whole file's content.",
    eager_input_streaming: true,
    input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] },
  },
  {
    name: "delete_file",
    description: "Delete a file.",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
];

/** A model-supplied path, confined to the repository. */
export function cleanPath(p) {
  const raw = String(p ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!raw || raw.startsWith("/") || raw.length > 400) throw new Error(`Invalid path: ${raw || "(empty)"}`);
  const norm = path.posix.normalize(raw);
  if (norm === "." || norm.startsWith("..") || norm.split("/").includes("..") || norm === ".git" || norm.startsWith(".git/")) throw new Error(`Path outside the repository: ${raw}`);
  return norm.replace(/\/$/, "");
}

function requireStrings(input, keys) {
  if (!input || typeof input !== "object") throw new Error("Tool input must be an object.");
  for (const k of keys) if (typeof input[k] !== "string") throw new Error(`"${k}" must be a string.`);
}

export function createAgents({ db, providers, github, config }) {
  const running = new Map(); // session id → AbortController
  const trees = new Map(); // session id → base tree paths

  // Sessions cut off by a restart can't resume mid-step.
  db.run("UPDATE agent_sessions SET status = 'stopped', error = 'Hive restarted while this was running. Send a message to continue.' WHERE status = 'running'");

  const getSession = (id) => {
    const s = db.get("SELECT * FROM agent_sessions WHERE id = ?", Number(id));
    if (!s) throw httpError(404, "No such session.");
    return s;
  };
  const event = (sid, kind, text = "", data = {}) =>
    db.run("INSERT INTO agent_events(session_id, kind, text, data, created_at) VALUES (?, ?, ?, ?, ?)", sid, kind, String(text), JSON.stringify(data), Date.now());
  const setStatus = (sid, fields) => {
    const keys = Object.keys(fields);
    db.run(`UPDATE agent_sessions SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...keys.map((k) => fields[k]), Date.now(), sid);
  };

  /* ── The repository as the agent sees it: base commit + staged changes ── */
  async function basePaths(s, p) {
    if (!trees.has(s.id)) trees.set(s.id, (await github.tree(p.owner, p.repo, s.base_sha)).entries.map((e) => e.path));
    return trees.get(s.id);
  }
  const change = (sid, file) => db.get("SELECT * FROM agent_changes WHERE session_id = ? AND path = ?", sid, file);
  async function readCurrent(s, p, file) {
    const c = change(s.id, file);
    if (c) return c.content; // null when deleted
    return github.file(p.owner, p.repo, file, s.base_sha);
  }
  async function stage(s, p, file, content) {
    const c = change(s.id, file);
    const original = c ? c.original : await github.file(p.owner, p.repo, file, s.base_sha);
    if (original === content) db.run("DELETE FROM agent_changes WHERE session_id = ? AND path = ?", s.id, file);
    else db.run("INSERT INTO agent_changes(session_id, path, content, original) VALUES (?, ?, ?, ?) ON CONFLICT(session_id, path) DO UPDATE SET content = excluded.content", s.id, file, content, original);
  }

  async function runTool(s, p, name, input) {
    switch (name) {
      case "list_files": {
        const folder = input?.folder ? cleanPath(input.folder) + "/" : "";
        const set = new Set(await basePaths(s, p));
        for (const c of db.all("SELECT path, content FROM agent_changes WHERE session_id = ?", s.id)) c.content === null ? set.delete(c.path) : set.add(c.path);
        const files = [...set].filter((f) => f.startsWith(folder)).sort();
        if (!files.length) return folder ? `No files under ${folder}` : "The repository is empty.";
        return files.length > 3000 ? `${files.slice(0, 3000).join("\n")}\n… and ${files.length - 3000} more. List a folder to see them.` : files.join("\n");
      }
      case "read_file": {
        requireStrings(input, ["path"]);
        const file = cleanPath(input.path);
        const text = await readCurrent(s, p, file);
        if (text === null) return { error: `${file} does not exist.` };
        return text.length > MAX_FILE_CHARS ? `${text.slice(0, MAX_FILE_CHARS)}\n… (file cut at ${MAX_FILE_CHARS} characters)` : text;
      }
      case "search_code": {
        requireStrings(input, ["query"]);
        const paths = await github.searchCode(p.owner, p.repo, input.query.slice(0, 200));
        return paths.length ? paths.join("\n") : "No matches. GitHub code search only indexes the default branch and may lag; try list_files.";
      }
      case "edit_file": {
        requireStrings(input, ["path", "old_text", "new_text"]);
        const file = cleanPath(input.path);
        const text = await readCurrent(s, p, file);
        if (text === null) return { error: `${file} does not exist. Use write_file to create it.` };
        const count = input.old_text ? text.split(input.old_text).length - 1 : 0;
        if (count !== 1) return { error: count === 0 ? "old_text was not found in the file. Read the file again and copy the text exactly." : `old_text occurs ${count} times. Include more surrounding text so it is unique.` };
        await stage(s, p, file, text.replace(input.old_text, () => input.new_text));
        event(s.id, "edit", file);
        return `Edited ${file}.`;
      }
      case "write_file": {
        requireStrings(input, ["path", "content"]);
        const file = cleanPath(input.path);
        await stage(s, p, file, input.content);
        event(s.id, "edit", file);
        return `Wrote ${file}.`;
      }
      case "delete_file": {
        requireStrings(input, ["path"]);
        const file = cleanPath(input.path);
        if ((await readCurrent(s, p, file)) === null) return { error: `${file} does not exist.` };
        await stage(s, p, file, null);
        event(s.id, "edit", file, { deleted: true });
        return `Deleted ${file}.`;
      }
      default:
        return { error: `Unknown tool ${name}.` };
    }
  }

  const describeTool = (name, input) => {
    const target = input?.path || input?.folder || input?.query || "";
    return `${name}${target ? ` ${target}` : ""}`;
  };

  async function run(sid) {
    const abort = new AbortController();
    running.set(sid, abort);
    setStatus(sid, { status: "running", error: "" });
    try {
      const client = providers.anthropicClient();
      let jsonRetries = 0;
      for (let step = 0; ; step++) {
        if (abort.signal.aborted) return setStatus(sid, { status: "stopped" });
        const s = getSession(sid);
        const p = db.get("SELECT * FROM projects WHERE id = ?", s.project_id);
        if (step >= config.agentMaxSteps) {
          event(sid, "status", `Stopped after ${config.agentMaxSteps} steps. Send a message to let it continue.`);
          return setStatus(sid, { status: "stopped" });
        }
        const messages = JSON.parse(s.transcript);
        let message;
        try {
          const stream = client.beta.messages.stream(
            {
              model: s.model,
              max_tokens: 64000,
              system: `${SYSTEM}\n\nRepository: ${p.owner}/${p.repo}, working from branch ${s.base_branch}.`,
              tools: TOOLS,
              messages,
              output_config: { effort: "high" },
              ...claudeRequestExtras(s.model),
            },
            { signal: abort.signal },
          );
          message = await stream.finalMessage();
          jsonRetries = 0;
        } catch (e) {
          if (abort.signal.aborted) return setStatus(sid, { status: "stopped" });
          // An unparseable tool input or a dropped connection: re-issue the turn.
          if (!(e instanceof Anthropic.APIError) && jsonRetries++ < 2) continue;
          throw e;
        }
        setStatus(sid, { input_tokens: s.input_tokens + (message.usage?.input_tokens || 0), output_tokens: s.output_tokens + (message.usage?.output_tokens || 0) });
        const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
        if (text) event(sid, "text", text);

        if (message.stop_reason === "refusal") {
          event(sid, "error", "The model declined to continue with this task.");
          return setStatus(sid, { status: "failed", error: "The model declined this task." });
        }
        if (message.stop_reason === "max_tokens") throw new Error("The model's reply was cut off (max tokens). Send a message to let it continue in smaller steps.");

        messages.push({ role: "assistant", content: message.content });
        if (message.stop_reason === "pause_turn") {
          setStatus(sid, { transcript: JSON.stringify(messages) });
          continue;
        }
        const calls = message.content.filter((b) => b.type === "tool_use");
        if (!calls.length) {
          setStatus(sid, { transcript: JSON.stringify(messages), status: "done", summary: text || getSession(sid).summary });
          return;
        }
        const results = [];
        for (const call of calls) {
          event(sid, "tool", describeTool(call.name, call.input), { name: call.name });
          let out;
          try {
            out = await runTool(s, p, call.name, call.input);
          } catch (e) {
            out = { error: describeError(e) };
          }
          if (typeof out === "object") {
            event(sid, "tool_error", out.error);
            results.push({ type: "tool_result", tool_use_id: call.id, content: out.error, is_error: true });
          } else results.push({ type: "tool_result", tool_use_id: call.id, content: out || "(empty)" });
        }
        messages.push({ role: "user", content: results });
        setStatus(sid, { transcript: JSON.stringify(messages) });
      }
    } catch (e) {
      event(sid, "error", describeError(e));
      setStatus(sid, { status: "failed", error: describeError(e) });
    } finally {
      running.delete(sid);
    }
  }

  function addUserMessage(sid, text) {
    const s = getSession(sid);
    const messages = JSON.parse(s.transcript);
    messages.push({ role: "user", content: text });
    setStatus(sid, { transcript: JSON.stringify(messages) });
    event(sid, "user", text);
  }

  function changesOf(sid) {
    return db.all("SELECT path, content, original FROM agent_changes WHERE session_id = ? ORDER BY path", sid).map((c) => ({
      path: c.path,
      kind: c.content === null ? "deleted" : c.original === null ? "added" : "modified",
      patch: createTwoFilesPatch(`a/${c.path}`, `b/${c.path}`, c.original ?? "", c.content ?? "", "", "", { context: 3 }),
    }));
  }

  /* ── Routes ── */
  const r = express.Router();

  r.get("/models", (_req, res) => res.json({ models: CLAUDE_MODELS, default: DEFAULT_CLAUDE_MODEL }));

  r.get("/", (_req, res) =>
    res.json({
      sessions: db.all(
        "SELECT s.id, s.title, s.status, s.model, s.pr_url, s.updated_at, p.owner, p.repo, s.project_id FROM agent_sessions s JOIN projects p ON p.id = s.project_id ORDER BY s.updated_at DESC LIMIT 200",
      ),
    }),
  );

  r.post("/", async (req, res) => {
    const p = db.get("SELECT * FROM projects WHERE id = ?", Number(req.body?.projectId));
    if (!p) throw httpError(404, "No such project.");
    const task = String(req.body?.task || "").trim();
    if (!task) throw httpError(400, "Describe the task.");
    const model = String(req.body?.model || DEFAULT_CLAUDE_MODEL);
    if (!CLAUDE_MODELS.some((m) => m.id === model)) throw httpError(400, "Pick a Claude model for agents.");
    providers.anthropicClient(); // fails early without a key
    const branch = String(req.body?.branch || p.default_branch);
    const sha = await github.branchSha(p.owner, p.repo, branch);
    const now = Date.now();
    const x = db.run(
      "INSERT INTO agent_sessions(project_id, title, model, base_branch, base_sha, status, transcript, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', '[]', ?, ?)",
      p.id,
      task.replace(/\s+/g, " ").slice(0, 80),
      model,
      branch,
      sha,
      now,
      now,
    );
    const sid = Number(x.lastInsertRowid);
    addUserMessage(sid, task);
    run(sid);
    res.json({ session: getSession(sid) });
  });

  r.get("/:id", (req, res) => {
    const s = getSession(req.params.id);
    const after = Number(req.query.after) || 0;
    const { transcript, ...pub } = s;
    res.json({
      session: { ...pub, running: running.has(s.id) },
      project: db.get("SELECT * FROM projects WHERE id = ?", s.project_id),
      events: db.all("SELECT id, kind, text, data, created_at FROM agent_events WHERE session_id = ? AND id > ? ORDER BY id LIMIT 500", s.id, after).map((e) => ({ ...e, data: JSON.parse(e.data) })),
      changes: db.all("SELECT path, CASE WHEN content IS NULL THEN 'deleted' WHEN original IS NULL THEN 'added' ELSE 'modified' END AS kind FROM agent_changes WHERE session_id = ? ORDER BY path", s.id),
    });
  });

  r.get("/:id/diff", (req, res) => res.json({ changes: changesOf(getSession(req.params.id).id) }));

  r.post("/:id/messages", (req, res) => {
    const s = getSession(req.params.id);
    const text = String(req.body?.content || "").trim();
    if (!text) throw httpError(400, "Write a message first.");
    if (running.has(s.id)) throw httpError(409, "The agent is still working. Stop it first, or wait.");
    providers.anthropicClient();
    addUserMessage(s.id, text);
    run(s.id);
    res.json({ ok: true });
  });

  r.post("/:id/stop", (req, res) => {
    const s = getSession(req.params.id);
    running.get(s.id)?.abort();
    event(s.id, "status", "Stopped.");
    res.json({ ok: true });
  });

  r.delete("/:id/changes", (req, res) => {
    const s = getSession(req.params.id);
    if (running.has(s.id)) throw httpError(409, "Stop the agent before discarding changes.");
    db.run("DELETE FROM agent_changes WHERE session_id = ? AND path = ?", s.id, String(req.query.path || ""));
    res.json({ ok: true });
  });

  r.post("/:id/pr", async (req, res) => {
    const s = getSession(req.params.id);
    if (running.has(s.id)) throw httpError(409, "Wait for the agent to finish first.");
    const p = db.get("SELECT * FROM projects WHERE id = ?", s.project_id);
    const changes = db.all("SELECT path, content FROM agent_changes WHERE session_id = ?", s.id);
    if (!changes.length) throw httpError(400, "There are no changes to put in a pull request.");
    const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "change";
    const title = String(req.body?.title || s.title).trim().slice(0, 200);
    const pr = await github.openPullRequest(p.owner, p.repo, {
      base: s.base_branch,
      baseSha: s.base_sha,
      branch: `hive/${s.id}-${slug}-${Date.now().toString(36)}`,
      title,
      body: `${s.summary || title}\n\n---\nMade in Hive by an agent (${s.model}).`,
      changes,
    });
    setStatus(s.id, { pr_url: pr.html_url });
    event(s.id, "status", `Opened pull request #${pr.number}`, { url: pr.html_url });
    res.json({ url: pr.html_url, number: pr.number });
  });

  r.delete("/:id", (req, res) => {
    const s = getSession(req.params.id);
    running.get(s.id)?.abort();
    db.run("DELETE FROM agent_sessions WHERE id = ?", s.id);
    trees.delete(s.id);
    res.json({ ok: true });
  });

  return { router: r, isRunning: (id) => running.has(id), idle: () => running.size === 0 };
}
