import type { FastifyRequest } from 'fastify';
import { auditLog } from '../db/schema.js';

/** Writes one audit row. Never put secrets in `detail`. */
export function audit(req: FastifyRequest, action: string, target?: string | null, detail?: Record<string, unknown>, actorId?: string | null) {
  const { db, bus } = req.server.hive;
  const row = db.insert(auditLog).values({ actorId: actorId ?? req.user?.id ?? null, action, target: target ?? null, ip: req.ip, detail: detail ?? null }).returning().get();
  bus.publish('audit', { id: row.id, action, target: row.target, actorId: row.actorId, at: row.at }, 'admins');
}

/** An audit row for something done without a request: Scout acting for someone, a scheduled job. */
export function auditAs(hive: { db: import('../db/index.js').DB; bus: { publish: (t: string, d: unknown, s: 'admins') => void } }, actorId: string | null, action: string, target?: string | null, detail?: Record<string, unknown>) {
  const row = hive.db.insert(auditLog).values({ actorId, action, target: target ?? null, ip: null, detail: detail ?? null }).returning().get();
  hive.bus.publish('audit', { id: row.id, action, target: row.target, actorId: row.actorId, at: row.at }, 'admins');
}
