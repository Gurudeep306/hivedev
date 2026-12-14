import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance) {
  app.get('/api/health', async () => ({ ok: true, name: app.hive.config.name, version: app.hive.version, time: new Date().toISOString() }));
}
