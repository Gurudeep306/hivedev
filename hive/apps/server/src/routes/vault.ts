import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { keyringEntries, vaultItems } from '../db/schema.js';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { sealFor } from '../lib/vault.js';
import { openSecret, sealSecret } from '../lib/lock.js';

const Kind = z.enum(['api-key', 'token', 'note']);
const hintOf = (s: string) => (s.length >= 12 ? `…${s.slice(-4)}` : null);

/** Your own secrets. Every query is scoped to the signed-in user; there is no admin route to anyone else's. */
export async function vaultRoutes(app: FastifyInstance) {
  const { db } = app.hive;
  const own = (userId: string, id: string) => {
    const row = db.select().from(vaultItems).where(and(eq(vaultItems.id, id), eq(vaultItems.userId, userId))).get();
    if (!row) throw notFound();
    return row;
  };

  const isLinked = (vaultId: string) => !!db.select({ id: keyringEntries.id }).from(keyringEntries).where(eq(keyringEntries.vaultItemId, vaultId)).get();

  app.get('/api/vault', async (req) => {
    const u = requireUser(req);
    const rows = db.select({ id: vaultItems.id, name: vaultItems.name, kind: vaultItems.kind, hint: vaultItems.hint, locked: vaultItems.locked, createdAt: vaultItems.createdAt, updatedAt: vaultItems.updatedAt })
      .from(vaultItems).where(eq(vaultItems.userId, u.id)).orderBy(desc(vaultItems.updatedAt)).all();
    const linked = new Map(db.select({ v: keyringEntries.vaultItemId, id: keyringEntries.id }).from(keyringEntries).where(eq(keyringEntries.userId, u.id)).all().map((r) => [r.v, r.id]));
    return { items: rows.map((r) => ({ ...r, keyringEntryId: linked.get(r.id) ?? null })) };
  });

  app.post('/api/vault', async (req) => {
    const u = requireRole(req, 'member');
    const body = z.object({ name: z.string().trim().min(1).max(80), kind: Kind.default('api-key'), secret: z.string().min(1).max(20_000) }).parse(req.body);
    const id = newId('v_'), now = Date.now();
    db.insert(vaultItems).values({ id, userId: u.id, name: body.name, kind: body.kind, hint: hintOf(body.secret), sealed: sealFor(app.hive, u.id, id, body.secret), updatedAt: now }).run();
    audit(req, 'vault.added', id, { name: body.name, kind: body.kind });
    return { id };
  });

  app.patch('/api/vault/:id', async (req) => {
    const u = requireRole(req, 'member');
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const body = z.object({ name: z.string().trim().min(1).max(80).optional(), secret: z.string().min(1).max(20_000).optional() }).parse(req.body);
    const row = own(u.id, id);
    if (body.secret && isLinked(id)) throw badRequest('linked', 'This key belongs to a Keyring source. Replace it from the Keyring.');
    if (body.secret) requireStepUp(req);
    db.update(vaultItems).set({
      ...(body.name ? { name: body.name } : {}),
      ...(body.secret ? { sealed: sealSecret(app.hive, u.id, id, body.secret, row.locked, req.session?.id), hint: hintOf(body.secret) } : {}),
      updatedAt: Date.now(),
    }).where(and(eq(vaultItems.id, id), eq(vaultItems.userId, u.id))).run();
    audit(req, body.secret ? 'vault.replaced' : 'vault.renamed', id);
    return { ok: true };
  });

  /** Showing a secret again needs a fresh passkey check. */
  app.post('/api/vault/:id/reveal', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const row = own(u.id, id);
    requireStepUp(req);
    audit(req, 'vault.revealed', id, { name: row.name });
    return { secret: openSecret(app.hive, row, req.session?.id) };
  });

  app.delete('/api/vault/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const row = own(u.id, id);
    if (isLinked(id)) throw badRequest('linked', 'This key belongs to a Keyring source. Remove the source instead.');
    db.delete(vaultItems).where(and(eq(vaultItems.id, id), eq(vaultItems.userId, u.id))).run();
    audit(req, 'vault.removed', id, { name: row.name });
    return { ok: true };
  });
}
