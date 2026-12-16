// Teams inside one Hive: an address (slug), members with a team role, and ways in (join code, Google domain).
import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Hive } from '../app.js';
import { teamMembers, teams, type TeamRole } from '../db/schema.js';
import { deriveKey, open, seal } from '../lib/crypto.js';
import { badRequest } from '../lib/errors.js';
import { sha256 } from '../lib/ids.js';
import { PUBLIC_MAIL } from './google.js';

export const Slug = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, 'Use 1–32 letters, numbers or dashes.');
export const TeamName = z.string().trim().min(2, 'Enter a team name.').max(60);
export const Domain = z.string().trim().toLowerCase().regex(/^(?=.{3,120}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, 'Enter a domain like acme.com.')
  .refine((d) => !PUBLIC_MAIL.has(d), 'That’s a free mail service, so anyone could join. Use your company’s own domain.');
/** Addresses Hive uses itself, so a team can't take them. */
export const RESERVED = new Set(['new', 'join', 'code', 'lookup', 'admin', 'api', 'settings', 'teams', 'hive', 'owner', 'www', 'help', 'support']);

const ALPHA = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no I, L, O, U, 0, 1
const AAD = 'team-code';
export const normJoin = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
export function newJoinCode() {
  const raw = Array.from({ length: 8 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}
export const sealCode = (hive: Pick<Hive, 'instanceKey'>, code: string) => ({
  joinCodeHash: sha256(normJoin(code)), joinCodeSealed: seal(deriveKey(hive.instanceKey, AAD), Buffer.from(code), AAD).toString('base64'),
});
export const openCode = (hive: Pick<Hive, 'instanceKey'>, sealed: string | null) =>
  sealed ? open(deriveKey(hive.instanceKey, AAD), Buffer.from(sealed, 'base64'), AAD).toString('utf8') : null;

export const teamBySlug = (hive: Pick<Hive, 'db'>, slug: string) => hive.db.select().from(teams).where(eq(teams.slug, slug.toLowerCase())).get();
export const teamByCode = (hive: Pick<Hive, 'db'>, code: string) => {
  const n = normJoin(code);
  return n.length === 8 ? hive.db.select().from(teams).where(eq(teams.joinCodeHash, sha256(n))).get() : undefined;
};
export const membership = (hive: Pick<Hive, 'db'>, teamId: string, userId: string) =>
  hive.db.select().from(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId))).get();

/** Adds someone to a team (no-op if they're in it already). Returns true when they were added. */
export function addMember(hive: Pick<Hive, 'db'>, teamId: string, userId: string, role: TeamRole, via: string) {
  if (membership(hive, teamId, userId)) return false;
  hive.db.insert(teamMembers).values({ teamId, userId, role, joinedVia: via }).run();
  return true;
}

export const TEAM_RANK: Record<TeamRole, number> = { member: 0, admin: 1, owner: 2 };

export function checkSlug(hive: Pick<Hive, 'db'>, slug: string) {
  if (RESERVED.has(slug)) throw badRequest('slug_taken', 'That address is taken. Try another.');
  if (teamBySlug(hive, slug)) throw badRequest('slug_taken', 'That address is taken. Try another.');
}

/** True when a Google account may join this team by its domain: a verified email at exactly that domain. */
export const domainMatches = (domain: string | null, g: { email: string | null; emailVerified: boolean; hd: string | null }) =>
  !!domain && !!g.email && g.emailVerified && g.email.endsWith(`@${domain}`) && (g.hd === null || g.hd === domain);
