// The Hive web server: JSON API under /api, the web app everywhere else.
import express from "express";
import helmet from "helmet";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { makeVault, last4 } from "./vault.js";
import { createAuth } from "./auth.js";
import { createProviders, httpError } from "./providers.js";
import { createGitHub } from "./github.js";
import { chatRouter } from "./chat.js";
import { projectsRouter } from "./projects.js";
import { createAgents } from "./agents.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp(config) {
  const db = openDb(config);
  const vault = makeVault(config.secretKey);
  const providers = createProviders({ db, vault, config });
  const github = createGitHub({ db, vault, config });
  const auth = createAuth({ db, config });
  const agents = createAgents({ db, providers, github, config });

  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { "img-src": ["'self'", "data:", "https:"], "connect-src": ["'self'"] } },
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Private: ask search engines to stay out.
  app.use((_req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  app.get("/robots.txt", (_req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));
  app.get("/healthz", (_req, res) => res.json({ ok: true }));

  const api = express.Router();
  api.use(express.json({ limit: "2mb" }));
  // CSRF guard: browsers can't send this header cross-site without CORS, which we never allow.
  api.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.get("x-hive") !== "1") return res.status(403).json({ error: "Missing request header." });
    next();
  });
  api.use(auth.loadUser);
  api.use("/auth", auth.router);
  api.use(auth.requireUser);

  api.get("/settings", async (_req, res) => {
    res.json({ providers: providers.list(), github: { connected: github.hasToken() } });
  });
  api.post("/providers", (req, res) => res.json({ provider: providers.add(req.body || {}) }));
  api.delete("/providers/:id", (req, res) => {
    providers.remove(Number(req.params.id));
    res.json({ ok: true });
  });
  api.post("/github/token", async (req, res) => {
    const token = String(req.body?.token || "").trim();
    if (token.length < 20) throw httpError(400, "Paste a GitHub personal access token.");
    const previous = db.get("SELECT value FROM settings WHERE key = 'github_token'");
    github.setToken(token);
    try {
      const me = await github.me();
      res.json({ login: me.login, tokenLast4: last4(token) });
    } catch (e) {
      if (previous) db.run("UPDATE settings SET value = ? WHERE key = 'github_token'", previous.value);
      else github.clearToken();
      throw e;
    }
  });
  api.get("/github/me", async (_req, res) => res.json({ login: (await github.me()).login }));
  api.delete("/github/token", (_req, res) => {
    github.clearToken();
    res.json({ ok: true });
  });
  api.get("/models", (_req, res) => {
    res.json({ models: providers.list().flatMap((p) => p.models.map((m) => ({ ref: `${p.id}:${m}`, model: m, provider: p.name, kind: p.kind }))) });
  });
  api.use("/chats", chatRouter({ db, providers }));
  api.use("/projects", projectsRouter({ db, github }));
  api.use("/sessions", agents.router);
  api.use((_req, _res, next) => next(httpError(404, "Not found.")));
  api.use((err, _req, res, _next) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(err);
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
    res.status(status).json({ error: status === 500 ? "Something went wrong on the server." : err.message });
  });
  app.use("/api", api);

  // The built web app (app/web/dist), with client-side routing.
  const dist = path.join(here, "..", "web", "dist");
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get("/{*any}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  } else {
    app.get("/", (_req, res) => res.type("text/plain").send("Hive server is running. Build the web app with: npm run build"));
  }

  return { app, db, agents };
}
