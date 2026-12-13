// People and sign-in for Hive on its own.
//
//   • The owner is OWNER_USERNAME if set; otherwise the first person to
//     register becomes the owner.
//   • Anyone else who registers is a plain "user" and sees nothing of Hive
//     (404) until the owner makes them an admin (POST /api/user/role).
//   • Set HIVE_SIGNUP=closed to stop new registrations once your team is in.
//   • Passwords are hashed with scrypt; sessions live in the database, so a
//     restart doesn't sign anyone out.
"use strict";

const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const { run, get, all } = require("./db");
const { getSessionUser } = require("./middleware/auth");
const { ROLES } = require("./authz/permissions");

async function initUserTables() {
  await run(`CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    display_name TEXT,
    avatar TEXT,
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  // Kept so Hive's team list query works unchanged (no grants are made here).
  await run(`CREATE TABLE IF NOT EXISTS user_permissions (username TEXT NOT NULL, perm TEXT NOT NULL, granted INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (username, perm))`);
  await run(`CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT, actor_role TEXT, action TEXT, target_type TEXT, target TEXT,
    before TEXT, after TEXT, ip TEXT, created_at INTEGER
  )`);
  await run(`CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)`);
}

/* ── Passwords ── */
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32, SCRYPT);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
function verifyPassword(password, stored) {
  const [kind, saltHex, hashHex] = String(stored || "").split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, "hex");
  const got = crypto.scryptSync(String(password), Buffer.from(saltHex, "hex"), want.length, SCRYPT);
  return crypto.timingSafeEqual(want, got);
}

/* ── Sessions in the database ── */
class DbSessionStore extends session.Store {
  get(sid, cb) {
    get("SELECT data, expires FROM sessions WHERE sid=?", [sid])
      .then((row) => cb(null, row && row.expires > Date.now() ? JSON.parse(row.data) : null))
      .catch(cb);
  }
  set(sid, sess, cb) {
    const expires = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 30 * 86400_000;
    run("INSERT INTO sessions(sid, data, expires) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET data=excluded.data, expires=excluded.expires", [sid, JSON.stringify(sess), expires])
      .then(() => cb?.())
      .catch((e) => cb?.(e));
  }
  destroy(sid, cb) {
    run("DELETE FROM sessions WHERE sid=?", [sid]).then(() => cb?.()).catch((e) => cb?.(e));
  }
  touch(sid, sess, cb) {
    this.set(sid, sess, cb);
  }
}

function sessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (!secret && process.env.NODE_ENV === "production") throw new Error("Set SESSION_SECRET in production");
  // Old sessions are cleared once an hour.
  if (process.env.NODE_ENV !== "test") setInterval(() => run("DELETE FROM sessions WHERE expires < ?", [Date.now()]).catch(() => {}), 3600_000).unref();
  return session({
    secret: secret || "hive-dev-only-secret",
    store: new DbSessionStore(),
    resave: false,
    saveUninitialized: false,
    name: "hive.sid",
    cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 30 * 86400_000 },
  });
}

/* ── People ── */
const USERNAME = /^[a-zA-Z0-9_.-]{3,32}$/;
const ownerName = () => String(process.env.OWNER_USERNAME || "").trim().toLowerCase();
const publicUser = (u) => ({ username: u.username, displayName: u.display_name || u.username, role: u.role });

async function createUser(username, password) {
  const name = String(username || "").trim();
  if (!USERNAME.test(name)) throw Object.assign(new Error("Pick a username of 3–32 letters, digits, dots, dashes or underscores"), { status: 400 });
  if (String(password || "").length < 6) throw Object.assign(new Error("Pick a password of at least 6 characters"), { status: 400 });
  if (await get("SELECT username FROM users WHERE lower(username)=lower(?)", [name])) throw Object.assign(new Error("That username is taken"), { status: 409 });
  const first = !(await get("SELECT username FROM users LIMIT 1"));
  const owner = ownerName();
  const role = owner ? (name.toLowerCase() === owner ? "owner" : "user") : first ? "owner" : "user";
  await run("INSERT INTO users(username, display_name, role, password_hash, created_at) VALUES(?,?,?,?,?)", [name, name, role, hashPassword(password), Date.now()]);
  return get("SELECT * FROM users WHERE username=?", [name]);
}

/** Sign in: a fresh session id (no session fixation), then the user on it. */
function signIn(req, user) {
  return new Promise((resolve, reject) =>
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.user = { username: user.username, role: user.role };
      req.session.save((e) => (e ? reject(e) : resolve()));
    }),
  );
}

/** Every request: the person's current role from the database (req.access). */
function accessMiddleware() {
  return async (req, _res, next) => {
    const u = getSessionUser(req);
    if (!u?.username) return next();
    try {
      const row = await get("SELECT username, role FROM users WHERE username=?", [u.username]);
      if (!row) {
        req.session.user = null;
        return next();
      }
      req.session.user.role = row.role;
      req.access = { role: row.role };
    } catch {}
    next();
  };
}

function createUserRouter() {
  const router = express.Router();
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: process.env.NODE_ENV === "test" ? 1000 : 30, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: "Too many tries. Wait a few minutes." } });
  const h = (fn) => (req, res) =>
    fn(req, res).catch((e) => res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.status ? e.message : "Something went wrong" }));

  router.get("/api/user/me", h(async (req, res) => {
    const u = getSessionUser(req);
    const anyone = await get("SELECT username FROM users LIMIT 1");
    res.json({ ok: true, user: u && req.access ? { username: u.username, role: req.access.role, mayHive: ["owner", "admin"].includes(req.access.role) } : null, setup: !anyone, signup: process.env.HIVE_SIGNUP !== "closed" });
  }));

  router.post("/api/user/register", authLimiter, h(async (req, res) => {
    const anyone = await get("SELECT username FROM users LIMIT 1");
    if (anyone && process.env.HIVE_SIGNUP === "closed") return res.status(403).json({ ok: false, error: "Sign-up is closed. Ask the owner." });
    const user = await createUser(req.body?.username, req.body?.password);
    await signIn(req, user);
    res.json({ ok: true, user: publicUser(user) });
  }));

  router.post("/api/user/login", authLimiter, h(async (req, res) => {
    const user = await get("SELECT * FROM users WHERE lower(username)=lower(?)", [String(req.body?.username || "").trim()]);
    if (!user || !verifyPassword(req.body?.password, user.password_hash)) return res.status(401).json({ ok: false, error: "Wrong username or password" });
    await signIn(req, user);
    res.json({ ok: true, user: publicUser(user) });
  }));

  router.post("/api/user/logout", (req, res) => {
    if (!req.session) return res.json({ ok: true });
    req.session.destroy(() => res.clearCookie("hive.sid").json({ ok: true }));
  });

  // The owner manages the team: list everyone, make someone an admin or a user.
  const ownerOnly = (req, res, next) => (req.access?.role === "owner" ? next() : res.status(404).json({ ok: false, error: "API endpoint not found" }));
  router.get("/api/user/team", ownerOnly, h(async (_req, res) => {
    res.json({ ok: true, people: (await all("SELECT username, display_name, role, created_at FROM users ORDER BY created_at")).map((u) => ({ ...publicUser(u), createdAt: u.created_at })) });
  }));
  router.post("/api/user/role", ownerOnly, h(async (req, res) => {
    const role = String(req.body?.role || "");
    if (!ROLES.includes(role) || role === "owner") return res.status(400).json({ ok: false, error: "Role must be admin or user" });
    const target = await get("SELECT username, role FROM users WHERE username=?", [String(req.body?.username || "")]);
    if (!target) return res.status(404).json({ ok: false, error: "No such person" });
    if (target.role === "owner") return res.status(400).json({ ok: false, error: "The owner's role can't change" });
    await run("UPDATE users SET role=? WHERE username=?", [role, target.username]);
    // Live Hive connections of someone who lost access are dropped.
    if (role === "user") {
      require("./hive/hub")
        .recheck(async (name) => ["owner", "admin"].includes((await get("SELECT role FROM users WHERE username=?", [name]))?.role))
        .catch(() => {});
    }
    res.json({ ok: true });
  }));

  return router;
}

module.exports = { initUserTables, sessionMiddleware, accessMiddleware, createUserRouter, hashPassword, verifyPassword };
