import type { FastifyInstance } from 'fastify';
import { healthRoutes } from './health.js';
import { setupRoutes } from './setup.js';
import { authRoutes } from './auth.js';
import { passkeyRoutes } from './passkeys.js';
import { inviteRoutes } from './invites.js';
import { adminUserRoutes } from './admin-users.js';
import { vaultRoutes } from './vault.js';
import { auditRoutes } from './audit.js';
import { streamRoutes } from './stream.js';
import { githubRoutes } from './github.js';
import { backupRoutes } from './backups.js';
import { controlRoutes } from './control.js';
import { keyringRoutes } from './keyring.js';
import { fuelRoutes } from './fuel.js';
import { lockRoutes } from './lock.js';
import { bridgeRoutes } from './bridges.js';
import { projectRoutes } from './projects.js';
import { workOrderRoutes } from './work-orders.js';
import { runRoutes } from './runs.js';
import { playbookRoutes } from './playbooks.js';
import { pushRoutes } from './push.js';
import { searchRoutes } from './search.js';
import { scoutRoutes } from './scout.js';
import { chatRoutes } from './chats.js';
import { catalogRoutes } from './catalogs.js';
import { modelRoutes } from './models.js';
import { planRoutes } from './plans.js';
import { boxRoutes } from './box.js';
import { signinRoutes } from './signin.js';
import { teamRoutes } from './teams.js';
import { extensionRoutes } from './extensions.js';
import { teamUpRoutes } from './teamups.js';
import { usageRoutes } from './usage.js';
import { adminPolicyRoutes } from './admin-policy.js';

export const routes: Array<(app: FastifyInstance) => Promise<void>> = [
  healthRoutes, setupRoutes, authRoutes, passkeyRoutes, inviteRoutes, adminUserRoutes, vaultRoutes, auditRoutes, streamRoutes, githubRoutes, backupRoutes, controlRoutes, fuelRoutes, keyringRoutes, lockRoutes, bridgeRoutes, projectRoutes, workOrderRoutes, runRoutes, playbookRoutes, pushRoutes, searchRoutes, scoutRoutes, chatRoutes, catalogRoutes, planRoutes, boxRoutes, signinRoutes, teamRoutes, extensionRoutes, usageRoutes, adminPolicyRoutes, modelRoutes, teamUpRoutes,
];
