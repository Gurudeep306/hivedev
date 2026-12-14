import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { loadConfig, type Config } from '../src/config.js';
import { buildApp } from '../src/app.js';

export const ORIGIN = 'https://hive.test';

export async function makeApp(overrides: Partial<Config> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hive-test-'));
  const config = loadConfig({ HIVE_ORIGIN: ORIGIN, HIVE_DATA_DIR: dir } as NodeJS.ProcessEnv, overrides);
  const app = await buildApp(config);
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
  del = (u: string) => this.req('DELETE', u);
}
