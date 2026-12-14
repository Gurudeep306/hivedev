import { sql } from 'drizzle-orm';
import { blob, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
  /** IANA zone for resets and schedules; null means "use the browser's". */
  timeZone: text('time_zone'),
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
  kind: text('kind', { enum: ['register', 'login', 'stepup', 'openrouter', 'lock', 'bridge'] }).notNull(),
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
  /** Locked items are sealed with the owner's lock key, which only a passkey (WebAuthn PRF) can open. */
  locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('vault_user').on(t.userId)]);

/** A user's lock key, wrapped once per enrolled passkey with a key derived from that passkey's PRF output. Never stored unwrapped. */
export const lockKeys = sqliteTable('lock_keys', {
  passkeyId: text('passkey_id').primaryKey().references(() => passkeys.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  salt: blob('salt', { mode: 'buffer' }).notNull(),
  wrapped: blob('wrapped', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
}, (t) => [index('lock_user').on(t.userId)]);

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

// ── Phase 3: accounts and Fuel ──

/** A source of AI work a person owns: a key, an OpenRouter connection, or a membership used through their Bridge. */
export const keyringEntries = sqliteTable('keyring_entries', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(), // catalog id
  label: text('label').notNull(),
  /** The secret lives in the owner's vault; null for memberships (logins stay on the Bridge). */
  vaultItemId: text('vault_item_id').references(() => vaultItems.id, { onDelete: 'set null' }),
  baseUrl: text('base_url'), // only for "custom OpenAI-compatible"
  plan: text('plan'), // membership plan name, e.g. "Max 5x"
  position: integer('position').notNull().default(0),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  /** Hive's own caps, on top of the provider's. */
  monthlyCapUsd: real('monthly_cap_usd'),
  dailyRequestCap: integer('daily_request_cap'),
  /** OpenRouter: paid models allowed (spends credits). Off by default: free models only. */
  allowPaidModels: integer('allow_paid_models', { mode: 'boolean' }).notNull().default(false),
  status: text('status', { enum: ['ok', 'failing', 'unknown', 'waiting'] }).notNull().default('unknown'),
  statusDetail: text('status_detail'),
  checkedAt: integer('checked_at'),
  expiresAt: integer('expires_at'),
  createdAt: createdAt(),
  updatedAt: integer('updated_at').notNull().default(now),
}, (t) => [index('keyring_user').on(t.userId, t.position)]);

/** One reading of one meter (e.g. "credits this month", "free requests today"). Latest per meter is what Fuel shows. */
export const fuelReadings = sqliteTable('fuel_readings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  entryId: text('entry_id').notNull().references(() => keyringEntries.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull(),
  at: integer('at').notNull().default(now),
  meter: text('meter').notNull(),
  label: text('label').notNull(),
  used: real('used').notNull(),
  limit: real('limit'),
  unit: text('unit', { enum: ['usd', 'requests', 'tokens', 'percent'] }).notNull(),
  resetsAt: integer('resets_at'),
  /** exact = the provider reported it; otherwise Hive counted it ("~"). */
  exact: integer('exact', { mode: 'boolean' }).notNull(),
  source: text('source', { enum: ['api', 'headers', 'count', 'bridge'] }).notNull(),
}, (t) => [index('fuel_entry_meter').on(t.entryId, t.meter, t.at), index('fuel_user').on(t.userId, t.at)]);

/** Every model request, forever (§14). Costs in USD as the provider reports them; null when unknown. */
export const ledger = sqliteTable('ledger', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  at: integer('at').notNull().default(now),
  userId: text('user_id').notNull(),
  entryId: text('entry_id'),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  purpose: text('purpose').notNull(), // try | run | summary | check
  projectId: text('project_id'),
  runId: text('run_id'),
  tokensIn: integer('tokens_in').notNull().default(0),
  tokensOut: integer('tokens_out').notNull().default(0),
  tokensCached: integer('tokens_cached').notNull().default(0),
  costUsd: real('cost_usd'),
  costEstimated: integer('cost_estimated', { mode: 'boolean' }).notNull().default(false),
  status: text('status', { enum: ['ok', 'error', 'rate_limited', 'blocked'] }).notNull(),
  httpStatus: integer('http_status'),
  latencyMs: integer('latency_ms'),
  note: text('note'),
}, (t) => [index('ledger_user_at').on(t.userId, t.at), index('ledger_entry_at').on(t.entryId, t.at)]);

/** A meter crossing 50/80/100%, once per reset period. */
export const fuelAlerts = sqliteTable('fuel_alerts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id').notNull(),
  entryId: text('entry_id').notNull().references(() => keyringEntries.id, { onDelete: 'cascade' }),
  meter: text('meter').notNull(),
  threshold: integer('threshold').notNull(),
  period: text('period').notNull(),
  at: integer('at').notNull().default(now),
  readAt: integer('read_at'),
}, (t) => [uniqueIndex('alert_once').on(t.entryId, t.meter, t.threshold, t.period), index('alert_user').on(t.userId, t.at)]);

/** A person's Bridge: a machine that dials out to Hive and runs their own agents. Paths and logins stay on the machine. */
export const bridges = sqliteTable('bridges', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  os: text('os').notNull(),
  version: text('version').notNull(),
  /** sha256 of the Bridge token; the token itself lives only on the machine. */
  tokenHash: text('token_hash').notNull().unique(),
  lastSeenAt: integer('last_seen_at'),
  revokedAt: integer('revoked_at'),
  createdAt: createdAt(),
}, (t) => [index('bridge_user').on(t.userId)]);

export const bridgeAgents = sqliteTable('bridge_agents', {
  bridgeId: text('bridge_id').notNull().references(() => bridges.id, { onDelete: 'cascade' }),
  agentId: text('agent_id').notNull(),
  name: text('name').notNull(),
  version: text('version'),
  installed: integer('installed', { mode: 'boolean' }).notNull().default(false),
  signedIn: text('signed_in', { enum: ['yes', 'no', 'unknown'] }).notNull().default('unknown'),
  detail: text('detail'),
  capabilities: text('capabilities', { mode: 'json' }).$type<Record<string, unknown>>(),
  checkedAt: integer('checked_at').notNull(),
}, (t) => [primaryKey({ columns: [t.bridgeId, t.agentId] })]);

/** Folders a Bridge allows, by id and label only. The path never leaves the machine. */
export const bridgeFolders = sqliteTable('bridge_folders', {
  bridgeId: text('bridge_id').notNull().references(() => bridges.id, { onDelete: 'cascade' }),
  folderId: text('folder_id').notNull(),
  label: text('label').notNull(),
}, (t) => [primaryKey({ columns: [t.bridgeId, t.folderId] })]);

/** Master exam results per agent version, scored by checks on the Bridge, not by a model. */
export const examResults = sqliteTable('exam_results', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  bridgeId: text('bridge_id').references(() => bridges.id, { onDelete: 'set null' }),
  agentId: text('agent_id').notNull(),
  version: text('version'),
  score: real('score').notNull(),
  passed: integer('passed', { mode: 'boolean' }).notNull(),
  tasks: text('tasks', { mode: 'json' }).$type<{ id: string; ok: boolean; note?: string }[]>().notNull(),
  at: integer('at').notNull(),
}, (t) => [index('exam_agent').on(t.userId, t.agentId)]);
