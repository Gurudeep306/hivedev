import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeApp } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { t = await makeApp(); });
afterAll(() => t.cleanup());

it('applies migrations with WAL and foreign keys on', () => {
  const c = t.app.hive.db.$client;
  const tables = c.prepare("select name from sqlite_master where type='table'").all().map((r: any) => r.name);
  for (const name of ['users', 'passkeys', 'sessions', 'recovery_codes', 'invites', 'vault_items', 'audit_log', 'events', 'settings', 'backups']) expect(tables).toContain(name);
  expect(c.pragma('journal_mode', { simple: true })).toBe('wal');
  expect(c.pragma('foreign_keys', { simple: true })).toBe(1);
});
