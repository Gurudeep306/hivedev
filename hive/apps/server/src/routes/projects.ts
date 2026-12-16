import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, like } from 'drizzle-orm';
import { z } from 'zod';
import { bridgeFolders, bridges, decisions, dossierEntries, keyringEntries, projectMembers, projects, users, type ProjectRules } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { GitHub } from '../github/client.js';
import { provider } from '../providers/catalog.js';
import type { Hive } from '../app.js';

type PRole = 'owner' | 'member' | 'viewer';
const PRANK: Record<PRole, number> = { viewer: 0, member: 1, owner: 2 };

/** A project the user belongs to, at least at `need`. Anyone else gets 404: projects are private by default. */
export function projectFor(hive: Hive, userId: string, projectId: string, need: PRole = 'viewer') {
  const row = hive.db.select({ p: projects, m: projectMembers }).from(projects)
    .innerJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)))
    .where(eq(projects.id, projectId)).get();
  if (!row) throw notFound('No such project.');
  if (PRANK[row.m.role] < PRANK[need]) throw forbidden(need === 'owner' ? 'Only the project’s owner can change this.' : 'Viewers can’t do this.');
  return row;
}

export function addDossier(hive: Hive, projectId: string, kind: string, text: string, extra: { runId?: string; userId?: string } = {}) {
  hive.db.insert(dossierEntries).values({ projectId, kind, text: text.slice(0, 4000), runId: extra.runId ?? null, userId: extra.userId ?? null, at: Date.now() }).run();
}

export function defaultRules(hive: Hive, userId: string): ProjectRules {
  // Default: the memberships you already have, through your Bridge. No paid API source until you add one.
  const mine = hive.db.select().from(keyringEntries).where(eq(keyringEntries.userId, userId)).all();
  const allowed = [...new Set(mine.filter((e) => provider(e.provider)?.auth === 'bridge').map((e) => e.provider))];
  return { allowedProviders: allowed, ciRequired: true, coverageFloor: null, merge: { mode: 'hold' }, healthUrl: null, maxWorkers: 2, mergeMethod: 'squash' };
}

const Rules = z.object({
  allowedProviders: z.array(z.string().max(60)).max(60),
  ciRequired: z.boolean(),
  coverageFloor: z.number().min(0).max(100).nullable(),
  merge: z.union([z.object({ mode: z.literal('hold') }), z.object({ mode: z.literal('auto'), maxLines: z.number().int().min(1).max(5000) })]),
  healthUrl: z.string().url().max(300).refine((u) => u.startsWith('https://'), 'Use an https address.').nullable(),
  maxWorkers: z.number().int().min(0).max(3),
  mergeMethod: z.enum(['squash', 'merge', 'rebase']),
});
const Repo = z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/, 'Use owner/name.');

function checkFolder(hive: Hive, userId: string, bridgeId: string, folderId: string) {
  const b = hive.db.select().from(bridges).where(and(eq(bridges.id, bridgeId), eq(bridges.userId, userId))).get();
  if (!b || b.revokedAt) throw badRequest('bridge', 'Pick one of your own Bridges.');
  const f = hive.db.select().from(bridgeFolders).where(and(eq(bridgeFolders.bridgeId, bridgeId), eq(bridgeFolders.folderId, folderId))).get();
  if (!f) throw badRequest('folder', 'That folder isn’t shared on this Bridge. Run: hive-bridge folders add <path>');
}

export function projectView(hive: Hive, p: typeof projects.$inferSelect, me: typeof projectMembers.$inferSelect) {
  const folder = me.bridgeId && me.folderId ? hive.db.select({ label: bridgeFolders.label, bridge: bridges.name }).from(bridgeFolders).innerJoin(bridges, eq(bridges.id, bridgeFolders.bridgeId)).where(and(eq(bridgeFolders.bridgeId, me.bridgeId), eq(bridgeFolders.folderId, me.folderId))).get() : undefined;
  return {
    id: p.id, name: p.name, repo: p.repo, defaultBranch: p.defaultBranch, rules: p.rules, sealedAt: p.sealedAt, createdAt: p.createdAt,
    role: me.role, myFolder: folder ? { bridgeId: me.bridgeId, folderId: me.folderId, label: folder.label, bridge: folder.bridge, online: hive.bridges.isOnline(me.bridgeId!) } : null,
  };
}

export async function projectRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db;
  const me = (req: FastifyRequest) => requireUser(req);

  /** Repositories the Hive GitHub App can reach, from every installation. */
  app.get('/api/github/repos', async (req) => {
    requireRole(req, 'member');
    if (!GitHub.connected(hive)) return { connected: false, repos: [] };
    const out: { installationId: number; account: string; fullName: string; defaultBranch: string; private: boolean }[] = [];
    for (const inst of await new GitHub(hive, 0).listInstallations()) {
      for (const r of await new GitHub(hive, inst.id).listRepos()) out.push({ installationId: inst.id, account: inst.account.login, ...r });
    }
    return { connected: true, repos: out };
  });

  app.get('/api/projects', async (req) => {
    const u = me(req);
    const rows = db.select({ p: projects, m: projectMembers }).from(projects).innerJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, u.id))).orderBy(desc(projects.createdAt)).all();
    return { projects: rows.map((r) => projectView(hive, r.p, r.m)) };
  });

  app.post('/api/projects', async (req) => {
    const u = requireRole(req, 'member');
    const b = z.object({ name: z.string().trim().min(1).max(80), repo: Repo, installationId: z.number().int().positive(), bridgeId: z.string().max(80).optional(), folderId: z.string().max(80).optional() }).parse(req.body);
    // The app must really reach this repository through that installation.
    const repo = (await new GitHub(hive, b.installationId).listRepos()).find((r) => r.fullName.toLowerCase() === b.repo.toLowerCase());
    if (!repo) throw badRequest('repo', 'The Hive GitHub App isn’t installed on that repository. Install it on GitHub, then try again.');
    if (b.bridgeId && b.folderId) checkFolder(hive, u.id, b.bridgeId, b.folderId);
    const id = newId('p_');
    db.transaction((tx) => {
      tx.insert(projects).values({ id, ownerId: u.id, name: b.name, repo: repo.fullName, installationId: b.installationId, defaultBranch: repo.defaultBranch, rules: defaultRules(hive, u.id) }).run();
      tx.insert(projectMembers).values({ projectId: id, userId: u.id, role: 'owner', bridgeId: b.bridgeId ?? null, folderId: b.folderId ?? null, addedAt: Date.now() }).run();
    });
    addDossier(hive, id, 'created', `Project created for ${repo.fullName}.`, { userId: u.id });
    audit(req, 'project.created', id, { repo: repo.fullName });
    return { id };
  });

  app.get('/api/projects/:id', async (req) => {
    const u = me(req);
    const { p, m } = projectFor(hive, u.id, (req.params as { id: string }).id);
    const members = db.select({ userId: projectMembers.userId, role: projectMembers.role, username: users.username, displayName: users.displayName, hasFolder: projectMembers.folderId })
      .from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId)).where(eq(projectMembers.projectId, p.id)).all()
      .map((x) => ({ ...x, hasFolder: !!x.hasFolder }));
    return { project: projectView(hive, p, m), members };
  });

  app.patch('/api/projects/:id', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'owner');
    const b = z.object({ name: z.string().trim().min(1).max(80).optional(), rules: Rules.optional() }).parse(req.body);
    if (b.rules && p.sealedAt) requireStepUp(req); // sealed rules change only after a fresh check
    if (b.rules) {
      const unknown = b.rules.allowedProviders.filter((x) => !provider(x));
      if (unknown.length) throw badRequest('providers', `Unknown sources: ${unknown.join(', ')}`);
    }
    const change = { ...(b.name ? { name: b.name } : {}), ...(b.rules ? { rules: b.rules } : {}) };
    if (Object.keys(change).length) db.update(projects).set(change).where(eq(projects.id, p.id)).run();
    if (b.rules) {
      const changed = (Object.keys(b.rules) as (keyof ProjectRules)[]).filter((k) => JSON.stringify(b.rules![k]) !== JSON.stringify(p.rules[k]));
      if (changed.length) addDossier(hive, p.id, 'rules', `Rules changed: ${changed.join(', ')}${p.sealedAt ? ' (sealed project)' : ''}.`, { userId: u.id });
      audit(req, 'project.rules', p.id, { changed, sealed: !!p.sealedAt });
    }
    return { ok: true };
  });

  app.post('/api/projects/:id/seal', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'owner');
    const { sealed } = z.object({ sealed: z.boolean() }).parse(req.body);
    requireStepUp(req);
    db.update(projects).set({ sealedAt: sealed ? Date.now() : null }).where(eq(projects.id, p.id)).run();
    addDossier(hive, p.id, 'seal', sealed ? 'Rules sealed: changes now need a fresh check and are recorded.' : 'Rules unsealed.', { userId: u.id });
    audit(req, sealed ? 'project.sealed' : 'project.unsealed', p.id);
    return { ok: true };
  });

  /** Each member points the project at their own clone, on their own Bridge. */
  app.put('/api/projects/:id/folder', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'member');
    const b = z.object({ bridgeId: z.string().max(80), folderId: z.string().max(80) }).parse(req.body);
    checkFolder(hive, u.id, b.bridgeId, b.folderId);
    db.update(projectMembers).set({ bridgeId: b.bridgeId, folderId: b.folderId }).where(and(eq(projectMembers.projectId, p.id), eq(projectMembers.userId, u.id))).run();
    return { ok: true };
  });

  app.post('/api/projects/:id/members', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'owner');
    const b = z.object({ username: z.string().trim().min(1).max(40), role: z.enum(['member', 'viewer']) }).parse(req.body);
    const who = db.select().from(users).where(eq(users.username, b.username.toLowerCase())).get();
    if (!who || who.disabledAt) throw badRequest('user', 'No one with that username on this Hive.');
    if (who.role === 'viewer' && b.role === 'member') throw badRequest('role', 'That person is a viewer on this Hive, so they can only view projects.');
    db.insert(projectMembers).values({ projectId: p.id, userId: who.id, role: b.role, addedAt: Date.now() })
      .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: b.role } }).run();
    addDossier(hive, p.id, 'members', `${who.displayName} added as ${b.role}.`, { userId: u.id });
    audit(req, 'project.member_added', p.id, { user: who.id, role: b.role });
    return { ok: true };
  });

  app.delete('/api/projects/:id/members/:userId', async (req) => {
    const u = me(req);
    const { id, userId } = req.params as { id: string; userId: string };
    const { p } = projectFor(hive, u.id, id, 'owner');
    if (userId === p.ownerId) throw badRequest('owner', 'The owner stays on the project.');
    db.delete(projectMembers).where(and(eq(projectMembers.projectId, p.id), eq(projectMembers.userId, userId))).run();
    audit(req, 'project.member_removed', p.id, { user: userId });
    return { ok: true };
  });

  app.delete('/api/projects/:id', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'owner');
    requireStepUp(req);
    db.delete(projects).where(eq(projects.id, p.id)).run();
    audit(req, 'project.deleted', p.id, { repo: p.repo });
    return { ok: true, note: 'Nothing on GitHub was changed.' };
  });

  app.get('/api/projects/:id/dossier', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id);
    const q = z.object({ q: z.string().max(100).optional() }).parse(req.query).q?.trim();
    const where = q ? and(eq(dossierEntries.projectId, p.id), like(dossierEntries.text, `%${q.replace(/[%_]/g, '')}%`)) : eq(dossierEntries.projectId, p.id);
    return { entries: db.select().from(dossierEntries).where(where).orderBy(desc(dossierEntries.at), desc(dossierEntries.id)).limit(200).all() };
  });

  app.post('/api/projects/:id/dossier', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id, 'member');
    const { text } = z.object({ text: z.string().trim().min(1).max(4000) }).parse(req.body);
    addDossier(hive, p.id, 'note', text, { userId: u.id });
    return { ok: true };
  });

  app.get('/api/projects/:id/decisions', async (req) => {
    const u = me(req);
    const { p } = projectFor(hive, u.id, (req.params as { id: string }).id);
    return { decisions: db.select().from(decisions).where(eq(decisions.projectId, p.id)).orderBy(desc(decisions.number)).all() };
  });

  app.post('/api/projects/:id/decisions/:n/veto', async (req) => {
    const u = me(req);
    const { id, n } = req.params as { id: string; n: string };
    const { p } = projectFor(hive, u.id, id, 'owner');
    const { reason } = z.object({ reason: z.string().trim().min(1).max(1000) }).parse(req.body);
    const d = db.select().from(decisions).where(and(eq(decisions.projectId, p.id), eq(decisions.number, Number(n)))).get();
    if (!d) throw notFound('No such decision.');
    if (d.vetoedAt) throw badRequest('vetoed', 'Already vetoed.');
    db.update(decisions).set({ vetoedBy: u.id, vetoedAt: Date.now(), vetoReason: reason }).where(eq(decisions.id, d.id)).run();
    addDossier(hive, p.id, 'veto', `D-${d.number} vetoed: ${reason}`, { userId: u.id, runId: d.runId ?? undefined });
    hive.bus.publish('decision.vetoed', { projectId: p.id, number: d.number, runId: d.runId }, { userId: u.id });
    audit(req, 'decision.vetoed', p.id, { number: d.number });
    return { ok: true };
  });
}
