import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { sessions } from '../src/db/schema.js';
import { sha256 } from '../src/lib/ids.js';
import type { Client } from './helpers.js';

/** Sets when this client last confirmed it's them (0 = long ago). */
export function markStepUpFor(app: FastifyInstance, c: Client, at: number) {
  for (const v of c.cookies.values()) app.hive.db.update(sessions).set({ stepUpAt: at }).where(eq(sessions.id, sha256(v))).run();
}
