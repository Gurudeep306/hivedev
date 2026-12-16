import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, or, sql, type AnyColumn } from 'drizzle-orm';
import { z } from 'zod';
import { decisions, dossierEntries, inboxItems, playbooks, projectMembers, projects, runs, workOrders } from '../db/schema.js';
import { requireUser } from '../auth/session.js';
import { badRequest } from '../lib/errors.js';
import { projectFor } from './projects.js';
import { pickMaster } from '../bridge/master.js';
import { askPrompt } from '../pipeline/prompts.js';
import { agentName } from '../pipeline/names.js';

type Hit = { kind: 'project' | 'work' | 'run' | 'decision' | 'dossier' | 'playbook' | 'inbox'; title: string; sub: string; href: string; at: number };

/** LIKE pattern for a plain substring: %, _ and \ match themselves. */
const pat = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const snip = (s: string, q: string) => {
  const i = s.toLowerCase().indexOf(q.toLowerCase());
  const from = Math.max(0, i - 40);
  return `${from > 0 ? '…' : ''}${s.slice(from, from + 140).replace(/\s+/g, ' ')}${s.length > from + 140 ? '…' : ''}`;
};

export async function searchRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db;

  /** One box over everything you can see: your projects and what's in them, and your own Inbox. */
  app.get('/api/search', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
    const like_ = pat(q);
    const esc = (col: AnyColumn) => sql`${col} like ${like_} escape '\\'`;
    const mine = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, u.id)).all().map((x) => x.id);
    const names = new Map(mine.length ? db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, mine)).all().map((p) => [p.id, p.name]) : []);
    const hits: Hit[] = [];
    if (mine.length) {
      for (const p of db.select().from(projects).where(and(inArray(projects.id, mine), or(esc(projects.name), esc(projects.repo)))).limit(10).all())
        hits.push({ kind: 'project', title: p.name, sub: p.repo, href: `/projects/${p.id}`, at: p.createdAt });
      const wos = new Map<string, Hit>();
      for (const w of db.select().from(workOrders).where(and(inArray(workOrders.projectId, mine), or(esc(workOrders.title), esc(workOrders.id)))).orderBy(desc(workOrders.version)).limit(40).all())
        if (!wos.has(w.id)) wos.set(w.id, { kind: 'work', title: w.title, sub: `Work Order · v${w.version} · ${names.get(w.projectId) ?? ''}`, href: `/work/${w.id}`, at: w.createdAt });
      hits.push(...[...wos.values()].slice(0, 10));
      for (const r of db.select().from(runs).where(and(inArray(runs.projectId, mine), or(esc(runs.title), esc(runs.id), esc(runs.branch)))).orderBy(desc(runs.startedAt)).limit(10).all())
        hits.push({ kind: 'run', title: r.title, sub: `Run · ${r.state} · ${names.get(r.projectId) ?? ''}${r.prNumber ? ` · PR #${r.prNumber}` : ''}`, href: `/runs/${r.id}`, at: r.startedAt });
      for (const d of db.select().from(decisions).where(and(inArray(decisions.projectId, mine), or(esc(decisions.title), esc(decisions.body)))).orderBy(desc(decisions.at)).limit(10).all())
        hits.push({ kind: 'decision', title: `D-${d.number} ${d.title}`, sub: snip(d.body, q), href: `/projects/${d.projectId}?tab=decisions`, at: d.at });
      for (const e of db.select().from(dossierEntries).where(and(inArray(dossierEntries.projectId, mine), esc(dossierEntries.text))).orderBy(desc(dossierEntries.at)).limit(10).all())
        hits.push({ kind: 'dossier', title: snip(e.text, q), sub: `Dossier · ${names.get(e.projectId) ?? ''}`, href: `/projects/${e.projectId}?tab=dossier`, at: e.at });
      for (const p of db.select().from(playbooks).where(and(inArray(playbooks.projectId, mine), esc(playbooks.name))).limit(10).all())
        hits.push({ kind: 'playbook', title: p.name, sub: `Playbook · ${names.get(p.projectId) ?? ''}`, href: `/playbooks/${p.id}`, at: p.createdAt });
    }
    for (const i of db.select().from(inboxItems).where(and(eq(inboxItems.userId, u.id), or(esc(inboxItems.title), esc(inboxItems.body)))).orderBy(desc(inboxItems.at)).limit(10).all())
      hits.push({ kind: 'inbox', title: i.title, sub: `Inbox · ${i.state === 'open' ? 'open' : 'done'}`, href: i.runId ? `/runs/${i.runId}` : '/inbox', at: i.at });
    return { hits: hits.slice(0, 50) };
  });

  /** Ask the Master about a project's code: a read-only session on your clone; nothing changes. */
  app.post('/api/ask', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const b = z.object({ projectId: z.string().max(80), question: z.string().trim().min(3).max(2000) }).parse(req.body);
    const { p, m } = projectFor(hive, u.id, b.projectId, 'member');
    if (!m.bridgeId || !m.folderId) throw badRequest('no_clone', 'Set your clone of this project first (Project → Overview).');
    const { choice } = pickMaster(hive, u.id, Date.now(), p.rules.allowedProviders, { bridgeId: m.bridgeId });
    if (choice.kind !== 'bridge') throw badRequest('no_master', choice.kind === 'wait' ? `Nobody can answer yet: ${choice.reason}` : 'Asking needs an agent on your Bridge that passed the Master exam.');
    const ctx = { runId: `ask-${u.id}`, userId: u.id, bridgeId: m.bridgeId, folderId: m.folderId, projectId: p.id };
    const sid = await hive.engine.turns.start(ctx, { agentId: choice.agentId, worktree: '', readOnly: true });
    try {
      const r = await hive.engine.turns.prompt(sid, askPrompt(p.repo, b.question), 5 * 60_000);
      return { answer: r.text.trim().slice(0, 20_000) || '(No answer.)', by: agentName(hive, choice.agentId, m.bridgeId) };
    } finally { hive.engine.turns.close(sid); }
  });
}
