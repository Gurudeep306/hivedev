// The database helper every Hive module uses: run / get / all, with the same
// results as before Hive left Nexora.
//
//   • Local (default): one SQLite file, DB_PATH (default ./hive.db; ":memory:"
//     when NODE_ENV=test). Uses Node's built-in node:sqlite.
//   • Cloud: set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) to use a hosted
//     libSQL / Turso database. Point it at the database that held Nexora's
//     hive_* tables (Nexora's TURSO_HIVE_URL) to keep every key, chat and
//     project.
"use strict";

const path = require("path");

const IS_TEST = process.env.NODE_ENV === "test";
const REMOTE_URL = IS_TEST ? "" : String(process.env.TURSO_DATABASE_URL || "").trim();
const DB_PATH = process.env.DB_PATH || (IS_TEST ? ":memory:" : path.join(__dirname, "..", "hive.db"));

let libsql = null;
let db = null;

if (REMOTE_URL) {
  const { createClient } = require("@libsql/client");
  libsql = createClient({ url: REMOTE_URL, authToken: String(process.env.TURSO_AUTH_TOKEN || "").trim() || undefined, intMode: "number" });
} else {
  const { DatabaseSync } = require("node:sqlite");
  db = new DatabaseSync(DB_PATH);
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA busy_timeout = 5000");
  } catch {}
}

function toValue(v) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}
function toArgs(params) {
  if (params == null) return [];
  if (Array.isArray(params)) return params.map(toValue);
  if (typeof params === "object") {
    const out = {};
    for (const [k, v] of Object.entries(params)) out[k.replace(/^[$:@]/, "")] = toValue(v);
    return out;
  }
  return [toValue(params)];
}
function plainRow(row, columns) {
  if (!row) return undefined;
  const o = {};
  for (const c of columns) o[c] = row[c];
  return o;
}
async function remote(sql, params) {
  try {
    return await libsql.execute({ sql, args: toArgs(params) });
  } catch (err) {
    if (err && typeof err.message === "string") err.message += ` [sql] ${String(sql).slice(0, 160)}`;
    throw err;
  }
}
function local(method, sql, params) {
  const stmt = db.prepare(sql);
  const args = toArgs(params);
  return Array.isArray(args) ? stmt[method](...args) : stmt[method](args);
}

/** Run a statement: { lastID, changes }. */
async function run(sql, params = []) {
  if (libsql) {
    const rs = await remote(sql, params);
    return { lastID: rs.lastInsertRowid == null ? 0 : Number(rs.lastInsertRowid), changes: Number(rs.rowsAffected || 0) };
  }
  const r = local("run", sql, params);
  return { lastID: Number(r?.lastInsertRowid || 0), changes: Number(r?.changes || 0) };
}

/** The first row, or undefined. */
async function get(sql, params = []) {
  if (libsql) {
    const rs = await remote(sql, params);
    return plainRow(rs.rows[0], rs.columns);
  }
  const r = local("get", sql, params);
  return r == null ? undefined : { ...r };
}

/** Every row. */
async function all(sql, params = []) {
  if (libsql) {
    const rs = await remote(sql, params);
    return rs.rows.map((r) => plainRow(r, rs.columns));
  }
  return local("all", sql, params).map((r) => ({ ...r }));
}

/** Where the data lives, for the health check. */
const dbInfo = () => ({ driver: libsql ? "libsql" : "sqlite", target: libsql ? REMOTE_URL.replace(/\?.*$/, "") : DB_PATH });

/** The tables Hive itself needs besides hive_* (people, sessions, audit). */
const initDb = () => require("./users").initUserTables();

module.exports = { run, get, all, dbInfo, initDb };
