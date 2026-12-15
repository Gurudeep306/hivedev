import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, like, lt, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { auditLog, users } from '../db/schema.js';
import { requireRole, requireUser } from '../auth/session.js';
import { audit } from '../lib/audit.js';

const Query = z.object({
  /** Date range, as YYYY-MM-DD in UTC (from the start of `from` to the end of `to`). */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  action: z.string().max(60).optional(), actor: z.string().max(60).optional(), target: z.string().max(80).optional(),
  before: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(1000).default(100), format: z.enum(['json', 'csv']).default('json'),
});
const csvCell = (v: unknown) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };

export async function auditRoutes(app: FastifyInstance) {
  const { db } = app.hive;
  const select = (where: SQL | undefined, limit: number) => db.select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, target: auditLog.target, ip: auditLog.ip, detail: auditLog.detail, actorId: auditLog.actorId, actor: users.username })
    .from(auditLog).leftJoin(users, eq(users.id, auditLog.actorId)).where(where).orderBy(desc(auditLog.id)).limit(limit).all();

  app.get('/api/admin/audit', async (req, reply) => {
    requireRole(req, 'admin');
    const q = Query.parse(req.query);
    const conds: SQL[] = [];
    if (q.action) conds.push(like(auditLog.action, `${q.action.replace(/[%_]/g, '')}%`));
    if (q.actor) conds.push(eq(users.username, q.actor));
    if (q.target) conds.push(eq(auditLog.target, q.target));
    if (q.before) conds.push(lt(auditLog.id, q.before));
    if (q.from) conds.push(gte(auditLog.at, Date.parse(`${q.from}T00:00:00Z`)));
    if (q.to) conds.push(lt(auditLog.at, Date.parse(`${q.to}T00:00:00Z`) + 864e5));
    const rows = select(conds.length ? and(...conds) : undefined, q.limit);
    if (q.format === 'csv') {
      audit(req, 'audit.exported', null, { rows: rows.length });
      const head = 'id,time,actor,action,target,ip,detail';
      const body = rows.map((r) => [r.id, new Date(r.at).toISOString(), r.actor ?? r.actorId ?? '', r.action, r.target, r.ip, r.detail].map(csvCell).join(','));
      return reply.type('text/csv').header('Content-Disposition', 'attachment; filename="hive-audit.csv"').send([head, ...body].join('\n') + '\n');
    }
    return { entries: rows, next: rows.length === q.limit ? rows.at(-1)!.id : null };
  });

  /** Your own activity (sign-ins, keys, devices). */
  app.get('/api/audit/me', async (req) => {
    const u = requireUser(req);
    const q = Query.parse(req.query);
    return { entries: select(and(eq(auditLog.actorId, u.id), q.before ? lt(auditLog.id, q.before) : undefined), Math.min(q.limit, 200)) };
  });
}
