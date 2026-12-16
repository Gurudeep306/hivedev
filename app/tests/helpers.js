// Fake Anthropic and GitHub servers, and a Hive instance wired to them.
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../server/config.js";
import { createApp } from "../server/app.js";

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b ? JSON.parse(b) : null)); });

/** Replies come from `script`: each item is { content: [...blocks], stop_reason }. */
export async function fakeAnthropic(script) {
  const requests = [];
  const { server, url } = await listen(async (req, res) => {
    const body = await readBody(req);
    requests.push(body);
    const reply = script.shift() || { content: [{ type: "text", text: "done" }], stop_reason: "end_turn" };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
    reply.content.forEach((block, index) => {
      if (block.type === "text") {
        send("content_block_start", { index, content_block: { type: "text", text: "" } });
        send("content_block_delta", { index, delta: { type: "text_delta", text: block.text } });
      } else {
        send("content_block_start", { index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } });
        send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
      }
      send("content_block_stop", { index });
    });
    send("message_delta", { delta: { stop_reason: reply.stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } });
    send("message_stop", {});
    res.end();
  });
  return { server, url, requests };
}

/** A one-repository GitHub with branch main. */
export async function fakeGitHub(files) {
  const repo = { files: { ...files }, commits: {}, refs: { main: "c0" }, blobs: {}, trees: {}, pulls: [] };
  repo.commits.c0 = { tree: "t0", files: { ...files } };
  let n = 0;
  const { server, url } = await listen(async (req, res) => {
    const body = req.method === "POST" ? await readBody(req) : null;
    const u = new URL(req.url, "http://x");
    const p = decodeURIComponent(u.pathname);
    const json = (code, data) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== "Bearer ghp_testtoken_1234567890") return json(401, { message: "Bad credentials" });
    let m;
    if (p === "/user") return json(200, { login: "owner" });
    if (p === "/repos/owner/app") return json(200, { name: "app", owner: { login: "owner" }, default_branch: "main", description: "Test app", private: true });
    if (p === "/repos/owner/app/git/ref/heads/main") return json(200, { object: { sha: repo.refs.main } });
    if ((m = p.match(/^\/repos\/owner\/app\/git\/trees\/(\w+)$/)) && req.method === "GET") {
      const c = repo.commits[m[1]];
      return json(200, { truncated: false, tree: Object.keys(c.files).map((f) => ({ path: f, type: "blob", size: c.files[f].length })) });
    }
    if ((m = p.match(/^\/repos\/owner\/app\/contents\/(.+)$/))) {
      const c = repo.commits[u.searchParams.get("ref")] || repo.commits[repo.refs[u.searchParams.get("ref")]];
      const text = c?.files[m[1]];
      if (text === undefined) return json(404, { message: "Not Found" });
      return json(200, { type: "file", encoding: "base64", content: Buffer.from(text).toString("base64"), sha: "x" });
    }
    if (p === "/repos/owner/app/pulls" && req.method === "GET") return json(200, repo.pulls);
    if (p.endsWith("/check-runs")) return json(200, { check_runs: [{ name: "test", status: "completed", conclusion: "success", html_url: "https://ci" }] });
    if (p === "/search/code") return json(200, { items: [{ path: "src/index.js" }] });
    if ((m = p.match(/^\/repos\/owner\/app\/git\/commits\/(\w+)$/))) return json(200, { tree: { sha: repo.commits[m[1]].tree } });
    if (p === "/repos/owner/app/git/blobs") { const sha = `b${++n}`; repo.blobs[sha] = Buffer.from(body.content, "base64").toString(); return json(201, { sha }); }
    if (p === "/repos/owner/app/git/trees") {
      const base = Object.values(repo.commits).find((c) => c.tree === body.base_tree);
      const out = { ...base.files };
      for (const e of body.tree) e.sha === null ? delete out[e.path] : (out[e.path] = repo.blobs[e.sha]);
      const sha = `t${++n}`; repo.trees[sha] = out; return json(201, { sha });
    }
    if (p === "/repos/owner/app/git/commits") { const sha = `c${++n}`; repo.commits[sha] = { tree: body.tree, files: repo.trees[body.tree], message: body.message }; return json(201, { sha }); }
    if (p === "/repos/owner/app/git/refs") { repo.refs[body.ref.replace("refs/heads/", "")] = body.sha; return json(201, {}); }
    if (p === "/repos/owner/app/pulls") { const pr = { number: 7, html_url: "https://github.com/owner/app/pull/7", title: body.title, head: body.head, user: { login: "owner" } }; repo.pulls.push(pr); return json(201, pr); }
    json(404, { message: `Fake GitHub has no ${req.method} ${p}` });
  });
  return { server, url, repo };
}

export async function startHive(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hive-test-"));
  const config = loadConfig({ DATA_DIR: dir, ...env });
  const { app, db } = createApp(config);
  const { server, url } = await listen(app);
  let cookie = "";
  async function api(method, p, body) {
    const res = await fetch(url + p, {
      method,
      headers: { "content-type": "application/json", "x-hive": "1", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  return {
    url, db, api,
    setCookie: (c) => (cookie = c),
    close: () => { server.closeAllConnections?.(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

export async function waitFor(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Timed out waiting");
}
