// Hive on its own: the web server.
//
//   /hive …            the workspace (the built client, client/dist)
//   /api/user/…        sign-up, sign-in, the team (src/users.js)
//   /api/hive/…        Hive's API (src/routes/hive*.js)
//   /api/hive-bridge/… machines running bridge/hive-bridge.js
//   /api/hive-mcp      Hive as an MCP server for the Copilot
//   /api/health        liveness, for the host and the tests
"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");
const express = require("express");
const compression = require("compression");
const helmet = require("helmet");
const { Server: SocketServer } = require("socket.io");
const { get, dbInfo } = require("./db");
const { getSessionUser } = require("./middleware/auth");
const { mayUseHive } = require("./authz/permissions");
const { initUserTables, sessionMiddleware, accessMiddleware, createUserRouter } = require("./users");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = String(process.env.HIVE_PUBLIC_URL || "").trim().replace(/\/+$/, "");

const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY !== "0") app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);
app.use(compression());
app.use(
  helmet({
    // The client loads Monaco and fonts from its own bundle; a strict CSP is
    // set by the host if wanted. Hive pages embed nothing cross-origin.
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }),
);

/** Requests that change something must come from this site (or no browser at all). */
function isTrustedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    if (host === req.headers.host) return true;
    if (PUBLIC_URL && host === new URL(PUBLIC_URL).host) return true;
    return String(process.env.CLIENT_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .some((o) => new URL(o).host === host);
  } catch {
    return false;
  }
}
app.use("/api", (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  if (isTrustedOrigin(req)) return next();
  res.status(403).json({ ok: false, error: "Origin not allowed" });
});

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false, limit: "2mb" }));

const session = sessionMiddleware();
app.use(session);
app.use(accessMiddleware());

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "hive", db: dbInfo().driver }));
app.use(createUserRouter());

const { createHiveRouter } = require("./routes/hive");
const { attachHive } = require("./hive/hub");
app.use(createHiveRouter());

app.use("/api", (_req, res) => res.status(404).json({ ok: false, error: "API endpoint not found" }));

// The workspace itself: the built client, with every page served index.html.
const DIST = path.join(__dirname, "..", "client", "dist");
if (fs.existsSync(path.join(DIST, "index.html"))) {
  app.use(express.static(DIST, { index: false, maxAge: "1h", setHeaders: (res, p) => /\/assets\//.test(p) && res.setHeader("Cache-Control", "public, max-age=31536000, immutable") }));
  app.get("/", (_req, res) => res.redirect("/hive"));
  app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => res.sendFile(path.join(DIST, "index.html")));
} else {
  app.get("/", (_req, res) => res.type("text").send("Hive's server is running. Build the client (npm run build) to open the workspace, or run the client dev server (npm run client:dev)."));
}

const server = http.createServer(app);
const io = new SocketServer(server, { cors: { origin: false }, pingTimeout: 60000, pingInterval: 25000 });

// The session middleware runs on the handshake request only.
io.engine.use((req, res, next) => (req._query?.sid === undefined ? session(req, res, next) : next()));

async function mayJoinHive(username) {
  const row = await get("SELECT role FROM users WHERE username=?", [username]);
  return !!row && mayUseHive({ role: row.role });
}
app.locals.mayJoinHive = mayJoinHive;

attachHive(io, {
  authorize: async (socket) => {
    const req = socket.request;
    if (req.headers.origin && !isTrustedOrigin(req)) return null;
    const user = getSessionUser(req);
    if (!user?.username) return null;
    return (await mayJoinHive(user.username)) ? user.username : null;
  },
  // Hive is one shared staff workspace: every member can follow every chat.
  canSeeConvo: async (id) => !!(await get("SELECT id FROM hive_convos WHERE id=?", [id])),
});

initUserTables()
  .then(() =>
    server.listen(PORT, () => {
      console.log(`Hive is running on http://localhost:${PORT}/hive`);
    }),
  )
  .catch((e) => {
    console.error("[hive] could not start:", e.message);
    process.exit(1);
  });

module.exports = { app, server };
