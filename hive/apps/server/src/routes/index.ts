import type { FastifyInstance } from 'fastify';
import { healthRoutes } from './health.js';
import { setupRoutes } from './setup.js';
import { authRoutes } from './auth.js';
import { passkeyRoutes } from './passkeys.js';
import { inviteRoutes } from './invites.js';
import { adminUserRoutes } from './admin-users.js';

export const routes: Array<(app: FastifyInstance) => Promise<void>> = [healthRoutes, setupRoutes, authRoutes, passkeyRoutes, inviteRoutes, adminUserRoutes];
