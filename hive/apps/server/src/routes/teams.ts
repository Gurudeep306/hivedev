import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { keyShares, teamMembers, teams, users, TEAM_ROLES } from '../db/schema.js';
import { poolOf } from '../providers/pool.js';
import { atLeast, requireStepUp, requireUser, startSession } from '../auth/session.js';
import { createUser, DisplayName, Password, Username } from '../auth/users.js';
import { googleClient } from '../auth/google.js';
import { addMember, checkSlug, Domain, membership, newJoinCode, openCode, sealCode, Slug, TEAM_RANK, teamByCode, teamBySlug, TeamName } from '../auth/teams.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';

const lookupLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
const joinLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

export async function teamRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db } = hive;

  /** The team, and what the signed-in person may do in it. Hive admins can see every team. */
  const load = (req: FastifyRequest, slug: string) => {
    const me = requireUser(req);
    const t = teamBySlug(hive, Slug.parse(slug));
    const m = t && membership(hive, t.id, me.id);
    if (!t || (!m && !atLeast(me.role, 'admin'))) throw notFound('No team at that address, or you’re not in it.');
    return { me, t, role: m?.role ?? null, manage: !!m && TEAM_RANK[m.role] >= TEAM_RANK.admin };
  };
  const count = (teamId: string) => db.select({ n: sql<number>`count(*)` }).from(teamMembers).where(eq(teamMembers.teamId, teamId)).get()!.n;
  const owners = (teamId: string) => db.select({ n: sql<number>`count(*)` }).from(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.role, 'owner'))).get()!.n;

  // ---- Public: the Team side of the sign-in page ----
  app.get('/api/teams/lookup/:slug', lookupLimit, async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const t = Slug.safeParse(slug).success ? teamBySlug(hive, slug) : undefined;
    // An unknown address is a normal answer while someone types, so it is not a 404.
    if (!t) return { found: false as const, slug };
    return { found: true as const, slug: t.slug, name: t.name, google: googleClient(hive) ? { domain: t.googleDomain } : null, joinByCode: !!t.joinCodeHash };
  });

  /** Checks a join code before you pick how to sign in. */
  app.post('/api/teams/code', joinLimit, async (req) => {
    const { code } = z.object({ code: z.string().max(20) }).parse(req.body);
    const t = teamByCode(hive, code);
    if (!t) throw badRequest('code_invalid', 'That join code didn’t work. Ask your team for a new one.');
    return { slug: t.slug, name: t.name, signedIn: !!req.user, member: !!(req.user && membership(hive, t.id, req.user.id)) };
  });

  /** A new account straight into a team, with its join code. */
  app.post('/api/teams/join/new', joinLimit, async (req, reply) => {
    const b = z.object({ code: z.string().max(20), username: Username, displayName: DisplayName, password: Password }).parse(req.body);
    const t = teamByCode(hive, b.code);
    if (!t) throw badRequest('code_invalid', 'That join code didn’t work. Ask your team for a new one.');
    const id = await createUser(hive, { username: b.username, displayName: b.displayName, password: b.password, role: 'member' });
    addMember(hive, t.id, id, 'member', 'code');
    startSession(req, reply, id, 'team', { stepUp: true });
    audit(req, 'signup.joined', id, { role: 'member', team: t.slug }, id);
    audit(req, 'team.joined', t.id, { via: 'code' }, id);
    hive.bus.publish('member.joined', { id, displayName: b.displayName, role: 'member' }, 'admins');
    return { ok: true, slug: t.slug, needsPasskey: true };
  });

  // ---- Signed in ----
  app.post('/api/teams/join', joinLimit, async (req) => {
    const me = requireUser(req);
    const { code } = z.object({ code: z.string().max(20) }).parse(req.body);
    const t = teamByCode(hive, code);
    if (!t) throw badRequest('code_invalid', 'That join code didn’t work. Ask your team for a new one.');
    if (addMember(hive, t.id, me.id, 'member', 'code')) audit(req, 'team.joined', t.id, { via: 'code' });
    return { slug: t.slug, name: t.name };
  });

  app.get('/api/teams', async (req) => {
    const me = requireUser(req);
    const rows = db.select({ t: teams, role: teamMembers.role }).from(teamMembers).innerJoin(teams, eq(teams.id, teamMembers.teamId)).where(eq(teamMembers.userId, me.id)).orderBy(asc(teams.name)).all();
    return { teams: rows.map(({ t, role }) => ({ id: t.id, slug: t.slug, name: t.name, role, members: count(t.id), googleDomain: t.googleDomain, createdAt: t.createdAt })), canSetDomain: atLeast(me.role, 'admin') };
  });

  app.post('/api/teams', async (req) => {
    const me = requireUser(req);
    if (me.role === 'viewer') throw forbidden('Viewers can’t make teams.');
    const b = z.object({ name: TeamName, slug: Slug }).parse(req.body);
    checkSlug(hive, b.slug);
    const id = newId('tm_'), code = newJoinCode();
    db.insert(teams).values({ id, slug: b.slug, name: b.name, createdBy: me.id, ...sealCode(hive, code) }).run();
    addMember(hive, id, me.id, 'owner', 'created');
    audit(req, 'team.created', id, { slug: b.slug });
    return { slug: b.slug, joinCode: code };
  });

  app.get('/api/teams/:slug', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { me, t, role, manage } = load(req, slug);
    const members = db.select({ id: users.id, username: users.username, displayName: users.displayName, email: users.email, role: teamMembers.role, joinedVia: teamMembers.joinedVia, joinedAt: teamMembers.joinedAt })
      .from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId)).where(eq(teamMembers.teamId, t.id)).orderBy(asc(users.displayName)).all();
    const order = (r: string) => -TEAM_RANK[r as keyof typeof TEAM_RANK];
    members.sort((a, b) => order(a.role) - order(b.role));
    return {
      slug: t.slug, name: t.name, googleDomain: t.googleDomain, createdAt: t.createdAt, role, manage, me: me.id,
      canSetDomain: manage && atLeast(me.role, 'admin'), google: !!googleClient(hive),
      joinCode: manage ? openCode(hive, t.joinCodeSealed) : null, joinByCode: !!t.joinCodeHash,
      signInUrl: `${hive.config.origin}/sign-in?team=${t.slug}`,
      members: members.map((m) => ({ ...m, email: manage ? m.email : null })),
      pool: poolOf(hive, t.id),
    };
  });

  app.patch('/api/teams/:slug', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { me, t, manage } = load(req, slug);
    if (!manage) throw forbidden('Only team admins can change the team.');
    const b = z.object({ name: TeamName.optional(), googleDomain: z.union([Domain, z.literal(''), z.null()]).optional() }).parse(req.body);
    const set: Partial<typeof teams.$inferInsert> = {};
    if (b.name) set.name = b.name;
    if (b.googleDomain !== undefined) {
      // A domain lets new people into the Hive, so it takes a Hive admin.
      if (!atLeast(me.role, 'admin')) throw forbidden('Ask a Hive admin to set the Google domain.');
      set.googleDomain = b.googleDomain || null;
    }
    if (Object.keys(set).length) db.update(teams).set(set).where(eq(teams.id, t.id)).run();
    audit(req, 'team.updated', t.id, { name: b.name, googleDomain: b.googleDomain });
    return { ok: true };
  });

  app.post('/api/teams/:slug/code', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { t, manage } = load(req, slug);
    if (!manage) throw forbidden('Only team admins can change the join code.');
    const code = newJoinCode();
    db.update(teams).set(sealCode(hive, code)).where(eq(teams.id, t.id)).run();
    audit(req, 'team.code_new', t.id);
    return { joinCode: code };
  });
  app.delete('/api/teams/:slug/code', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { t, manage } = load(req, slug);
    if (!manage) throw forbidden('Only team admins can change the join code.');
    db.update(teams).set({ joinCodeHash: null, joinCodeSealed: null }).where(eq(teams.id, t.id)).run();
    audit(req, 'team.code_off', t.id);
    return { ok: true };
  });

  /** Adds someone who already has an account on this Hive. */
  app.post('/api/teams/:slug/members', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { t, manage } = load(req, slug);
    if (!manage) throw forbidden('Only team admins can add people.');
    const { username } = z.object({ username: z.string().trim().toLowerCase().max(64) }).parse(req.body);
    const u = db.select().from(users).where(eq(users.username, username)).get();
    if (!u || u.disabledAt) throw badRequest('no_user', 'No one here has that username. Share the join code instead.');
    if (!addMember(hive, t.id, u.id, 'member', 'added')) throw badRequest('already', `${u.displayName} is already in this team.`);
    audit(req, 'team.member_added', t.id, { user: u.id });
    return { ok: true };
  });

  app.patch('/api/teams/:slug/members/:userId', async (req) => {
    const p = z.object({ slug: z.string().max(40), userId: z.string().max(60) }).parse(req.params);
    const { t, role } = load(req, p.slug);
    const { role: next } = z.object({ role: z.enum(TEAM_ROLES) }).parse(req.body);
    const them = membership(hive, t.id, p.userId);
    if (!them) throw notFound();
    // Admins manage members; only owners make or unmake admins and owners.
    const mine = role ? TEAM_RANK[role] : -1;
    if (mine < TEAM_RANK.admin || (Math.max(TEAM_RANK[next], TEAM_RANK[them.role]) >= TEAM_RANK.admin && mine < TEAM_RANK.owner)) throw forbidden('Only a team owner can change admins and owners.');
    if (them.role === 'owner' && next !== 'owner' && owners(t.id) <= 1) throw badRequest('last_owner', 'A team needs an owner. Make someone else owner first.');
    db.update(teamMembers).set({ role: next }).where(and(eq(teamMembers.teamId, t.id), eq(teamMembers.userId, p.userId))).run();
    audit(req, 'team.member_role', t.id, { user: p.userId, role: next });
    return { ok: true };
  });

  app.delete('/api/teams/:slug/members/:userId', async (req) => {
    const p = z.object({ slug: z.string().max(40), userId: z.string().max(60) }).parse(req.params);
    const { me, t, role } = load(req, p.slug);
    const them = membership(hive, t.id, p.userId);
    if (!them) throw notFound();
    const self = p.userId === me.id;
    const mine = role ? TEAM_RANK[role] : -1;
    if (!self && (mine < TEAM_RANK.admin || TEAM_RANK[them.role] >= mine)) throw forbidden('You can’t remove this person.');
    if (them.role === 'owner' && owners(t.id) <= 1) throw badRequest('last_owner', 'A team needs an owner. Make someone else owner first, or delete the team.');
    db.delete(teamMembers).where(and(eq(teamMembers.teamId, t.id), eq(teamMembers.userId, p.userId))).run();
    // Their keys leave the team's pool with them.
    db.delete(keyShares).where(and(eq(keyShares.teamId, t.id), eq(keyShares.sharedBy, p.userId))).run();
    audit(req, self ? 'team.left' : 'team.member_removed', t.id, { user: p.userId });
    return { ok: true };
  });

  app.delete('/api/teams/:slug', async (req) => {
    const { slug } = z.object({ slug: z.string().max(40) }).parse(req.params);
    const { t, role } = load(req, slug);
    if (role !== 'owner') throw forbidden('Only a team owner can delete the team.');
    requireStepUp(req);
    db.delete(teams).where(eq(teams.id, t.id)).run();
    audit(req, 'team.deleted', t.id, { slug: t.slug });
    return { ok: true };
  });
}
