// The deploy scripts' database helper: locked-key check, online backup, integrity check.
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vaultItems } from '../src/db/schema.js';
import { makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => { t = await makeApp(); });
afterEach(() => t.cleanup());
const tool = (...a: string[]) => spawnSync(process.execPath, ['scripts/hive-db.mjs', ...a], { encoding: 'utf8' });

describe('hive-db.mjs', () => {
  it('names people with locked keys, backs up while running, and checks a copy', async () => {
    const { c } = await setupOwner(t);
    const db = join(t.dir, 'hive.db');
    expect(tool('locked', db).status).toBe(0);
    const uid = (await c.get('/api/auth/me')).json.user.id as string;
    t.app.hive.db.insert(vaultItems).values({ id: 'v1', userId: uid, kind: 'api-key', name: 'x', sealed: Buffer.alloc(8), locked: true, updatedAt: Date.now() }).run();
    const l = tool('locked', db);
    expect(l.status).toBe(3);
    expect(l.stdout).toContain('gurudeep: 1 locked key');
    const copy = join(t.dir, 'copy.db');
    expect(tool('backup', db, copy).status).toBe(0);
    expect(JSON.parse(execFileSync(process.execPath, ['scripts/hive-db.mjs', 'check', copy], { encoding: 'utf8' }))).toEqual({ integrity: 'ok', users: 1 });
  });
});
