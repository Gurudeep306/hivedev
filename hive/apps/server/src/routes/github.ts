import type { FastifyInstance } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { requireRole, requireStepUp } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { badRequest, forbidden, HttpError } from '../lib/errors.js';
import { sha256, token } from '../lib/ids.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';

import { appRecord, appSecrets, type AppRecord, type AppSecrets as Secrets } from '../github/client.js';
import { connectGithub, forgetGithub, githubAccount } from '../github/user.js';
import { githubAddresses, lastAddressCheck, syncWebhook } from '../github/addresses.js';
import { requireUser } from '../auth/session.js';

/**
 * One GitHub App per instance, created with GitHub's manifest flow: the owner clicks once,
 * GitHub creates the app with exactly these (minimal) permissions, and hands the keys back here.
 */
export async function githubRoutes(app: FastifyInstance) {
  const { db, config } = app.hive;
  const key = deriveKey(app.hive.instanceKey, 'github-app');
  const record = () => appRecord(app.hive);
  const secrets = (r: AppRecord): Secrets => appSecrets(app.hive, r);

  app.get('/api/admin/github', async (req) => {
    requireRole(req, 'admin');
    const r = record();
    return r ? { connected: true, id: r.id, slug: r.slug, owner: r.owner, htmlUrl: r.htmlUrl, installUrl: `${r.htmlUrl}/installations/new`, createdAt: r.createdAt,
      // A personal app's settings page; an organization's app lives under the organization's settings instead.
      settingsUrl: `https://github.com/settings/apps/${r.slug}`, orgSettingsUrl: r.owner ? `https://github.com/organizations/${r.owner}/settings/apps/${r.slug}` : null,
      addresses: githubAddresses(config.origin), check: lastAddressCheck(app.hive) ?? null } : { connected: false };
  });

  /** Check (and fix) the webhook address now, e.g. right after moving Hive. */
  app.post('/api/admin/github/addresses', async (req) => {
    requireRole(req, 'admin');
    const c = await syncWebhook(app.hive);
    if (c?.webhook === 'fixed') audit(req, 'github.webhook_moved', c.was ?? null, { to: githubAddresses(config.origin).webhook });
    return { check: c };
  });

  app.post('/api/admin/github/manifest', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    if (record()) throw badRequest('exists', 'A GitHub App is already connected. Disconnect it first.');
    const { org } = z.object({ org: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).optional() }).parse(req.body);
    const state = token(24);
    setSetting(db, 'github.state', { hash: sha256(state), expiresAt: Date.now() + 30 * 60_000 });
    const host = new URL(config.origin).host;
    const manifest = {
      name: `Hive ${host}`.slice(0, 34),
      url: config.origin,
      hook_attributes: { url: `${config.origin}/api/github/webhook`, active: true },
      redirect_url: `${config.origin}/api/github/callback`,
      callback_urls: [`${config.origin}/api/github/oauth`],
      description: 'Hive: runs your AI agents against your repositories, with your review.',
      public: false,
      default_permissions: { contents: 'write', pull_requests: 'write', issues: 'write', checks: 'read', statuses: 'read', actions: 'read', metadata: 'read' },
      default_events: ['push', 'pull_request', 'pull_request_review', 'check_run', 'check_suite', 'status', 'workflow_run', 'issues', 'issue_comment'],
    };
    const action = org ? `https://github.com/organizations/${org}/settings/apps/new?state=${state}` : `https://github.com/settings/apps/new?state=${state}`;
    audit(req, 'github.manifest_started', org ?? null);
    return { action, manifest };
  });

  /** GitHub redirects here after the app is created. The session cookie is SameSite=Strict and is not sent on this
   *  cross-site redirect, so the single-use state is what proves the owner started it. */
  app.get('/api/github/callback', async (req, reply) => {
    const q = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{4,100}$/), state: z.string().max(100) }).parse(req.query);
    const st = getSetting<{ hash: string; expiresAt: number }>(db, 'github.state');
    deleteSetting(db, 'github.state');
    if (!st || st.expiresAt < Date.now() || !safeEq(st.hash, sha256(q.state))) throw forbidden('This GitHub link expired. Start again from the Control Room.');
    const res = await app.hive.fetch(`${config.githubApi}/app-manifests/${q.code}/conversions`, { method: 'POST', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hive-server', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!res.ok) throw new HttpError(502, 'github', `GitHub refused the app creation (${res.status}).`);
    const g = await res.json() as { id: number; slug: string; owner?: { login?: string }; html_url: string; client_id: string; client_secret: string; webhook_secret: string; pem: string };
    const sealed = seal(key, Buffer.from(JSON.stringify({ pem: g.pem, webhookSecret: g.webhook_secret, clientSecret: g.client_secret } satisfies Secrets)), 'github-app').toString('base64');
    setSetting(db, 'github.app', { id: g.id, slug: g.slug, owner: g.owner?.login ?? '', htmlUrl: g.html_url, clientId: g.client_id, sealed, createdAt: Date.now() } satisfies AppRecord);
    audit(req, 'github.connected', g.slug, { id: g.id }, null);
    app.hive.bus.publish('github.connected', { slug: g.slug }, 'admins');
    return reply.redirect('/settings/github?connected=1');
  });

  // ── Your own GitHub account, for Copilot-led runs ──
  app.get('/api/github/account', async (req) => {
    const u = requireUser(req);
    return { account: githubAccount(app.hive, u.id), available: !!appRecord(app.hive) };
  });

  /** Starts sign-in on github.com through Hive's GitHub App. The state is single-use and ties the answer to you. */
  app.post('/api/github/account/connect', async (req) => {
    const u = requireUser(req);
    const r = appRecord(app.hive);
    if (!r) throw new HttpError(409, 'no_github', 'An owner has to connect the GitHub App first (Admin panel → GitHub).');
    const state = token(24);
    setSetting(db, `github.ustate.${sha256(state)}`, { userId: u.id, expiresAt: Date.now() + 10 * 60_000 });
    const q = new URLSearchParams({ client_id: r.clientId, state, redirect_uri: `${config.origin}/api/github/oauth` });
    return { url: `${config.githubWeb}/login/oauth/authorize?${q}` };
  });

  /** github.com sends you back here. The session cookie isn't sent on this cross-site redirect; the state says who you are. */
  app.get('/api/github/oauth', async (req, reply) => {
    const q = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{4,100}$/), state: z.string().max(100) }).parse(req.query);
    const k = `github.ustate.${sha256(q.state)}`;
    const st = getSetting<{ userId: string; expiresAt: number }>(db, k);
    deleteSetting(db, k);
    if (!st || st.expiresAt < Date.now()) throw forbidden('This GitHub link expired. Start again from Settings → GitHub account.');
    const login = await connectGithub(app.hive, st.userId, q.code);
    audit(req, 'github.account_connected', login, {}, st.userId);
    return reply.redirect('/settings?github=connected');
  });

  app.delete('/api/github/account', async (req) => {
    const u = requireUser(req);
    forgetGithub(app.hive, u.id);
    audit(req, 'github.account_disconnected', u.id, {});
    return { ok: true, note: 'Hive forgot your GitHub sign-in. To revoke it on GitHub too: Settings → Applications → Authorized GitHub Apps.' };
  });

  app.delete('/api/admin/github', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    const r = record();
    deleteSetting(db, 'github.app');
    audit(req, 'github.disconnected', r?.slug ?? null);
    return { ok: true, note: r ? `Also delete the app on GitHub: ${r.htmlUrl}/advanced` : undefined };
  });

  // Webhooks: raw body, HMAC-SHA256 checked against the app's secret. Handling arrives with the pipeline (phase 5).
  await app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    scope.post('/api/github/webhook', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req) => {
      const r = record();
      if (!r) throw forbidden('No GitHub App is connected.');
      const sig = String(req.headers['x-hub-signature-256'] ?? '');
      const mac = 'sha256=' + createHmac('sha256', secrets(r).webhookSecret).update(req.body as Buffer).digest('hex');
      if (!safeEq(sig, mac)) throw forbidden('Bad signature.');
      const event = String(req.headers['x-github-event'] ?? 'unknown');
      const payload = JSON.parse((req.body as Buffer).toString('utf8')) as { action?: string; repository?: { full_name?: string }; sha?: string; check_run?: { head_sha?: string }; check_suite?: { head_sha?: string }; workflow_run?: { head_sha?: string }; pull_request?: { head?: { sha?: string } } };
      const sha = payload.check_run?.head_sha ?? payload.check_suite?.head_sha ?? payload.workflow_run?.head_sha ?? payload.sha ?? payload.pull_request?.head?.sha;
      if (sha && payload.repository?.full_name) app.hive.engine.nudge(payload.repository.full_name, sha);
      app.hive.bus.publish(`github.${event}`, { action: payload.action, repo: payload.repository?.full_name, delivery: req.headers['x-github-delivery'] }, 'admins');
      return { ok: true };
    });
  });
}

function safeEq(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
