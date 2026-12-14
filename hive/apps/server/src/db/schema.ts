import { sql } from 'drizzle-orm';
import { blob, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = sql`(unixepoch('subsec') * 1000)`;
const createdAt = () => integer('created_at').notNull().default(now);

export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull(),
  displayName: text('display_name').notNull(),
  email: text('email'),
  role: text('role', { enum: ROLES }).notNull(),
  passwordHash: text('password_hash'),
  /** Passkey user handle (random, not the user id). */
  webauthnId: text('webauthn_id').notNull(),
  theme: text('theme', { enum: ['dark', 'light', 'system'] }).notNull().default('system'),
  createdAt: createdAt(),
  disabledAt: integer('disabled_at'),
}, (t) => [uniqueIndex('users_username').on(t.username), uniqueIndex('users_webauthn').on(t.webauthnId)]);

export const passkeys = sqliteTable('passkeys', {
  id: text('id').primaryKey(), // credential id, base64url
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  publicKey: blob('public_key', { mode: 'buffer' }).notNull(),
  counter: integer('counter').notNull().default(0),
  transports: text('transports', { mode: 'json' }).$type<string[]>(),
  deviceType: text('device_type'),
  backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
  name: text('name').notNull(),
  createdAt: createdAt(),
  lastUsedAt: integer('last_used_at'),
}, (t) => [index('passkeys_user').on(t.userId)]);

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(), // sha256 of the cookie token
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  lastSeenAt: integer('last_seen_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  stepUpAt: integer('step_up_at'),
  method: text('method').notNull(), // passkey | password | recovery | invite | setup
  userAgent: text('user_agent'),
  ip: text('ip'),
}, (t) => [index('sessions_user').on(t.userId)]);

export const recoveryCodes = sqliteTable('recovery_codes', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  usedAt: integer('used_at'),
  createdAt: createdAt(),
}, (t) => [index('recovery_user').on(t.userId)]);

export const invites = sqliteTable('invites', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  role: text('role', { enum: ROLES }).notNull(),
  note: text('note'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: createdAt(),
  expiresAt: integer('expires_at').notNull(),
  usedBy: text('used_by').references(() => users.id),
  usedAt: integer('used_at'),
  revokedAt: integer('revoked_at'),
}, (t) => [uniqueIndex('invites_token').on(t.tokenHash)]);

/** Short-lived WebAuthn challenges, bound to a session or a pending sign-in. */
export const challenges = sqliteTable('challenges', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['register', 'login', 'stepup'] }).notNull(),
  userId: text('user_id'),
  challenge: text('challenge').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

/** Each user's data key, wrapped by the instance key. */
export const userKeys = sqliteTable('user_keys', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  wrapped: blob('wrapped', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
});

export const vaultItems = sqliteTable('vault_items', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull(), // api-key | token | note
  hint: text('hint'), // last 4 characters, shown in lists
  sealed: blob('sealed', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('vault_user').on(t.userId)]);

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: integer('at').notNull().default(now),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  target: text('target'),
  ip: text('ip'),
  detail: text('detail', { mode: 'json' }).$type<Record<string, unknown>>(),
}, (t) => [index('audit_at').on(t.at), index('audit_action').on(t.action)]);

/** Live events. userId null means "every admin"; replayed through SSE Last-Event-ID. */
export const events = sqliteTable('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: integer('at').notNull().default(now),
  userId: text('user_id'),
  audience: text('audience', { enum: ['user', 'admins', 'all'] }).notNull(),
  type: text('type').notNull(),
  data: text('data', { mode: 'json' }).$type<unknown>(),
}, (t) => [index('events_at').on(t.at)]);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: integer('updated_at').notNull().default(now),
});

export const backups = sqliteTable('backups', {
  id: text('id').primaryKey(),
  at: integer('at').notNull(),
  file: text('file').notNull(),
  bytes: integer('bytes').notNull(),
  sha256: text('sha256').notNull(),
  kind: text('kind', { enum: ['nightly', 'manual'] }).notNull(),
  verifiedAt: integer('verified_at'),
});
