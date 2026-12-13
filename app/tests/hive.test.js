import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeAnthropic, fakeGitHub, startHive, waitFor } from "./helpers.js";
import { cleanPath } from "../server/agents.js";

const OWNER = { username: "guru", password: "correct horse battery" };

test("only the owner gets in: setup code, one owner, login, CSRF header", async () => {
  const hive = await startHive({ SETUP_CODE: "open-sesame" });
  try {
    assert.equal((await hive.api("GET", "/api/chats")).status, 401);
    assert.equal((await hive.api("GET", "/api/auth/state")).data.setupNeeded, true);
    assert.equal((await hive.api("POST", "/api/auth/setup", { ...OWNER, setupCode: "wrong" })).status, 403);
    assert.equal((await hive.api("POST", "/api/auth/setup", { ...OWNER, setupCode: "open-sesame", password: "short" })).status, 400);
    const ok = await hive.api("POST", "/api/auth/setup", { ...OWNER, setupCode: "open-sesame" });
    assert.equal(ok.status, 200);
    assert.equal((await hive.api("GET", "/api/chats")).status, 200);
    // A second owner can't be created, even with the code.
    hive.setCookie("");
    assert.equal((await hive.api("POST", "/api/auth/setup", { username: "intruder", password: "0123456789x", setupCode: "open-sesame" })).status, 403);
    assert.equal((await hive.api("POST", "/api/auth/login", { username: "guru", password: "nope nope nope" })).status, 401);
    assert.equal((await hive.api("POST", "/api/auth/login", OWNER)).status, 200);
    // Mutations without the x-hive header are refused.
    const res = await fetch(hive.url + "/api/auth/logout", { method: "POST" });
    assert.equal(res.status, 403);
    // Pages are marked noindex.
    assert.match((await fetch(hive.url + "/robots.txt")).headers.get("x-robots-tag"), /noindex/);
  } finally {
    hive.close();
  }
});

test("production refuses setup without SETUP_CODE", async () => {
  const hive = await startHive({ NODE_ENV: "production", HIVE_SECRET: "x".repeat(40) });
  try {
    assert.equal((await hive.api("POST", "/api/auth/setup", OWNER)).status, 403);
  } finally {
    hive.close();
  }
});

test("API keys are stored encrypted and never returned", async () => {
  const hive = await startHive();
  try {
    await hive.api("POST", "/api/auth/setup", OWNER);
    const r = await hive.api("POST", "/api/providers", { kind: "anthropic", apiKey: "sk-ant-secret-value-9876" });
    assert.equal(r.status, 200);
    assert.equal(r.data.provider.keyLast4, "9876");
    const row = hive.db.get("SELECT key_sealed FROM providers");
    assert.ok(!row.key_sealed.includes("secret-value"));
    assert.ok(!JSON.stringify((await hive.api("GET", "/api/settings")).data).includes("secret-value"));
  } finally {
    hive.close();
  }
});

test("chat streams a Claude reply and saves the conversation", async () => {
  const claude = await fakeAnthropic([{ content: [{ type: "text", text: "Hello from Claude" }], stop_reason: "end_turn" }]);
  const hive = await startHive({ HIVE_ANTHROPIC_BASE_URL: claude.url });
  try {
    await hive.api("POST", "/api/auth/setup", OWNER);
    const { provider } = (await hive.api("POST", "/api/providers", { kind: "anthropic", apiKey: "sk-ant-test-1234" })).data;
    const ref = `${provider.id}:claude-opus-5-5`;
    const { chat } = (await hive.api("POST", "/api/chats", { model: ref })).data;
    const r = await hive.api("POST", `/api/chats/${chat.id}/messages`, { content: "Hi there" });
    assert.match(r.data, /Hello from Claude/);
    assert.match(r.data, /"type":"done"/);
    const saved = (await hive.api("GET", `/api/chats/${chat.id}`)).data;
    assert.deepEqual(saved.messages.map((m) => m.role), ["user", "assistant"]);
    assert.equal(saved.chat.title, "Hi there");
    assert.equal(claude.requests[0].model, "claude-opus-5-5");
    assert.equal(claude.requests[0].fallbacks, "default");
  } finally {
    hive.close();
    claude.server.close();
  }
});

test("an agent reads, edits and stages changes, then opens a pull request", async () => {
  const gh = await fakeGitHub({ "src/index.js": "console.log('hi');\n", "README.md": "# App\n" });
  const claude = await fakeAnthropic([
    { content: [{ type: "tool_use", id: "t1", name: "read_file", input: { path: "src/index.js" } }], stop_reason: "tool_use" },
    {
      content: [
        { type: "tool_use", id: "t2", name: "edit_file", input: { path: "src/index.js", old_text: "'hi'", new_text: "'hello'" } },
        { type: "tool_use", id: "t3", name: "write_file", input: { path: "docs/NOTES.md", content: "notes\n" } },
        { type: "tool_use", id: "t4", name: "read_file", input: { path: "../etc/passwd" } },
      ],
      stop_reason: "tool_use",
    },
    { content: [{ type: "text", text: "Changed the greeting and added notes." }], stop_reason: "end_turn" },
  ]);
  const hive = await startHive({ HIVE_ANTHROPIC_BASE_URL: claude.url, HIVE_GITHUB_API: gh.url });
  try {
    await hive.api("POST", "/api/auth/setup", OWNER);
    await hive.api("POST", "/api/providers", { kind: "anthropic", apiKey: "sk-ant-test-1234" });
    assert.equal((await hive.api("POST", "/api/github/token", { token: "ghp_testtoken_1234567890" })).data.login, "owner");
    const { project } = (await hive.api("POST", "/api/projects", { repo: "https://github.com/owner/app" })).data;
    assert.equal(project.default_branch, "main");
    assert.equal((await hive.api("GET", `/api/projects/${project.id}/pulse`)).data.checks[0].conclusion, "success");

    const { session } = (await hive.api("POST", "/api/sessions", { projectId: project.id, task: "Say hello instead of hi" })).data;
    const done = await waitFor(async () => {
      const s = (await hive.api("GET", `/api/sessions/${session.id}`)).data;
      return ["done", "failed"].includes(s.session.status) && s;
    });
    assert.equal(done.session.status, "done", done.session.error);
    assert.equal(done.session.summary, "Changed the greeting and added notes.");
    assert.deepEqual(done.changes, [
      { path: "docs/NOTES.md", kind: "added" },
      { path: "src/index.js", kind: "modified" },
    ]);
    assert.ok(done.events.some((e) => e.kind === "tool_error" && /outside the repository/.test(e.text)));
    // The tool result for read_file went back to the model.
    const third = claude.requests[1].messages.at(-1).content;
    assert.match(third[0].content, /console\.log\('hi'\)/);

    const diff = (await hive.api("GET", `/api/sessions/${session.id}/diff`)).data.changes;
    assert.match(diff.find((c) => c.path === "src/index.js").patch, /\+console\.log\('hello'\);/);

    const pr = await hive.api("POST", `/api/sessions/${session.id}/pr`, {});
    assert.equal(pr.status, 200, JSON.stringify(pr.data));
    assert.equal(pr.data.number, 7);
    const head = gh.repo.refs[gh.repo.pulls[0].head];
    assert.equal(gh.repo.commits[head].files["src/index.js"], "console.log('hello');\n");
    assert.equal(gh.repo.commits[head].files["docs/NOTES.md"], "notes\n");
    assert.equal(gh.repo.commits[head].files["README.md"], "# App\n");
  } finally {
    hive.close();
    claude.server.close();
    gh.server.close();
  }
});

test("agent paths stay inside the repository", () => {
  assert.equal(cleanPath("./src//a.js"), "src/a.js");
  for (const bad of ["", "/etc/passwd", "../x", "a/../../x", ".git/config", ".git"]) assert.throws(() => cleanPath(bad));
});
