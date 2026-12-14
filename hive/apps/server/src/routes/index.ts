import type { FastifyInstance } from 'fastify';
import { healthRoutes } from './health.js';

export const routes: Array<(app: FastifyInstance) => Promise<void>> = [healthRoutes];
