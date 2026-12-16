import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';
import { applyCatalogs, catalogModels, catalogStatus, readCatalog, recent, SOURCES, syncAll, syncCatalog, type CatalogId, type CatSkill } from '../catalog/sync.js';
import { whatsNew } from '../catalog/news.js';
import { provider } from '../providers/catalog.js';

/** Living catalogs: how fresh each one is, check now, and the models a source offers. */
export async function catalogRoutes(app: FastifyInstance) {
  const hive = app.hive;
  applyCatalogs(hive);

  app.get('/api/admin/catalogs', async (req) => { requireRole(req, 'admin'); return { catalogs: catalogStatus(hive) }; });
  app.post('/api/admin/catalogs/sync', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    requireRole(req, 'admin');
    const { id } = z.object({ id: z.enum(Object.keys(SOURCES) as [CatalogId, ...CatalogId[]]).optional() }).parse(req.body ?? {});
    if (id) await syncCatalog(hive, id); else await syncAll(hive);
    audit(req, 'catalogs.synced', id ?? 'all');
    return { catalogs: catalogStatus(hive) };
  });
  app.get<{ Params: { id: string } }>('/api/catalog/models/:id', async (req) => {
    requireUser(req);
    if (!provider(req.params.id)) throw notFound('No such source.');
    return { models: catalogModels(hive, req.params.id) ?? [] };
  });
  /** New free models, sources and skills from the last week or two. */
  app.get('/api/catalog/whats-new', async (req) => {
    requireUser(req);
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(30).default(7) }).parse(req.query ?? {});
    return whatsNew(hive, days);
  });
  /** Skills from open-source repositories, newest first marked. */
  app.get('/api/catalog/skills', async (req) => {
    requireUser(req);
    const fresh = new Set(recent(hive, 'skills').map((x) => x.id));
    return { skills: (readCatalog<CatSkill[]>(hive, 'skills') ?? []).map((s) => ({ ...s, new: fresh.has(s.id) || undefined })) };
  });
}
