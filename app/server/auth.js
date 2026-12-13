// One owner, no public sign-up. The owner is created once with SETUP_CODE;
// afterwards the only way in is the owner's username and password.
import crypto from "node:crypto";
import express from "express";

const COOKIE = "hive_session";
const SESSION_DAYS = 30;
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt.toString("base64")}:${hash.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || "").split(":");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = crypto.scryptSync(String(password || ""), Buffer.from(salt, "base64"), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}

function safeEqual(a, b) {
  const x = Buffer.from(sha256(String(a)));
  const y = Buffer.from(sha256(String(b)));
  return crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

/** A small fixed-window limiter per IP, kept in memory. */
export function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    let h = hits.get(key);
    if (!h || h.reset < now) h = { count: 0, reset: now + windowMs };
    h.count++;
    hits.set(key, h);
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    if (h.count > max) return res.status(429).json({ error: "Too many attempts. Wait a few minutes and try again." });
    next();
  };
}

const USERNAME = /^[a-zA-Z0-9_.-]{3,32}$/;

export function createAuth({ db, config }) {
  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    db.run("INSERT INTO auth_sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha256(token), userId, Date.now() + SESSION_DAYS * 86400_000);
    res.cookie(COOKIE, token, { httpOnly: true, secure: config.production, sameSite: "lax", maxAge: SESSION_DAYS * 86400_000, path: "/" });
  }

  /** Puts req.user on every request that carries a live session. */
  function loadUser(req, _res, next) {
    const token = readCookie(req, COOKIE);
    if (token) {
      const row = db.get(
        "SELECT u.id, u.username FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
        sha256(token),
        Date.now(),
      );
      if (row) req.user = { id: row.id, username: row.username };
    }
    next();
  }

  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Sign in first." });
    next();
  }

  const router = express.Router();
  const limiter = rateLimit({ windowMs: 15 * 60_000, max: config.production ? 10 : 1000 });
  const ownerExists = () => !!db.get("SELECT id FROM users LIMIT 1");

  router.get("/state", (req, res) => {
    res.json({ setupNeeded: !ownerExists(), setupCodeRequired: !!config.setupCode || config.production, user: req.user || null });
  });

  router.post("/setup", limiter, (req, res) => {
    if (ownerExists()) return res.status(403).json({ error: "This Hive already has an owner." });
    if (config.production && !config.setupCode) return res.status(403).json({ error: "Set SETUP_CODE on the server to claim this Hive." });
    if (config.setupCode && !safeEqual(req.body?.setupCode || "", config.setupCode)) return res.status(403).json({ error: "Wrong setup code." });
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    if (!USERNAME.test(username)) return res.status(400).json({ error: "Use 3–32 letters, digits, dots, dashes or underscores for the username." });
    if (password.length < 10) return res.status(400).json({ error: "Use a password of at least 10 characters." });
    const r = db.run("INSERT INTO users(username, password_hash, created_at) VALUES (?, ?, ?)", username, hashPassword(password), Date.now());
    startSession(res, Number(r.lastInsertRowid));
    res.json({ user: { id: Number(r.lastInsertRowid), username } });
  });

  router.post("/login", limiter, (req, res) => {
    const user = db.get("SELECT * FROM users WHERE username = ?", String(req.body?.username || "").trim());
    if (!user || !verifyPassword(req.body?.password, user.password_hash)) return res.status(401).json({ error: "Wrong username or password." });
    db.run("DELETE FROM auth_sessions WHERE expires_at < ?", Date.now());
    startSession(res, user.id);
    res.json({ user: { id: user.id, username: user.username } });
  });

  router.post("/logout", (req, res) => {
    const token = readCookie(req, COOKIE);
    if (token) db.run("DELETE FROM auth_sessions WHERE token_hash = ?", sha256(token));
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  router.post("/password", requireUser, limiter, (req, res) => {
    const user = db.get("SELECT * FROM users WHERE id = ?", req.user.id);
    if (!verifyPassword(req.body?.current, user.password_hash)) return res.status(403).json({ error: "Your current password is wrong." });
    const next = String(req.body?.next || "");
    if (next.length < 10) return res.status(400).json({ error: "Use a password of at least 10 characters." });
    db.run("UPDATE users SET password_hash = ? WHERE id = ?", hashPassword(next), user.id);
    // Sign out every other device.
    db.run("DELETE FROM auth_sessions WHERE user_id = ?", user.id);
    startSession(res, user.id);
    res.json({ ok: true });
  });

  return { router, loadUser, requireUser };
}
