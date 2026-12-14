import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/api/health', async () => ({ ok: true, name: app.hive.config.name, version: app.hive.version, commit: process.env.HIVE_COMMIT ?? null, time: new Date().toISOString() }));
}
