#!/usr/bin/env node
// Small database jobs for the deploy scripts (run from apps/server, so better-sqlite3 resolves).
//   node scripts/hive-db.mjs locked <hive.db>          people with passkey-locked keys (exit 3 if any)
//   node scripts/hive-db.mjs backup <hive.db> <file>   a consistent copy while Hive runs (SQLite online backup)
//   node scripts/hive-db.mjs check  <hive.db>          integrity check and row counts
import Database from 'better-sqlite3';

const [cmd, file, dest] = process.argv.slice(2);
if (!cmd || !file) { console.error('Usage: hive-db.mjs locked|backup|check <hive.db> [dest]'); process.exit(2); }

if (cmd === 'locked') {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  const rows = db.prepare(`select u.username as who, count(*) as n from vault_items v join users u on u.id = v.user_id where v.locked = 1 group by u.username`).all();
  for (const r of rows) console.log(`${r.who}: ${r.n} locked key${r.n === 1 ? '' : 's'}`);
  process.exit(rows.length ? 3 : 0);
} else if (cmd === 'backup') {
  if (!dest) { console.error('backup needs a destination file'); process.exit(2); }
  const db = new Database(file, { readonly: true, fileMustExist: true });
  await db.backup(dest);
  const copy = new Database(dest, { readonly: true });
  const ok = copy.pragma('integrity_check', { simple: true });
  if (ok !== 'ok') { console.error(`The copy failed its check: ${ok}`); process.exit(1); }
  console.log(`Backed up to ${dest}`);
} else if (cmd === 'check') {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  const ok = db.pragma('integrity_check', { simple: true });
  const users = db.prepare('select count(*) as n from users').get().n;
  console.log(JSON.stringify({ integrity: ok, users }));
  process.exit(ok === 'ok' ? 0 : 1);
} else { console.error(`Unknown command: ${cmd}`); process.exit(2); }
