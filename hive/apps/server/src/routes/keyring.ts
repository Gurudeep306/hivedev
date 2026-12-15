import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { newModels, recent } from '../catalog/sync.js';
import { syncMemberships } from '../bridge/membership.js';
import { challenges, keyringEntries, keyShares, vaultItems } from '../db/schema.js';
import { cantShare, sharedWith, sharesOf } from '../providers/pool.js';
import { membership } from '../auth/teams.js';
import { requireRole, requireStepUp, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { newId, token } from '../lib/ids.js';
import { sealSecret, unlockedKey } from '../lib/lock.js';
import { allProviders, costsMoney, guessProviders, isFreeTier, provider, type ProviderDef } from '../providers/catalog.js';
import { baseOf, checkKey, listModels, openRouterExchange, type Model, type Target } from '../providers/client.js';
import { couldCost, paidAllowed } from '../providers/guard.js';
import { loadTerms } from '../providers/terms.js';
import { refreshEntry, targetFor, type Entry } from '../providers/target.js';

const hintOf = (s: string) => (s.length >= 12 ? `…${s.slice(-4)}` : null);
const SecretStr = z.string().trim().min(8, 'That looks too short for a key.').max(4000);
const Cap = z.number().positive().max(100_000).nullable();

export async function keyringRoutes(app: FastifyInstance) {
  const hive = app.hive;
  const { db, config } = hive;
  const terms = loadTerms();
  const modelCache = new Map<string, { at: number; models: Model[] }>();

  const own = (req: FastifyRequest, id: string) => {
    const u = requireUser(req);
    const e = db.select().from(keyringEntries).where(and(eq(keyringEntries.id, id), eq(keyringEntries.userId, u.id))).get();
    if (!e) throw notFound();
    return { u, e };
  };
  const view = (e: Entry) => {
    const def = provider(e.provider);
    const item = e.vaultItemId ? db.select({ h: vaultItems.hint, locked: vaultItems.locked }).from(vaultItems).where(eq(vaultItems.id, e.vaultItemId)).get() : undefined;
    const hint = item?.h ?? null;
    return {
      id: e.id, provider: e.provider, name: def?.name ?? e.provider, mono: def?.mono ?? '?', group: def?.group, cost: def?.cost, training: def?.training, auth: def?.auth,
      label: e.label, plan: e.plan, baseUrl: e.baseUrl, hint, vaultItemId: e.vaultItemId, locked: !!item?.locked, position: e.position, enabled: e.enabled,
      monthlyCapUsd: e.monthlyCapUsd, dailyRequestCap: e.dailyRequestCap, allowPaidModels: e.allowPaidModels, model: e.model,
      status: e.status, statusDetail: e.statusDetail, checkedAt: e.checkedAt, expiresAt: e.expiresAt, createdAt: e.createdAt,
      terms: terms.get(e.provider)?.status ?? null,
      shares: sharesOf(hive, e.id), shareBlock: cantShare(hive, e),
    };
  };
  const nextPosition = (userId: string) => (db.select({ m: sql<number>`coalesce(max(${keyringEntries.position}), -1)` }).from(keyringEntries).where(eq(keyringEntries.userId, userId)).get()!.m) + 1;
  const storeSecret = (userId: string, def: ProviderDef, label: string, secret: string, locked = false, sessionId?: string) => {
    const id = newId('v_'), now = Date.now();
    db.insert(vaultItems).values({ id, userId, name: `${def.name} · ${label}`, kind: 'api-key', hint: hintOf(secret), sealed: sealSecret(hive, userId, id, secret, locked, sessionId), locked, updatedAt: now }).run();
    return id;
  };
  const setStatus = (id: string, r: Awaited<ReturnType<typeof checkKey>>) =>
    db.update(keyringEntries).set({ status: r.ok ? 'ok' : r.reason === 'rejected' ? 'failing' : 'unknown', statusDetail: r.ok ? null : r.detail, checkedAt: Date.now(), updatedAt: Date.now() }).where(eq(keyringEntries.id, id)).run();
  /** Turning on anything that could cost money needs the owner's switch, a cap and a fresh passkey check. */
  const guardTurnOn = (req: FastifyRequest, cap: number | null | undefined) => {
    if (!paidAllowed(hive)) throw new HttpError(403, 'paid_off', 'Paid sources are off for this Hive (₹0 guard). The owner can turn them on in the Control Room.');
    if (!cap || cap <= 0) throw badRequest('cap_required', 'Set a monthly cap first.');
    requireStepUp(req);
  };

  app.get('/api/catalog', async (req) => {
    requireUser(req);
    // “New”: a community source first seen in the catalog lately, or one Hive’s feed just added.
    const fresh = new Set([...recent(hive, 'providers').map((x) => `md-${x.id}`), ...recent(hive, 'hive').map((x) => x.id)]);
    return { providers: allProviders().map((p) => ({ ...p, freeTier: isFreeTier(p), costsMoney: costsMoney(p), terms: terms.get(p.id) ?? null, new: fresh.has(p.id) || undefined })), paidAllowed: paidAllowed(hive) };
  });

  app.get('/api/keyring', async (req) => {
    const u = requireUser(req);
    return { entries: db.select().from(keyringEntries).where(eq(keyringEntries.userId, u.id)).orderBy(asc(keyringEntries.position)).all().map(view) };
  });

  // Paste any key: work out whose it is from its shape, then check it there (only there).
  app.post('/api/keyring/detect', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    requireRole(req, 'member');
    const { secret } = z.object({ secret: SecretStr }).parse(req.body);
    const matches = guessProviders(secret);
    if (!matches.length) return { provider: null, guesses: [] };
    const def = matches[0]!;
    const r = await checkKey(hive, { def, secret: secret.trim(), baseUrl: baseOf(def) });
    let models: Model[] = [];
    if (r.ok && def.check === 'models') models = await listModels(hive, { def, secret: secret.trim(), baseUrl: baseOf(def) }).catch(() => []);
    return {
      provider: def.id, name: def.name, cost: def.cost, costsMoney: costsMoney(def), guesses: matches.map((m) => m.id),
      ok: r.ok, detail: r.ok ? null : r.detail, models: models.length, freeModels: models.filter((m) => m.free).length, sample: models.slice(0, 6).map((m) => m.id),
    };
  });

  app.post('/api/keyring', async (req) => {
    const u = requireRole(req, 'member');
    const body = z.object({
      provider: z.string(), label: z.string().trim().min(1).max(60).optional(), secret: SecretStr.optional(),
      plan: z.string().trim().max(60).optional(), baseUrl: z.string().url().max(300).optional(), dailyRequestCap: z.number().int().positive().max(1_000_000).optional(),
    }).parse(req.body);
    const def = provider(body.provider);
    if (!def) throw badRequest('unknown_provider', 'Pick a source from the list.');
    if (terms.get(def.id)?.status === 'blocked') throw forbidden(`${def.name} is blocked by its terms card.`);
    const label = body.label ?? (def.auth === 'bridge' ? body.plan ?? def.name : 'Main');
    const id = newId('k_'), now = Date.now();
    const base = { id, userId: u.id, provider: def.id, label, plan: body.plan ?? null, position: nextPosition(u.id), dailyRequestCap: body.dailyRequestCap ?? null, updatedAt: now };

    if (def.auth === 'bridge') {
      db.insert(keyringEntries).values({ ...base, status: 'waiting', statusDetail: 'Connects through your Bridge. Your login stays on your machine.' }).run();
      syncMemberships(hive, u.id);
    } else {
      if (!body.secret) throw badRequest('secret_required', 'Paste the key.');
      if (def.id === 'custom' && !body.baseUrl) throw badRequest('base_required', 'Enter the server’s base URL.');
      if (body.baseUrl && def.id === 'custom' && !body.baseUrl.startsWith('https://')) throw badRequest('https_required', 'Use an https:// address.');
      const t: Target = { def, secret: body.secret, baseUrl: baseOf(def, def.id === 'custom' ? body.baseUrl : null) };
      const r = await checkKey(hive, t);
      if (!r.ok && r.reason === 'rejected') throw badRequest('key_rejected', `${r.detail} Check you copied all of it.`);
      const vaultItemId = storeSecret(u.id, def, label, body.secret);
      // Anything that can cost money starts switched off (₹0 guard).
      db.insert(keyringEntries).values({ ...base, vaultItemId, baseUrl: def.id === 'custom' ? body.baseUrl! : null, enabled: !costsMoney(def) }).run();
      setStatus(id, r);
    }
    audit(req, 'keyring.added', id, { provider: def.id, label });
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

  app.patch('/api/keyring/:id', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { e } = own(req, id);
    const body = z.object({
      label: z.string().trim().min(1).max(60).optional(), plan: z.string().trim().max(60).nullable().optional(), enabled: z.boolean().optional(),
      monthlyCapUsd: Cap.optional(), dailyRequestCap: z.number().int().positive().max(1_000_000).nullable().optional(), allowPaidModels: z.boolean().optional(), model: z.string().trim().min(1).max(200).nullable().optional(),
      expiresAt: z.number().int().min(0).max(4102444800000).nullable().optional(),
    }).parse(req.body);
    const def = provider(e.provider)!;
    const next = { ...e, ...body };
    const raisesCost =
      (body.enabled === true && !e.enabled && couldCost(def, next)) ||
      (body.allowPaidModels === true && !e.allowPaidModels) ||
      (body.monthlyCapUsd != null && couldCost(def, next) && body.monthlyCapUsd > (e.monthlyCapUsd ?? 0));
    if (raisesCost) guardTurnOn(req, next.monthlyCapUsd);
    db.update(keyringEntries).set({ ...body, updatedAt: Date.now() }).where(eq(keyringEntries.id, id)).run();
    audit(req, raisesCost ? 'keyring.cost_allowed' : 'keyring.changed', id, { fields: Object.keys(body), monthlyCapUsd: next.monthlyCapUsd });
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

  // Team pool: share a key with teams you're in. The whole list is sent each time.
  app.put('/api/keyring/:id/shares', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, e } = own(req, id);
    const { teamIds } = z.object({ teamIds: z.array(z.string().max(60)).max(20) }).parse(req.body);
    if (teamIds.length) {
      const why = cantShare(hive, e);
      if (why) throw badRequest('cant_share', why);
      for (const t of teamIds) if (!membership(hive, t, u.id)) throw forbidden('You can only share with teams you’re in.');
    }
    const before = sharesOf(hive, id).map((x) => x.teamId);
    db.transaction((tx) => {
      tx.delete(keyShares).where(eq(keyShares.entryId, id)).run();
      for (const teamId of new Set(teamIds)) tx.insert(keyShares).values({ entryId: id, teamId, sharedBy: u.id }).run();
    });
    audit(req, 'keyring.shared', id, { teams: teamIds, before });
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

  // Keys teammates shared with you: name, whose, which team. Never the key.
  app.get('/api/keyring/shared', async (req) => {
    const u = requireUser(req);
    return { shared: sharedWith(hive, u.id).map((s) => ({ id: s.entry.id, provider: s.entry.provider, name: provider(s.entry.provider)?.name ?? s.entry.provider, mono: provider(s.entry.provider)?.mono ?? '?', label: s.entry.label, by: s.by, team: s.team, status: s.entry.status, model: s.entry.model })) };
  });

  app.put('/api/keyring/:id/secret', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, e } = own(req, id);
    requireStepUp(req);
    const { secret } = z.object({ secret: SecretStr }).parse(req.body);
    const def = provider(e.provider)!;
    if (def.auth === 'bridge') throw badRequest('no_key', 'Memberships have no key here.');
    // A locked key stays locked: the new one is sealed with your lock key, so this needs your keys unlocked.
    const wasLocked = !!e.vaultItemId && !!db.select({ l: vaultItems.locked }).from(vaultItems).where(eq(vaultItems.id, e.vaultItemId)).get()?.l;
    if (wasLocked && !unlockedKey(hive, req.session?.id, u.id)) throw new HttpError(423, 'locked', 'This key is locked with your passkey. Unlock your keys first.');
    const r = await checkKey(hive, { def, secret, baseUrl: baseOf(def, e.baseUrl) });
    if (!r.ok && r.reason === 'rejected') throw badRequest('key_rejected', r.detail);
    const vaultItemId = storeSecret(u.id, def, e.label, secret, wasLocked, req.session?.id);
    if (e.vaultItemId) db.delete(vaultItems).where(and(eq(vaultItems.id, e.vaultItemId), eq(vaultItems.userId, u.id))).run();
    db.update(keyringEntries).set({ vaultItemId, updatedAt: Date.now() }).where(eq(keyringEntries.id, id)).run();
    setStatus(id, r);
    modelCache.delete(id);
    audit(req, 'keyring.key_replaced', id);
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

  /** Routing order: the first healthy, allowed source is used first. */
  app.post('/api/keyring/order', async (req) => {
    const u = requireUser(req);
    const { ids } = z.object({ ids: z.array(z.string()).max(200) }).parse(req.body);
    const mine = new Set(db.select({ id: keyringEntries.id }).from(keyringEntries).where(eq(keyringEntries.userId, u.id)).all().map((r) => r.id));
    if (ids.length !== mine.size || ids.some((i) => !mine.has(i))) throw badRequest('bad_order', 'The list changed. Reload and try again.');
    db.transaction((tx) => ids.forEach((eid, i) => tx.update(keyringEntries).set({ position: i }).where(eq(keyringEntries.id, eid)).run()));
    return { ok: true };
  });

  app.post('/api/keyring/:id/check', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { e } = own(req, id);
    if (provider(e.provider)?.auth === 'bridge') return { entry: view(e) };
    setStatus(id, await checkKey(hive, targetFor(hive, e, req.session?.id)));
    await refreshEntry(hive, db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!, req.session?.id);
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

  app.get('/api/keyring/:id/models', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { e } = own(req, id);
    const mark = <M extends { id: string }>(list: M[]) => { const fresh = newModels(hive, e.provider); return list.map((m) => (fresh.has(m.id) ? { ...m, new: true } : m)); };
    const hit = modelCache.get(id);
    if (hit && Date.now() - hit.at < 10 * 60_000) return { models: mark(hit.models) };
    try {
      const models = await listModels(hive, targetFor(hive, e, req.session?.id));
      modelCache.set(id, { at: Date.now(), models });
      return { models: mark(models) };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, 'provider', (err as Error).message);
    }
  });

  app.delete('/api/keyring/:id', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { u, e } = own(req, id);
    db.transaction((tx) => {
      tx.delete(keyringEntries).where(eq(keyringEntries.id, id)).run();
      if (e.vaultItemId) tx.delete(vaultItems).where(and(eq(vaultItems.id, e.vaultItemId), eq(vaultItems.userId, u.id))).run();
    });
    modelCache.delete(id);
    audit(req, 'keyring.removed', id, { provider: e.provider, label: e.label });
    return { ok: true, note: e.provider === 'openrouter' ? 'Also delete the key on OpenRouter if you no longer need it: openrouter.ai/settings/keys' : undefined };
  });

  // ── OpenRouter: one-click connect (OAuth PKCE) with a cap and an expiry ──
  const EXPIRY = ['1-hour', '1-day', '7-days', '30-days', '90-days', '180-days', '1-year', 'never'] as const;
  app.post('/api/keyring/openrouter/start', async (req) => {
    const u = requireRole(req, 'member');
    const body = z.object({ label: z.string().trim().min(1).max(60).default('Main'), limitUsd: z.number().positive().max(999_999).multipleOf(0.01).optional(), expiration: z.enum(EXPIRY).default('90-days') }).parse(req.body);
    const verifier = token(32), state = token(18);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    db.insert(challenges).values({ id: `or_${state}`, kind: 'openrouter', userId: u.id, challenge: JSON.stringify({ verifier, label: body.label }), expiresAt: Date.now() + 15 * 60_000 }).run();
    const q = new URLSearchParams({ callback_url: `${config.origin}/keyring/openrouter`, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: `Hive · ${new URL(config.origin).host} · ${body.label}`.slice(0, 60), expiration: body.expiration });
    if (body.limitUsd) q.set('limit', body.limitUsd.toFixed(2));
    return { url: `https://openrouter.ai/auth?${q}` };
  });

  /** The browser comes back to /keyring/openrouter (a page, so the session cookie works) and posts the code here. */
  app.post('/api/keyring/openrouter/finish', async (req) => {
    const u = requireRole(req, 'member');
    const { code, state } = z.object({ code: z.string().min(4).max(400), state: z.string().min(8).max(100) }).parse(req.body);
    const row = db.select().from(challenges).where(eq(challenges.id, `or_${state}`)).get();
    if (row?.userId === u.id) db.delete(challenges).where(eq(challenges.id, row.id)).run(); // single use; others can't burn it
    if (!row || row.kind !== 'openrouter' || row.userId !== u.id || row.expiresAt < Date.now()) throw badRequest('expired', 'This OpenRouter link expired or belongs to another session. Start again.');
    const { verifier, label } = JSON.parse(row.challenge) as { verifier: string; label: string };
    let key: string;
    try { key = await openRouterExchange(hive, code, verifier); } catch (e) { throw new HttpError(502, 'openrouter', (e as Error).message); }
    const def = provider('openrouter')!, id = newId('k_');
    db.insert(keyringEntries).values({ id, userId: u.id, provider: def.id, label, vaultItemId: storeSecret(u.id, def, label, key), position: nextPosition(u.id), updatedAt: Date.now() }).run();
    setStatus(id, await checkKey(hive, { def, secret: key, baseUrl: def.baseUrl! }));
    await refreshEntry(hive, db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!);
    audit(req, 'keyring.added', id, { provider: 'openrouter', via: 'oauth' });
    return { entry: view(db.select().from(keyringEntries).where(eq(keyringEntries.id, id)).get()!) };
  });

}
