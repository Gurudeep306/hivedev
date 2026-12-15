import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';
import { applyCatalogs, catalogModels, catalogStatus, SOURCES, syncAll, syncCatalog, type CatalogId } from '../catalog/sync.js';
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
}
