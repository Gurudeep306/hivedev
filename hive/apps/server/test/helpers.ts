import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { loadConfig, type Config } from '../src/config.js';
import { buildApp } from '../src/app.js';

export const ORIGIN = 'https://hive.test';

export async function makeApp(overrides: Partial<Config> = {}, opts: { fetch?: typeof fetch } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hive-test-'));
  const config = loadConfig({ HIVE_ORIGIN: ORIGIN, HIVE_DATA_DIR: dir } as NodeJS.ProcessEnv, overrides);
  const app = await buildApp(config, opts);
  return { app, dir, cleanup: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/** A tiny browser: keeps cookies and sends the CSRF header like the web app does. */
export class Client {
  cookies = new Map<string, string>();
  constructor(public app: FastifyInstance) {}
  async req(method: InjectOptions['method'], url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method, url, payload: body as InjectOptions['payload'],
      headers: { 'x-hive': '1', origin: ORIGIN, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
    });
    for (const c of res.cookies) { if (c.value && !(c.maxAge === 0) ) this.cookies.set(c.name, c.value); else this.cookies.delete(c.name); }
    let json: any = null;
    try { json = res.json(); } catch { /* not json */ }
    return { status: res.statusCode, json, res };
  }
  get = (u: string) => this.req('GET', u);
  post = (u: string, b?: unknown) => this.req('POST', u, b ?? {});
  patch = (u: string, b?: unknown) => this.req('PATCH', u, b ?? {});
  put = (u: string, b?: unknown) => this.req('PUT', u, b ?? {});
  del = (u: string) => this.req('DELETE', u);
}

import { readFileSync } from 'node:fs';
export const PASSWORD = 'correct horse battery staple';

/** Sets up a fresh instance and returns a signed-in owner client. */
export async function setupOwner(t: { app: FastifyInstance; dir: string }, username = 'owner') {
  const c = new Client(t.app);
  const setupCode = readFileSync(join(t.dir, 'setup-code'), 'utf8').trim();
  const r = await c.post('/api/setup', { setupCode, username, displayName: 'Owner', password: PASSWORD });
  if (r.status !== 200) throw new Error(`setup failed: ${JSON.stringify(r.json)}`);
  return { c, recoveryCodes: r.json.recoveryCodes as string[] };
}

/** Invites someone with a role and returns their signed-in client. */
export async function invite(owner: Client, role: 'admin' | 'member' | 'viewer', username: string) {
  const inv = await owner.post('/api/invites', { role });
  const tok = String(inv.json.url).split('/invite/')[1];
  const c = new Client(owner.app);
  const r = await c.post(`/api/invites/open/${tok}/accept`, { username, displayName: username, password: PASSWORD });
  if (r.status !== 200) throw new Error(`invite failed: ${JSON.stringify(r.json)}`);
  const me = await c.get('/api/auth/me');
  return { c, id: me.json.user.id as string };
}
