import Database from 'better-sqlite3';
import { and, desc, eq, lt } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Hive } from '../app.js';
import { backups } from '../db/schema.js';
import { deriveKey, open, seal } from './crypto.js';
import { newId } from './ids.js';

const AAD = 'hive-backup:v1';
export const KEEP_NIGHTLY_DAYS = 7;
export const KEEP_MANUAL = 5;
const dir = (h: Pick<Hive, 'config'>) => { const d = join(h.config.dataDir, 'backups'); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
const backupKey = (h: Pick<Hive, 'instanceKey'>) => deriveKey(h.instanceKey, 'backup');

/** Online SQLite backup → gzip → AES-256-GCM with a key derived from the instance key. */
export async function runBackup(h: Pick<Hive, 'config' | 'db' | 'instanceKey'>, kind: 'nightly' | 'manual') {
  const id = newId('bk_'), at = Date.now();
  const stamp = new Date(at).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tmp = join(dir(h), `.${id}.db`);
  await h.db.$client.backup(tmp);
  try {
    const sealed = seal(backupKey(h), gzipSync(readFileSync(tmp)), AAD);
    const file = `hive-${stamp}-${kind}-${id.slice(-6)}.hivebak`;
    writeFileSync(join(dir(h), file), sealed, { mode: 0o600 });
    chmodSync(join(dir(h), file), 0o600);
    const row = { id, at, file, bytes: sealed.length, sha256: createHash('sha256').update(sealed).digest('hex'), kind };
    h.db.insert(backups).values(row).run();
    prune(h);
    return row;
  } finally { rmSync(tmp, { force: true }); }
}

export function prune(h: Pick<Hive, 'config' | 'db'>) {
  const old = h.db.select().from(backups).where(and(eq(backups.kind, 'nightly'), lt(backups.at, Date.now() - KEEP_NIGHTLY_DAYS * 864e5))).all();
  const manual = h.db.select().from(backups).where(eq(backups.kind, 'manual')).orderBy(desc(backups.at)).all().slice(KEEP_MANUAL);
  for (const b of [...old, ...manual]) { rmSync(join(dir(h), b.file), { force: true }); h.db.delete(backups).where(eq(backups.id, b.id)).run(); }
}

export const backupPath = (h: Pick<Hive, 'config'>, file: string) => join(dir(h), file);

/** Restore test: decrypt into a temp file, open it read-only, run an integrity check. Never touches the live database. */
export function verifyBackup(h: Pick<Hive, 'config' | 'db' | 'instanceKey'>, id: string) {
  const b = h.db.select().from(backups).where(eq(backups.id, id)).get();
  if (!b) throw new Error('No such backup');
  const tmp = join(dir(h), `.verify-${id}.db`);
  try {
    const sealed = readFileSync(backupPath(h, b.file));
    if (createHash('sha256').update(sealed).digest('hex') !== b.sha256) return { ok: false, reason: 'The file changed since it was made.' };
    writeFileSync(tmp, gunzipSync(open(backupKey(h), sealed, AAD)), { mode: 0o600 });
    const d = new Database(tmp, { readonly: true });
    try {
      const integrity = d.pragma('integrity_check', { simple: true });
      const users = (d.prepare('select count(*) n from users').get() as { n: number }).n;
      const ok = integrity === 'ok';
      if (ok) h.db.update(backups).set({ verifiedAt: Date.now() }).where(eq(backups.id, id)).run();
      return { ok, integrity, users, bytes: statSync(tmp).size };
    } finally { d.close(); }
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  } finally { if (existsSync(tmp)) rmSync(tmp, { force: true }); }
}
