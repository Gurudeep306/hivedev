import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { sha256, token } from '../lib/ids.js';
import { deleteSetting, getSetting, setSetting } from '../lib/settings.js';
import {
  authorizeUrl, BOX_IDLE_MINUTES, BOX_MACHINE, boxApp, boxGithub, boxStatus, connectBoxGithub, createBox, deleteBox, forgetBoxApp,
  forgetBoxGithub, repairBox, saveBoxApp, startBox, stopBox,
} from '../box/box.js';

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const REF = /^[A-Za-z0-9._/-]{1,200}$/;

/** Your hidden cloud box (a GitHub Codespace in your own account) and the owner's one-time setup for it. */
export async function boxRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;

  // ── Owner: the GitHub OAuth app cloud boxes sign in through ──
  app.get('/api/admin/box', async (req) => {
    requireRole(req, 'admin');
    const a = boxApp(hive);
    return { configured: !!a, clientId: a?.clientId ?? null, repo: a?.repo ?? null, ref: a?.ref ?? null, savedAt: a?.savedAt ?? null, callback: `${config.origin}/api/box/github/callback`, homepage: config.origin };
  });

  app.put('/api/admin/box', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    const b = z.object({ clientId: z.string().trim().regex(/^[A-Za-z0-9._-]{8,80}$/), clientSecret: z.string().trim().regex(/^[A-Za-z0-9._-]{20,100}$/).optional(), repo: z.string().trim().regex(REPO), ref: z.string().trim().regex(REF) }).safeParse(req.body);
    if (!b.success) throw badRequest('bad_box_app', 'Check the client ID, client secret, repository (owner/name) and branch.');
    saveBoxApp(hive, b.data);
    audit(req, 'box.app_saved', b.data.repo, { ref: b.data.ref });
    return { ok: true };
  });

  app.delete('/api/admin/box', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    forgetBoxApp(hive);
    audit(req, 'box.app_removed', null);
    return { ok: true };
  });

  // ── You ──
  app.get('/api/box', async (req) => {
    const u = requireUser(req);
    const github = boxGithub(hive, u.id);
    let box = null, error: string | undefined;
    if (github) { try { box = await boxStatus(hive, u.id); } catch (e) { error = (e as Error).message; } }
    return { available: !!boxApp(hive), github, box, error, machine: { name: BOX_MACHINE, cores: 2, idleMinutes: BOX_IDLE_MINUTES } };
  });

  app.post('/api/box/github', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    const state = token(24);
    const url = authorizeUrl(hive, state);
    setSetting(db, `box.state.${sha256(state)}`, { userId: u.id, expiresAt: Date.now() + 10 * 60_000 });
    return { url };
  });

  /** github.com sends you back here. The session cookie isn't sent on this cross-site redirect; the single-use state says who you are. */
  app.get('/api/box/github/callback', async (req, reply) => {
    const q = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{4,100}$/).optional(), state: z.string().max(100), error: z.string().max(100).optional() }).parse(req.query);
    const k = `box.state.${sha256(q.state)}`;
    const st = getSetting<{ userId: string; expiresAt: number }>(db, k);
    deleteSetting(db, k);
    if (!st || st.expiresAt < Date.now()) throw forbidden('This GitHub link expired. Start again from Your AIs.');
    if (!q.code) return reply.redirect('/keyring?box=declined');
    const login = await connectBoxGithub(hive, st.userId, q.code);
    audit(req, 'box.github_connected', login, {}, st.userId);
    return reply.redirect('/keyring?box=connected');
  });

  app.delete('/api/box/github', async (req) => {
    const u = requireUser(req);
    forgetBoxGithub(hive, u.id);
    audit(req, 'box.github_disconnected', u.id);
    return { ok: true, note: 'Hive forgot your GitHub sign-in. Your box stays on GitHub until you delete it there. To revoke access too: GitHub → Settings → Applications.' };
  });

  /** Makes your box. It can run agents in your name, so this asks you to confirm it's you, like pairing a Bridge. */
  app.post('/api/box', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    requireStepUp(req);
    const box = await createBox(hive, u.id);
    audit(req, 'box.created', box.name);
    return { box };
  });

  app.post('/api/box/start', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    await startBox(hive, u.id);
    return { ok: true };
  });

  app.post('/api/box/stop', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    await stopBox(hive, u.id);
    return { ok: true };
  });

  app.post('/api/box/pair', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    requireStepUp(req);
    await repairBox(hive, u.id);
    audit(req, 'box.pair_code', u.id);
    return { ok: true, note: 'A new pair code is on GitHub for 10 minutes. Stop and start the box to pair it.' };
  });

  app.delete('/api/box', async (req) => {
    const u = requireUser(req);
    await deleteBox(hive, u.id);
    audit(req, 'box.deleted', u.id);
    return { ok: true };
  });
}
