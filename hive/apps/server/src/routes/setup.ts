import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { settings } from '../db/schema.js';
import { createUser, DisplayName, Email, newRecoveryCodes, Password, Username, userCount } from '../auth/users.js';
import { startSession } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { forbidden } from '../lib/errors.js';
import { token } from '../lib/ids.js';

/**
 * First run: nobody can claim a fresh instance without the setup code. It is written to
 * <data dir>/setup-code (mode 0600) and printed in the server log, so only whoever runs the server sees it.
 */
export function ensureSetupCode(app: FastifyInstance): string | null {
  const { config } = app.hive;
  const file = join(config.dataDir, 'setup-code');
  if (userCount(app.hive) > 0) { if (existsSync(file)) rmSync(file); return null; }
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const code = token(18);
  writeFileSync(file, code + '\n', { mode: 0o600 });
  return code;
}

const SetupBody = z.object({ setupCode: z.string().min(10), username: Username, displayName: DisplayName, email: Email.optional(), password: Password, instanceName: z.string().trim().min(1).max(40).optional() });

export async function setupRoutes(app: FastifyInstance) {
  const code = ensureSetupCode(app);
  if (code) app.log.warn(`Hive setup code: ${code}  (also in ${join(app.hive.config.dataDir, 'setup-code')})`);

  // signedIn lets public pages skip asking /api/auth/me (and its 401) when there is no session.
  app.get('/api/setup', async (req) => ({ needsSetup: userCount(app.hive) === 0, name: app.hive.config.name, rpId: app.hive.config.rpId, signedIn: !!req.user }));

  app.post('/api/setup', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = SetupBody.parse(req.body);
    const expected = ensureSetupCode(app);
    if (!expected) throw forbidden('This Hive is already set up.');
    const a = Buffer.from(body.setupCode.trim()), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) { audit(req, 'setup.bad_code', null, {}, null); throw forbidden('That setup code is not right. Find it in the server log or the data folder.'); }
    const id = await createUser(app.hive, { username: body.username, displayName: body.displayName, email: body.email, password: body.password, role: 'owner' });
    if (body.instanceName) app.hive.db.insert(settings).values({ key: 'instance.name', value: body.instanceName }).onConflictDoUpdate({ target: settings.key, set: { value: body.instanceName } }).run();
    ensureSetupCode(app); // removes the code file now that an owner exists
    startSession(req, reply, id, 'setup', { stepUp: true });
    const recoveryCodes = newRecoveryCodes(app.hive, id);
    audit(req, 'setup.complete', id, { username: body.username }, id);
    return { ok: true, recoveryCodes };
  });

  app.get('/api/instance', async () => {
    const name = app.hive.db.select().from(settings).where(eq(settings.key, 'instance.name')).get()?.value as string | undefined;
    return { name: name ?? app.hive.config.name, version: app.hive.version };
  });
}
