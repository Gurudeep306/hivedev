import type { FastifyInstance, FastifyReply } from 'fastify';
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { challenges, passkeys, userIdentities, users } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser, startSession } from '../auth/session.js';
import { createUser } from '../auth/users.js';
import { forgetGoogleClient, freeUsername, googleAuthUrl, googleClient, googleRedirect, googleUser, saveGoogleClient, type GoogleUser } from '../auth/google.js';
import { addMember, domainMatches, teamByCode, teamBySlug } from '../auth/teams.js';
import { audit } from '../lib/audit.js';
import { getSetting } from '../lib/settings.js';
import { badRequest, notFound } from '../lib/errors.js';
import { newId, sha256, token } from '../lib/ids.js';

type Pending = { verifier: string; next: string; team?: string; join?: string; link?: string };
const STATE_COOKIE = 'hive_g';
const safeNext = (n?: string) => (n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n.slice(0, 300) : '/');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Leaves the Google round trip with a tiny page that moves on by itself. The session cookie is SameSite=Strict, so a
 * plain redirect from google.com would arrive without it; a move started from our own page carries it.
 */
function moveOn(reply: FastifyReply, to: string) {
  const u = esc(to);
  return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-store')
    .send(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${u}"><title>Signing in · Hive</title><body style="background:#0b0b0c;color:#aaa;font:14px system-ui;display:grid;place-items:center;height:100vh;margin:0"><a href="${u}" style="color:#f2b33d">Continue</a></body>`);
}
const fail = (reply: FastifyReply, p: Pick<Pending, 'team' | 'link'> | null, code: string) =>
  moveOn(reply, p?.link ? `/settings?google=${code}` : `/sign-in?${p?.team ? `team=${encodeURIComponent(p.team)}&` : ''}error=${code}`);

export async function signinRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;
  const signupOpen = () => getSetting<boolean>(db, 'signup.open') === true;

  /** What the sign-in page offers. */
  app.get('/api/auth/options', async () => ({ google: !!googleClient(hive), signupOpen: signupOpen() }));

  // ---- Settings → Sign-in (owner) ----
  app.get('/api/admin/signin', async (req) => {
    requireRole(req, 'admin');
    const c = googleClient(hive);
    return { google: { configured: !!c, clientId: c?.clientId ?? null, updatedAt: c?.updatedAt ?? null, redirectUri: googleRedirect(hive), origin: config.origin } };
  });
  app.put('/api/admin/signin/google', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    const b = z.object({
      clientId: z.string().trim().regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, 'Paste the client ID that ends in .apps.googleusercontent.com.'),
      clientSecret: z.string().trim().min(10, 'Paste the client secret.').max(200),
    }).parse(req.body);
    saveGoogleClient(hive, b.clientId, b.clientSecret);
    audit(req, 'signin.google_set', me.id);
    return { ok: true };
  });
  app.delete('/api/admin/signin/google', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    forgetGoogleClient(hive);
    audit(req, 'signin.google_removed', me.id);
    return { ok: true };
  });

  // ---- Google round trip ----
  app.get('/api/auth/google/start', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = z.object({ next: z.string().max(300).optional(), team: z.string().max(40).optional(), join: z.string().max(20).optional(), link: z.enum(['1']).optional() }).parse(req.query);
    if (!googleClient(hive)) return fail(reply, { team: q.team }, 'google_off');
    const team = q.team ? teamBySlug(hive, q.team) : undefined;
    if (q.team && !team) return fail(reply, null, 'team_unknown');
    if (q.link && !req.user) return fail(reply, null, 'sign_in_first');
    const state = token(24), verifier = token(48);
    const p: Pending = { verifier, next: safeNext(q.next), team: team?.slug, join: q.join, link: q.link ? req.user!.id : undefined };
    db.delete(challenges).where(and(eq(challenges.kind, 'google'), lt(challenges.expiresAt, Date.now()))).run();
    db.insert(challenges).values({ id: sha256(state), kind: 'google', userId: p.link ?? null, challenge: JSON.stringify(p), expiresAt: Date.now() + 10 * 60_000 }).run();
    // Binds the round trip to this browser (Lax, so it comes back from google.com), so nobody can sign you in as them.
    reply.setCookie(STATE_COOKIE, state, { path: '/api/auth/google', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 600 });
    return reply.redirect(googleAuthUrl(hive, state, verifier, { hd: team?.googleDomain }), 302);
  });

  app.get('/api/auth/google/callback', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = z.object({ state: z.string().max(100).default(''), code: z.string().max(2000).optional(), error: z.string().max(100).optional() }).parse(req.query);
    const cookieState = req.cookies[STATE_COOKIE];
    reply.clearCookie(STATE_COOKIE, { path: '/api/auth/google' });
    const row = q.state ? db.select().from(challenges).where(and(eq(challenges.id, sha256(q.state)), eq(challenges.kind, 'google'))).get() : undefined;
    if (row) db.delete(challenges).where(eq(challenges.id, row.id)).run(); // one use
    if (!row || row.expiresAt < Date.now() || cookieState !== q.state) return fail(reply, null, 'google_expired');
    const p = JSON.parse(row.challenge) as Pending;
    if (q.error || !q.code) return fail(reply, p, q.error === 'access_denied' ? 'google_cancelled' : 'google_failed');

    let g: GoogleUser;
    try { g = await googleUser(hive, q.code, p.verifier); } catch (e) { req.log.warn({ err: (e as Error).message }, 'google sign-in failed'); return fail(reply, p, 'google_failed'); }
    const linked = db.select().from(userIdentities).where(and(eq(userIdentities.provider, 'google'), eq(userIdentities.subject, g.sub))).get();
    const team = p.team ? teamBySlug(hive, p.team) : undefined;
    const byCode = p.join ? teamByCode(hive, p.join) : undefined;

    // 1. Link from Settings.
    if (p.link) {
      // The session cookie (SameSite=Strict) doesn't come back from google.com; the state row, made by that signed-in
      // session and bound to this browser by the Lax cookie, says whose account this is.
      const owner = db.select({ id: users.id, off: users.disabledAt }).from(users).where(eq(users.id, p.link)).get();
      if (!owner || owner.off) return fail(reply, p, 'sign_in_first');
      if (linked && linked.userId !== p.link) return fail(reply, p, 'google_taken');
      if (!linked) db.insert(userIdentities).values({ id: newId('id_'), userId: p.link, provider: 'google', subject: g.sub, email: g.email }).run();
      audit(req, 'signin.google_linked', p.link, { email: g.email }, p.link);
      return moveOn(reply, '/settings?google=linked');
    }

    // 2. A Google account already linked to someone here.
    if (linked) {
      const u = db.select().from(users).where(eq(users.id, linked.userId)).get();
      if (!u || u.disabledAt) return fail(reply, p, 'account_off');
      db.update(userIdentities).set({ lastUsedAt: Date.now(), email: g.email }).where(eq(userIdentities.id, linked.id)).run();
      let to = p.next;
      if (byCode && addMember(hive, byCode.id, u.id, 'member', 'code')) { audit(req, 'team.joined', byCode.id, { via: 'code' }, u.id); to = `/teams/${byCode.slug}`; }
      else if (team && domainMatches(team.googleDomain, g) && addMember(hive, team.id, u.id, 'member', 'google')) { audit(req, 'team.joined', team.id, { via: 'google' }, u.id); to = `/teams/${team.slug}`; }
      else if (team) to = `/teams/${team.slug}`;
      startSession(req, reply, u.id, 'google');
      audit(req, 'auth.login', u.id, { method: 'google' }, u.id);
      return moveOn(reply, to);
    }

    // 3. New here: only with a team that lets this account in, or open sign-up.
    const joinTeam = byCode ?? (team && domainMatches(team.googleDomain, g) ? team : undefined);
    if (p.join && !byCode) return fail(reply, p, 'code_invalid');
    if (!joinTeam && !signupOpen()) return fail(reply, p, team?.googleDomain ? 'wrong_domain' : 'no_account');
    if (!g.email || !g.emailVerified) return fail(reply, p, 'email_unverified');
    const taken = (n: string) => !!db.select({ id: users.id }).from(users).where(eq(users.username, n)).get();
    const id = await createUser(hive, { username: freeUsername(taken, g.email), displayName: g.name, email: g.email, role: 'member' });
    db.insert(userIdentities).values({ id: newId('id_'), userId: id, provider: 'google', subject: g.sub, email: g.email, lastUsedAt: Date.now() }).run();
    if (joinTeam) { addMember(hive, joinTeam.id, id, 'member', byCode ? 'code' : 'google'); audit(req, 'team.joined', joinTeam.id, { via: byCode ? 'code' : 'google' }, id); }
    startSession(req, reply, id, 'google');
    audit(req, 'signup.joined', id, { role: 'member', method: 'google', team: joinTeam?.slug ?? null }, id);
    hive.bus.publish('member.joined', { id, displayName: g.name, role: 'member' }, 'admins');
    return moveOn(reply, joinTeam ? `/teams/${joinTeam.slug}?welcome=1` : '/?welcome=1');
  });

  // ---- Your linked accounts (Settings) ----
  app.get('/api/auth/identities', async (req) => {
    const u = requireUser(req);
    return { google: !!googleClient(hive), identities: db.select({ id: userIdentities.id, provider: userIdentities.provider, email: userIdentities.email, createdAt: userIdentities.createdAt, lastUsedAt: userIdentities.lastUsedAt }).from(userIdentities).where(eq(userIdentities.userId, u.id)).all() };
  });
  app.delete('/api/auth/identities/:id', async (req) => {
    const u = requireUser(req); requireStepUp(req);
    const { id } = z.object({ id: z.string().max(60) }).parse(req.params);
    const row = db.select().from(userIdentities).where(and(eq(userIdentities.id, id), eq(userIdentities.userId, u.id))).get();
    if (!row) throw notFound();
    // Keep at least one way in.
    const others = db.select({ id: userIdentities.id }).from(userIdentities).where(eq(userIdentities.userId, u.id)).all().length - 1;
    const pk = db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, u.id)).all().length;
    const pw = !!db.select({ p: users.passwordHash }).from(users).where(eq(users.id, u.id)).get()?.p;
    if (!others && !pk && !pw) throw badRequest('last_way_in', 'Add a passkey or a password first, so you can still sign in.');
    db.delete(userIdentities).where(eq(userIdentities.id, id)).run();
    audit(req, 'signin.google_unlinked', u.id);
    return { ok: true };
  });
}
