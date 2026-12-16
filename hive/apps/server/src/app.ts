import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { openDb, type DB } from './db/index.js';
import { loadInstanceKey } from './lib/crypto.js';
import { EventBus } from './lib/events.js';
import { HttpError } from './lib/errors.js';
import { getSetting } from './lib/settings.js';
import { loadSession, type SessionInfo, type SessionUser } from './auth/session.js';
import { routes } from './routes/index.js';
import { wireMemberships } from './bridge/membership.js';
import { wireExams } from './bridge/master.js';
import { BridgeHub } from './bridge/hub.js';
import { Sessions } from './bridge/sessions.js';
import { Engine, registerBuildStages } from './pipeline/engine.js';
import { registerCheckStages } from './pipeline/stages-checks.js';
import { registerShipStages } from './pipeline/stages-ship.js';
import { settlePasskeySites } from './auth/sites.js';
import { Scout } from './scout/scout.js';
import { ChatService } from './chat/chat.js';
import { TeamRunner } from './chat/teamup.js';
import { Helper } from './scout/helper.js';
import { Builder } from './build/builder.js';
import { wireScout } from './scout/rules.js';
import { syncWebhook } from './github/addresses.js';

export type Hive = { scout: Scout; helper: Helper; chat: ChatService; team: TeamRunner; builder: Builder; routes: { method: string; url: string }[]; config: Config; db: DB; instanceKey: Buffer; bus: EventBus; version: string; jobs: { stop(): void } | null; fetch: typeof fetch; startedAt: number;
  /** Lock keys opened by a passkey, held in memory only, per session. Lost on restart by design. */
  unlocks: Map<string, { userId: string; key: Buffer; until: number }>;
  /** Live Bridge connections and the agent sessions open on them. */
  bridges: BridgeHub; sessions: Sessions;
  /** The pipeline: runs, their agent turns and the Inbox. */
  engine: Engine };

declare module 'fastify' {
  interface FastifyInstance { hive: Hive }
  interface FastifyRequest { user?: SessionUser; session?: SessionInfo }
}

const VERSION = (() => {
  try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string; } catch { return '0.0.0'; }
})();

export async function buildApp(config: Config, opts: { logger?: boolean; db?: DB; fetch?: typeof fetch } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ? { level: config.production ? 'info' : 'debug', redact: ['req.headers.cookie', 'req.headers.authorization'] } : false,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });
  // Every route, as registered: the isolation tests walk this list so no endpoint is forgotten.
  const routeList: { method: string; url: string }[] = [];
  app.addHook('onRoute', (r) => { for (const m of [r.method].flat()) if (m !== 'HEAD') routeList.push({ method: m, url: r.url }); });
  const db = opts.db ?? openDb(join(config.dataDir, 'hive.db'));
  const hive: Hive = { config, db, instanceKey: loadInstanceKey(config.dataDir, config.instanceKey), bus: new EventBus(db), version: VERSION, jobs: null, fetch: opts.fetch ?? globalThis.fetch, startedAt: Date.now(), unlocks: new Map() } as Omit<Hive, 'bridges' | 'sessions' | 'engine' | 'scout' | 'chat' | 'team' | 'builder'> as Hive;
  hive.routes = routeList;
  hive.bridges = new BridgeHub(hive);
  hive.sessions = new Sessions(hive);
  hive.engine = new Engine(hive);
  hive.scout = new Scout(hive);
  hive.chat = new ChatService(hive);
  hive.team = new TeamRunner(hive);
  hive.builder = new Builder(hive);
  hive.helper = new Helper(hive);
  wireScout(hive);
  registerBuildStages(hive.engine);
  registerCheckStages(hive.engine);
  registerShipStages(hive.engine);
  wireMemberships(hive);
  wireExams(hive);
  settlePasskeySites(hive);
  // If Hive moved to another address, point the GitHub App's webhook here (quietly; the Control Room shows the result).
  app.addHook('onReady', async () => { if (config.production) void syncWebhook(hive); });
  app.decorate('hive', hive);
  app.addHook('onClose', async () => { hive.engine.stop(); hive.jobs?.stop(); hive.sessions.close(); hive.bridges.close(); hive.unlocks.clear(); db.$client.close(); });

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(websocket, { options: { maxPayload: 512 * 1024 } });

  app.addHook('onRequest', async (req) => {
    await loadSession(req);
    // CSRF: state-changing API calls must come from our own pages. Cookies are SameSite=Strict as well.
    // Webhooks from GitHub and Bridge calls (/api/bridge/…) authenticate with signatures/tokens instead.
    if (req.url.startsWith('/api/') && !req.url.startsWith('/api/github/webhook') && !req.url.startsWith('/api/bridge/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (req.headers['x-hive'] !== '1' || (origin && origin !== config.origin)) throw new HttpError(403, 'csrf', 'Request blocked.');
    }
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    // A web page Scout made runs in its own sandbox (an opaque origin): it can't read Hive's cookies or pages.
    if (req.url.startsWith('/preview/')) {
      reply.header('X-Frame-Options', 'SAMEORIGIN');
      // It may load libraries, fonts and pictures, but can't send anything anywhere: no fetch, no forms, no pop-ups.
      reply.header('Content-Security-Policy', [
        // Builder previews (/preview/b/…) may submit forms to their own scripts; form-action 'none' still sends nothing.
        `sandbox allow-scripts allow-modals${req.url.startsWith('/preview/b/') ? ' allow-forms' : ''}`, "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' https:", "style-src 'unsafe-inline' https:",
        'img-src data: blob: https:', 'font-src data: https:', 'media-src data: blob: https:', "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'",
      ].join('; '));
      return;
    }
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    // Cloudflare's bot check is allowed only once the owner adds Turnstile keys.
    const cf = getSetting(hive.db, 'turnstile') ? ' https://challenges.cloudflare.com' : '';
    reply.header('Content-Security-Policy', [
      "default-src 'self'", `script-src 'self'${cf}`, ...(cf ? [`frame-src${cf}`] : []), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://image.pollinations.ai",
      "font-src 'self'", "connect-src 'self' https://image.pollinations.ai", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self' https://github.com",
    ].join('; '));
    if (config.secureCookies) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'invalid', message: 'Check the highlighted fields.', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode === 429) return reply.status(429).send({ error: 'rate_limited', message: 'Too many attempts. Wait a minute and try again.' });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: 'bad_request', message: e.message });
    req.log.error(err);
    return reply.status(500).send({ error: 'server', message: 'Something went wrong on the server.' });
  });

  for (const r of routes) await app.register(r);
  app.addHook('onReady', async () => hive.engine.start());

  // The web app (built by apps/web) with SPA fallback.
  const webDir = config.webDir ?? join(process.cwd(), '../web/dist');
  if (existsSync(join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webDir, wildcard: false, maxAge: '1h',
      setHeaders: (res, path) => {
        if (path.endsWith('sw.js') || path.endsWith('.webmanifest')) res.header('Cache-Control', 'no-cache'); // updates reach phones at once
        else if (path.includes('/assets/')) res.header('Cache-Control', 'public, max-age=31536000, immutable'); // hashed file names
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.status(404).send({ error: 'not_found', message: 'Not found.' });
      return reply.type('text/html').header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  }
  return app;
}
