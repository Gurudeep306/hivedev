import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'node:fs';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { backups, bridges, users } from '../db/schema.js';
import { requireRole, requireStepUp } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { backupPath, runBackup, verifyBackup } from '../lib/backup.js';
import { notFound, unauthorized } from '../lib/errors.js';
import { sha256, token } from '../lib/ids.js';
import { getSetting, setSetting } from '../lib/settings.js';

export async function backupRoutes(app: FastifyInstance) {
  const { db } = app.hive;
  const list = () => db.select().from(backups).orderBy(desc(backups.at)).all();

  app.get('/api/admin/backups', async (req) => {
    requireRole(req, 'owner');
    return { backups: list(), pullToken: !!getSetting(db, 'backup.pullTokenHash') };
  });
  app.post('/api/admin/backups', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    const b = await runBackup(app.hive, 'manual');
    audit(req, 'backup.created', b.id, { bytes: b.bytes });
    return { backup: b };
  });
  app.post('/api/admin/backups/:id/verify', async (req) => {
    requireRole(req, 'owner');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    if (!db.select().from(backups).where(eq(backups.id, id)).get()) throw notFound();
    const r = verifyBackup(app.hive, id);
    audit(req, r.ok ? 'backup.verified' : 'backup.verify_failed', id, r.ok ? {} : { reason: r.reason });
    return r;
  });
  app.get('/api/admin/backups/:id/download', async (req, reply) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const b = db.select().from(backups).where(eq(backups.id, id)).get();
    if (!b) throw notFound();
    audit(req, 'backup.downloaded', id);
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename="${b.file}"`).send(createReadStream(backupPath(app.hive, b.file)));
  });

  /** The key that opens backups (and everything else). Keep it somewhere safe, away from the server. */
  app.post('/api/admin/recovery-kit', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    audit(req, 'instance.recovery_kit');
    return { instanceKey: app.hive.instanceKey.toString('base64'), note: 'Set HIVE_INSTANCE_KEY to this value on a new server to open these backups. Anyone with it can read your data.' };
  });

  /** A token for pulling backups to your own computer (your Bridge uses this from phase 4; curl works today). */
  app.post('/api/admin/backups/pull-token', async (req) => {
    requireRole(req, 'owner');
    requireStepUp(req);
    const t = token(32);
    setSetting(db, 'backup.pullTokenHash', sha256(t));
    audit(req, 'backup.pull_token_created');
    return { token: t, example: `curl -fH "Authorization: Bearer ${t}" ${app.hive.config.origin}/api/backups/latest -o hive-latest.hivebak` };
  });
  app.get('/api/backups/latest', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const want = getSetting<string>(db, 'backup.pullTokenHash');
    const got = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    // The pull token, or the owner's own Bridge (backups hold everyone's data, so no one else's Bridge).
    const ownerBridge = got && db.select({ role: users.role }).from(bridges).innerJoin(users, eq(users.id, bridges.userId))
      .where(and(eq(bridges.tokenHash, sha256(got)), isNull(bridges.revokedAt), isNull(users.disabledAt))).get()?.role === 'owner';
    if (!got || (!ownerBridge && (!want || sha256(got) !== want))) throw unauthorized('Bad backup token.');
    const b = list()[0];
    if (!b) throw notFound('No backups yet.');
    audit(req, 'backup.pulled', b.id, {}, null);
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename="${b.file}"`).header('X-Hive-Sha256', b.sha256).send(createReadStream(backupPath(app.hive, b.file)));
  });
}
