import type { FastifyInstance, FastifyRequest } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { requireRole, requireUser } from '../auth/session.js';
import { buildCheckpoints, buildMessages, builds, buildTasks } from '../db/schema.js';
import { GitHub } from '../github/client.js';
import { audit } from '../lib/audit.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { dailyBlock } from '../lib/policy.js';
import { makePreview, readPreview, withShim } from '../lib/previews.js';
import { BLANK_FILES, TEMPLATES, template } from '../build/templates.js';
import { bundle, cleanPath, LIMITS } from '../build/builder.js';

const Repo = z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/, 'Use owner/name.');
const Files = z.record(z.string().max(200), z.string().max(LIMITS.fileBytes)).refine((f) => Object.keys(f).length <= LIMITS.files, `Up to ${LIMITS.files} files.`);
const Ref = z.object({ kind: z.enum(['file', 'element', 'code']), path: z.string().max(200).optional(), text: z.string().max(4000), lines: z.tuple([z.number().int(), z.number().int()]).optional() });

/** Paths you send must be plain relative paths. */
function clean(files: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [p, c] of Object.entries(files)) {
    const k = cleanPath(p);
    if (!k) throw badRequest('path', `“${p.slice(0, 80)}” isn’t a file path Hive can use.`);
    out[k] = c;
  }
  return out;
}

/** The Builder: make a site, app or script by chatting, with a live preview, checkpoints and a pull request per task. */
export async function buildRoutes(app: FastifyInstance) {
  const hive = app.hive, db = hive.db, B = hive.builder;
  const mine = (req: FastifyRequest) => {
    const u = requireUser(req);
    return { u, b: B.own(u.id, (req.params as { id: string }).id) };
  };
  const brief = (b: typeof builds.$inferSelect) => {
    const files = B.files(b.id);
    return { id: b.id, name: b.name, kind: b.kind, source: b.source, repo: b.repo, createdAt: b.createdAt, updatedAt: b.updatedAt, files: files.length, busy: B.isBusy(b.id), task: B.openTask(b.id)?.title ?? null, by: [...new Set(files.map((f) => f.byKey).filter(Boolean))] };
  };

  app.get('/api/builds/templates', async (req) => {
    requireUser(req);
    return { templates: TEMPLATES.map((t) => ({ kind: t.kind, name: t.name, blurb: t.blurb, files: Object.keys(t.files) })) };
  });

  app.get('/api/builds', async (req) => {
    const u = requireUser(req);
    return { builds: db.select().from(builds).where(eq(builds.userId, u.id)).orderBy(desc(builds.updatedAt)).all().map(brief) };
  });

  app.post('/api/builds', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireRole(req, 'member');
    const b = z.object({
      from: z.enum(['chat', 'template', 'github', 'upload']),
      name: z.string().trim().max(80).optional(),
      kind: z.enum(['site', 'app', 'pwa', 'python']).optional(),
      ask: z.string().trim().min(1).max(8000).optional(),
      files: Files.optional(),
      repo: Repo.optional(),
      installationId: z.number().int().positive().optional(),
    }).parse(req.body);
    let id: string;
    if (b.from === 'template') {
      const t = template(b.kind ?? '');
      if (!t) throw badRequest('kind', 'Pick a template.');
      id = B.create(u.id, { name: b.name || t.name, kind: t.kind, source: 'template', files: t.files, by: 'template' });
    } else if (b.from === 'upload') {
      const files = clean(b.files ?? {});
      if (!Object.keys(files).length) throw badRequest('files', 'Add at least one text file.');
      const kind = Object.keys(files).some((p) => p.endsWith('.py')) && !Object.keys(files).some((p) => p.endsWith('.html')) ? 'python' : 'site';
      id = B.create(u.id, { name: b.name || 'Uploaded project', kind, source: 'upload', files });
    } else if (b.from === 'github') {
      if (!b.repo || !b.installationId) throw badRequest('repo', 'Pick a repository.');
      const repo = (await new GitHub(hive, b.installationId).listRepos()).find((r) => r.fullName.toLowerCase() === b.repo!.toLowerCase());
      if (!repo) throw badRequest('repo', 'The Hive GitHub App isn’t installed on that repository.');
      const got = await B.importRepo(b.installationId, repo.fullName, repo.defaultBranch);
      if (!Object.keys(got.files).length) throw badRequest('empty', 'That repository has no text files Hive can open.');
      const kind = Object.keys(got.files).some((p) => p.endsWith('.html')) ? 'site' : Object.keys(got.files).some((p) => p.endsWith('.py')) ? 'python' : 'blank';
      id = B.create(u.id, { name: b.name || repo.fullName.split('/')[1]!, kind, source: 'github', files: got.files, repo: repo.fullName, installationId: b.installationId, defaultBranch: repo.defaultBranch, by: 'github' });
      audit(req, 'build.imported', id, { repo: repo.fullName, skipped: got.skipped.length });
    } else {
      if (!b.ask) throw badRequest('ask', 'Say what you want to make.');
      const capped = dailyBlock(hive, u.id);
      if (capped) throw new HttpError(429, 'daily_limit', capped);
      const name = b.name || b.ask.replace(/\s+/g, ' ').replace(/^(make|build|create|write)( me)?( an?| the)? /i, '').slice(0, 48).replace(/^\w/, (c) => c.toUpperCase());
      const kind = /\bpython|csv|data analysis|script\b/i.test(b.ask) && !/\b(web|site|page|html)\b/i.test(b.ask) ? 'python' : 'blank';
      id = B.create(u.id, { name, kind, source: 'chat', files: kind === 'python' ? { 'README.md': `# ${name}\n` } : BLANK_FILES });
      B.ask(u.id, id, { text: b.ask, refs: [], sessionId: req.session?.id });
    }
    return { id };
  });

  app.get('/api/builds/:id', async (req) => {
    const { b } = mine(req);
    const tasks = db.select().from(buildTasks).where(eq(buildTasks.buildId, b.id)).orderBy(desc(buildTasks.createdAt)).all();
    const checkpoints = db.select({ id: buildCheckpoints.id, taskId: buildCheckpoints.taskId, message: buildCheckpoints.message, by: buildCheckpoints.by, byKey: buildCheckpoints.byKey, stat: buildCheckpoints.stat, at: buildCheckpoints.at })
      .from(buildCheckpoints).where(eq(buildCheckpoints.buildId, b.id)).orderBy(desc(buildCheckpoints.at), desc(buildCheckpoints.id)).all();
    const messages = db.select().from(buildMessages).where(eq(buildMessages.buildId, b.id)).orderBy(desc(buildMessages.at)).limit(200).all().reverse();
    return {
      build: { ...brief(b), installationId: b.installationId, defaultBranch: b.defaultBranch },
      files: B.files(b.id).map((f) => ({ path: f.path, content: f.content, by: f.by, byKey: f.byKey, updatedAt: f.updatedAt })),
      marks: B.marks(b.id), task: B.openTask(b.id), tasks, checkpoints, messages, live: B.liveOf(b.id),
    };
  });

  app.patch('/api/builds/:id', async (req) => {
    const { b } = mine(req);
    const v = z.object({ name: z.string().trim().min(1).max(80).optional(), repo: Repo.nullable().optional(), installationId: z.number().int().positive().optional() }).parse(req.body);
    const set: Partial<typeof builds.$inferInsert> = {};
    if (v.name) set.name = v.name;
    if (v.repo === null) Object.assign(set, { repo: null, installationId: null, defaultBranch: null });
    else if (v.repo) {
      if (!v.installationId) throw badRequest('repo', 'Pick a repository from the list.');
      const repo = (await new GitHub(hive, v.installationId).listRepos()).find((r) => r.fullName.toLowerCase() === v.repo!.toLowerCase());
      if (!repo) throw badRequest('repo', 'The Hive GitHub App isn’t installed on that repository.');
      Object.assign(set, { repo: repo.fullName, installationId: v.installationId, defaultBranch: repo.defaultBranch });
    }
    if (Object.keys(set).length) db.update(builds).set(set).where(eq(builds.id, b.id)).run();
    return { ok: true };
  });

  app.delete('/api/builds/:id', async (req) => {
    const { b } = mine(req);
    B.stop(b.id);
    db.delete(builds).where(eq(builds.id, b.id)).run();
    return { ok: true };
  });

  app.put('/api/builds/:id/files', async (req) => {
    const { b } = mine(req);
    const v = z.object({ files: Files.default({}), removed: z.array(z.string().max(200)).max(LIMITS.files).default([]), message: z.string().trim().max(200).optional() }).parse(req.body);
    if (B.isBusy(b.id)) throw new HttpError(409, 'busy', 'Wait for the AI to finish, or stop it.');
    const files = clean(v.files);
    const removed = v.removed.map((p) => cleanPath(p)).filter((p): p is string => !!p);
    const names = [...Object.keys(files), ...removed];
    const id = B.save(b.id, files, removed, v.message || `You edited ${names.length === 1 ? names[0] : `${names.length} files`}`);
    return { checkpointId: id };
  });

  app.post('/api/builds/:id/ask', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { u, b } = mine(req);
    const v = z.object({ text: z.string().trim().min(1).max(8000), refs: z.array(Ref).max(12).default([]), pic: z.object({ name: z.string().max(120), mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']), data: z.string().max(4_000_000) }).optional() }).parse(req.body);
    const capped = dailyBlock(hive, u.id);
    if (capped) throw new HttpError(429, 'daily_limit', capped);
    const pic = v.pic ? { name: v.pic.name, mime: v.pic.mime, data: Buffer.from(v.pic.data, 'base64') } : undefined;
    return B.ask(u.id, b.id, { text: v.text, refs: v.refs, pic, sessionId: req.session?.id });
  });

  app.post('/api/builds/:id/stop', async (req) => { const { b } = mine(req); B.stop(b.id); return { ok: true }; });

  app.post('/api/builds/:id/restore', async (req) => {
    const { b } = mine(req);
    const { checkpointId } = z.object({ checkpointId: z.string().min(1).max(60) }).parse(req.body);
    if (B.isBusy(b.id)) throw new HttpError(409, 'busy', 'Wait for the AI to finish, or stop it.');
    return { checkpointId: B.restore(b.id, checkpointId) };
  });

  /** One checkpoint and the one before it, to show what changed. */
  app.get<{ Params: { id: string; cid: string } }>('/api/builds/:id/checkpoints/:cid', async (req) => {
    const { b } = mine(req);
    const all = db.select().from(buildCheckpoints).where(eq(buildCheckpoints.buildId, b.id)).orderBy(desc(buildCheckpoints.at), desc(buildCheckpoints.id)).all();
    const i = all.findIndex((c) => c.id === req.params.cid);
    if (i < 0) throw notFound('That checkpoint isn’t there any more.');
    const c = all[i]!, prev = all[i + 1];
    const paths = [...c.stat.added, ...c.stat.changed, ...c.stat.removed];
    return { checkpoint: { id: c.id, message: c.message, by: c.by, byKey: c.byKey, at: c.at, stat: c.stat }, files: paths.map((p) => ({ path: p, before: prev?.files[p] ?? null, after: c.files[p] ?? null })) };
  });

  app.post('/api/builds/:id/keep', async (req) => { const { b } = mine(req); B.keep(b.id); return { ok: true }; });
  app.post('/api/builds/:id/drop', async (req) => {
    const { b } = mine(req);
    if (B.isBusy(b.id)) throw new HttpError(409, 'busy', 'Wait for the AI to finish, or stop it.');
    B.drop(b.id);
    return { ok: true };
  });
  app.post('/api/builds/:id/pr', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { b } = mine(req);
    const url = await B.pullRequest(b.id);
    audit(req, 'build.pull_request', b.id, { repo: b.repo });
    return { url };
  });

  app.get<{ Params: { token: string } }>('/preview/b/:token', async (req, reply) => {
    const u = requireUser(req);
    const html = readPreview(u.id, req.params.token);
    if (html === null) return reply.code(404).type('text/html').send('<p style="font:14px sans-serif;color:#888">This preview has expired. Reload it in the Builder.</p>');
    return reply.type('text/html; charset=utf-8').send(withShim(html));
  });

  app.post('/api/builds/:id/preview', async (req) => {
    const { u, b } = mine(req);
    const { page } = z.object({ page: z.string().max(200).optional() }).parse(req.body ?? {});
    const files = B.snapshot(b.id);
    const pages = Object.keys(files).filter((p) => /\.html?$/i.test(p));
    const want = page ? cleanPath(page) : null;
    const pick = want && files[want] !== undefined ? want : pages.find((p) => p === 'index.html') ?? pages.find((p) => p.endsWith('/index.html')) ?? pages[0];
    if (!pick) return { url: null, pages };
    return { url: makePreview(u.id, bundle(files, pick)!, true), page: pick, pages };
  });

}
