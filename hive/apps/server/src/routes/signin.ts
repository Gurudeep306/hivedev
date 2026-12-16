import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { challenges, passkeys, userIdentities, users } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser, startSession } from '../auth/session.js';
import { createUser } from '../auth/users.js';
import { forgetGoogleClient, freeUsername, googleAuthUrl, googleClient, googleRedirect, googleUser, saveGoogleClient, type GoogleUser } from '../auth/google.js';
import { addMember, domainMatches, teamByCode, teamBySlug } from '../auth/teams.js';
import { forgetGithubClient, githubAuthUrl, githubClient, githubRedirect, githubUser, saveGithubClient, type GitHubUser } from '../auth/github-signin.js';
import { checkHuman, cleanDomain, emailProblem, forgetTurnstile, MODES, safety, saveSafety, saveTurnstile, setSignupMode, signupMode, THROWAWAY, turnstile } from '../auth/safety.js';
import { markPending } from '../auth/pending.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { newId, sha256, token } from '../lib/ids.js';

type Provider = 'google' | 'github';
type Pending = { prov?: Provider; verifier: string; next: string; team?: string; join?: string; link?: string; human?: boolean; hd?: string | null };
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
const fail = (reply: FastifyReply, p: Pick<Pending, 'team' | 'link' | 'prov'> | null, code: string) =>
  moveOn(reply, p?.link ? `/settings?${p.prov ?? 'google'}=${code}` : `/sign-in?${p?.team ? `team=${encodeURIComponent(p.team)}&` : ''}error=${code}`);

export async function signinRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;

  /** What the sign-in page offers. */
  app.get('/api/auth/options', async () => {
    const mode = signupMode(hive);
    return { google: !!googleClient(hive), github: !!githubClient(hive), signupOpen: mode !== 'invite', mode, turnstile: turnstile(hive)?.siteKey ?? null };
  });

  // ---- Settings → Sign-in (owner) ----
  app.get('/api/admin/signin', async (req) => {
    requireRole(req, 'admin');
    const c = googleClient(hive);
    const gh = githubClient(hive), ts = turnstile(hive);
    return {
      google: { configured: !!c, clientId: c?.clientId ?? null, updatedAt: c?.updatedAt ?? null, redirectUri: googleRedirect(hive), origin: config.origin },
      github: { configured: !!gh, clientId: gh?.clientId ?? null, updatedAt: gh?.updatedAt ?? null, redirectUri: githubRedirect(hive), origin: config.origin },
      turnstile: { configured: !!ts, siteKey: ts?.siteKey ?? null, updatedAt: ts?.updatedAt ?? null },
      mode: signupMode(hive), safety: safety(hive), throwawayCount: THROWAWAY.length,
    };
  });
  app.put('/api/admin/signin/github', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    const b = z.object({
      clientId: z.string().trim().regex(/^(Ov23|Iv1\.|Iv23)[\w.]{6,40}$/, 'Paste the Client ID from your GitHub OAuth app (it starts with Ov23).'),
      clientSecret: z.string().trim().regex(/^[0-9a-f]{40}$/i, 'Paste the client secret: 40 letters and numbers.'),
    }).parse(req.body);
    saveGithubClient(hive, b.clientId, b.clientSecret);
    audit(req, 'signin.github_set', me.id);
    return { ok: true };
  });
  app.delete('/api/admin/signin/github', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    forgetGithubClient(hive);
    audit(req, 'signin.github_removed', me.id);
    return { ok: true };
  });
  app.put('/api/admin/signin/turnstile', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    const b = z.object({
      siteKey: z.string().trim().regex(/^0x[\w-]{10,60}$/, 'Paste the site key (it starts with 0x).'),
      secret: z.string().trim().regex(/^0x[\w-]{10,80}$/, 'Paste the secret key (it starts with 0x).'),
    }).parse(req.body);
    saveTurnstile(hive, b.siteKey, b.secret);
    audit(req, 'signin.turnstile_set', me.id);
    return { ok: true };
  });
  app.delete('/api/admin/signin/turnstile', async (req) => {
    const me = requireRole(req, 'owner'); requireStepUp(req);
    forgetTurnstile(hive);
    audit(req, 'signin.turnstile_removed', me.id);
    return { ok: true };
  });
  app.put('/api/admin/signin/safety', async (req) => {
    const me = requireRole(req, 'owner');
    const b = z.object({
      mode: z.enum(MODES).optional(),
      blockThrowaway: z.boolean(), extraDomains: z.array(z.string().max(100)).max(500),
      newDays: z.number().int().min(0).max(90), newDailyFree: z.number().int().min(0).max(1000),
    }).parse(req.body);
    if (b.mode && b.mode !== signupMode(hive)) { if (b.mode !== 'invite') requireStepUp(req); setSignupMode(hive, b.mode); audit(req, b.mode === 'invite' ? 'signup.closed' : 'signup.opened', me.id, { mode: b.mode }); }
    const extraDomains = [...new Set(b.extraDomains.map(cleanDomain).filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))];
    saveSafety(hive, { blockThrowaway: b.blockThrowaway, extraDomains, newDays: b.newDays, newDailyFree: b.newDailyFree });
    audit(req, 'signin.safety_set', me.id, { blockThrowaway: b.blockThrowaway, extra: extraDomains.length, newDays: b.newDays, newDailyFree: b.newDailyFree });
    return { ok: true, mode: signupMode(hive), safety: safety(hive) };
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

  // ---- Round trips ----
  const Start = z.object({ next: z.string().max(300).optional(), team: z.string().max(40).optional(), join: z.string().max(20).optional(), link: z.enum(['1']).optional(), human: z.string().max(4000).optional() });
  /** Saves the round trip (one use, 10 minutes) and binds it to this browser with a Lax cookie. */
  async function begin(req: FastifyRequest, reply: FastifyReply, prov: Provider, q: z.infer<typeof Start>): Promise<(Pending & { state: string }) | string> {
    const team = q.team ? teamBySlug(hive, q.team) : undefined;
    if (q.team && !team) return 'team_unknown';
    if (q.link && !req.user) return 'sign_in_first';
    // The bot check runs here, before leaving for the provider; only new accounts need it to have passed.
    let human = false;
    if (q.human && turnstile(hive)) { try { await checkHuman(hive, q.human, req.ip); human = true; } catch { human = false; } }
    const state = token(24), verifier = token(48);
    const p: Pending = { prov, verifier, next: safeNext(q.next), team: team?.slug, join: q.join, link: q.link ? req.user!.id : undefined, human };
    db.delete(challenges).where(and(eq(challenges.kind, prov), lt(challenges.expiresAt, Date.now()))).run();
    db.insert(challenges).values({ id: sha256(state), kind: prov, userId: p.link ?? null, challenge: JSON.stringify(p), expiresAt: Date.now() + 10 * 60_000 }).run();
    // Binds the round trip to this browser (Lax, so it comes back from the provider), so nobody can sign you in as them.
    reply.setCookie(STATE_COOKIE, state, { path: `/api/auth/${prov}`, httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 600 });
    return { ...p, state, team: team?.slug, hd: team?.googleDomain ?? null } as Pending & { state: string };
  }
  function takeState(req: FastifyRequest, reply: FastifyReply, prov: Provider, state: string): Pending | null {
    const cookieState = req.cookies[STATE_COOKIE];
    reply.clearCookie(STATE_COOKIE, { path: `/api/auth/${prov}` });
    const row = state ? db.select().from(challenges).where(and(eq(challenges.id, sha256(state)), eq(challenges.kind, prov))).get() : undefined;
    if (row) db.delete(challenges).where(eq(challenges.id, row.id)).run(); // one use
    if (!row || row.expiresAt < Date.now() || cookieState !== state) return null;
    return JSON.parse(row.challenge) as Pending;
  }

  app.get('/api/auth/google/start', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = Start.parse(req.query);
    if (!googleClient(hive)) return fail(reply, { team: q.team }, 'google_off');
    const p = await begin(req, reply, 'google', q);
    if (typeof p === 'string') return fail(reply, { team: q.team }, p);
    return reply.redirect(googleAuthUrl(hive, p.state, p.verifier, { hd: p.hd }), 302);
  });

  app.get('/api/auth/google/callback', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = z.object({ state: z.string().max(100).default(''), code: z.string().max(2000).optional(), error: z.string().max(100).optional() }).parse(req.query);
    const p = takeState(req, reply, 'google', q.state);
    if (!p) return fail(reply, null, 'google_expired');
    if (q.error || !q.code) return fail(reply, p, q.error === 'access_denied' ? 'google_cancelled' : 'google_failed');
    let g: GoogleUser;
    try { g = await googleUser(hive, q.code, p.verifier); } catch (e) { req.log.warn({ err: (e as Error).message }, 'google sign-in failed'); return fail(reply, p, 'google_failed'); }
    return finish(req, reply, p, 'google', g);
  });

  // ---- GitHub round trip (same rules as Google) ----
  app.get('/api/auth/github/start', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = Start.parse(req.query);
    if (!githubClient(hive)) return fail(reply, { team: q.team }, 'github_off');
    const p = await begin(req, reply, 'github', q);
    if (typeof p === 'string') return fail(reply, { team: q.team }, p);
    return reply.redirect(githubAuthUrl(hive, p.state), 302);
  });
  app.get('/api/auth/github/callback', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = z.object({ state: z.string().max(100).default(''), code: z.string().max(2000).optional(), error: z.string().max(100).optional() }).parse(req.query);
    const p = takeState(req, reply, 'github', q.state);
    if (!p) return fail(reply, null, 'github_expired');
    if (q.error || !q.code) return fail(reply, p, q.error === 'access_denied' ? 'github_cancelled' : 'github_failed');
    let g: GitHubUser;
    try { g = await githubUser(hive, q.code); } catch (e) { req.log.warn({ err: (e as Error).message }, 'github sign-in failed'); return fail(reply, p, 'github_failed'); }
    return finish(req, reply, p, 'github', g);
  });

  /** Both round trips end here: link, sign in, join a team, or make a new account under this Hive's sign-up rules. */
  async function finish(req: FastifyRequest, reply: FastifyReply, p: Pending, prov: Provider, g: { sub: string; email: string | null; emailVerified: boolean; name: string; hd: string | null }) {
    const linked = db.select().from(userIdentities).where(and(eq(userIdentities.provider, prov), eq(userIdentities.subject, g.sub))).get();
    const team = p.team ? teamBySlug(hive, p.team) : undefined;
    const byCode = p.join ? teamByCode(hive, p.join) : undefined;

    // 1. Link from Settings.
    if (p.link) {
      // The session cookie (SameSite=Strict) doesn't come back from the provider; the state row, made by that signed-in
      // session and bound to this browser by the Lax cookie, says whose account this is.
      const owner = db.select({ id: users.id, off: users.disabledAt }).from(users).where(eq(users.id, p.link)).get();
      if (!owner || owner.off) return fail(reply, p, 'sign_in_first');
      if (linked && linked.userId !== p.link) return fail(reply, p, `${prov}_taken`);
      if (!linked) db.insert(userIdentities).values({ id: newId('id_'), userId: p.link, provider: prov, subject: g.sub, email: g.email }).run();
      audit(req, `signin.${prov}_linked`, p.link, { email: g.email }, p.link);
      return moveOn(reply, `/settings?${prov}=linked`);
    }

    // 2. An account already linked to someone here.
    if (linked) {
      const u = db.select().from(users).where(eq(users.id, linked.userId)).get();
      if (!u || u.disabledAt) return fail(reply, p, u?.pendingAt ? 'waiting' : u?.bannedAt ? 'banned' : 'account_off');
      db.update(userIdentities).set({ lastUsedAt: Date.now(), email: g.email }).where(eq(userIdentities.id, linked.id)).run();
      let to = p.next;
      if (byCode && addMember(hive, byCode.id, u.id, 'member', 'code')) { audit(req, 'team.joined', byCode.id, { via: 'code' }, u.id); to = `/teams/${byCode.slug}`; }
      else if (team && domainMatches(team.googleDomain, g) && addMember(hive, team.id, u.id, 'member', prov)) { audit(req, 'team.joined', team.id, { via: prov }, u.id); to = `/teams/${team.slug}`; }
      else if (team) to = `/teams/${team.slug}`;
      startSession(req, reply, u.id, prov);
      audit(req, 'auth.login', u.id, { method: prov }, u.id);
      return moveOn(reply, to);
    }

    // 3. New here: only with a team that lets this account in, or when sign-up is open (or open with approval).
    const joinTeam = byCode ?? (team && domainMatches(team.googleDomain, g) ? team : undefined);
    if (p.join && !byCode) return fail(reply, p, 'code_invalid');
    const mode = signupMode(hive);
    if (!joinTeam && mode === 'invite') return fail(reply, p, team?.googleDomain ? 'wrong_domain' : 'no_account');
    if (!g.email || !g.emailVerified) return fail(reply, p, 'email_unverified');
    const problem = emailProblem(hive, g.email);
    if (problem) { audit(req, 'signup.refused', null, { method: prov, why: problem }, null); return fail(reply, p, problem); }
    if (turnstile(hive) && !p.human) return fail(reply, p, 'bot_check');
    const taken = (n: string) => !!db.select({ id: users.id }).from(users).where(eq(users.username, n)).get();
    const id = await createUser(hive, { username: freeUsername(taken, g.email), displayName: g.name, email: g.email, role: 'member' });
    db.insert(userIdentities).values({ id: newId('id_'), userId: id, provider: prov, subject: g.sub, email: g.email, lastUsedAt: Date.now() }).run();
    if (joinTeam) { addMember(hive, joinTeam.id, id, 'member', byCode ? 'code' : prov); audit(req, 'team.joined', joinTeam.id, { via: byCode ? 'code' : prov }, id); }
    else if (mode === 'approval') {
      markPending(hive, id, g.name);
      audit(req, 'signup.requested', id, { role: 'member', method: prov }, id);
      return moveOn(reply, '/sign-in?waiting=1');
    }
    startSession(req, reply, id, prov);
    audit(req, 'signup.joined', id, { role: 'member', method: prov, team: joinTeam?.slug ?? null }, id);
    hive.bus.publish('member.joined', { id, displayName: g.name, role: 'member' }, 'admins');
    return moveOn(reply, joinTeam ? `/teams/${joinTeam.slug}?welcome=1` : '/?welcome=1');
  }

  // ---- Your linked accounts (Settings) ----
  app.get('/api/auth/identities', async (req) => {
    const u = requireUser(req);
    return { google: !!googleClient(hive), github: !!githubClient(hive), identities: db.select({ id: userIdentities.id, provider: userIdentities.provider, email: userIdentities.email, createdAt: userIdentities.createdAt, lastUsedAt: userIdentities.lastUsedAt }).from(userIdentities).where(eq(userIdentities.userId, u.id)).all() };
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
    audit(req, `signin.${row.provider}_unlinked`, u.id);
    return { ok: true };
  });
}
