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
  /** Signed up while sign-up needs approval; can't sign in until an admin approves (disabledAt is set too). */
  pendingAt: integer('pending_at'),
  /** Banned by an admin: disabled, with a reason; the same email or linked account can't sign up again. */
  bannedAt: integer('banned_at'),
  banReason: text('ban_reason'),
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
  /** The site name (WebAuthn RP ID) the passkey was made for. A passkey works only there. */
  rpId: text('rp_id'),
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
  kind: text('kind', { enum: ['register', 'login', 'stepup', 'openrouter', 'lock', 'bridge', 'google', 'github'] }).notNull(),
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
  /** The model Hive uses when this source leads a run or reviews one. */
  model: text('model'),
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
  /** Who asked: the same as userId, or a team member using a key shared with their team. */
  byUserId: text('by_user_id'),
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

/** Plan accounts on a Bridge (Claude Code, Codex, Antigravity), as the Bridge reports them. Never a login. */
export const bridgePlans = sqliteTable('bridge_plans', {
  bridgeId: text('bridge_id').notNull().references(() => bridges.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  cli: text('cli', { enum: ['claude', 'codex', 'antigravity'] }).notNull(),
  label: text('label').notNull(),
  version: text('version'),
  installed: integer('installed', { mode: 'boolean' }).notNull().default(false),
  signedIn: text('signed_in', { enum: ['yes', 'no', 'unknown'] }).notNull().default('unknown'),
  detail: text('detail'),
  /** The plan's usage windows as its program last reported them (JSON PlanLimit[]), and when. */
  limits: text('limits', { mode: 'json' }).$type<{ label: string; usedPct: number | null; resetsAt: number | null; status: 'ok' | 'warn' | 'hit' }[]>().notNull().default([]),
  limitsAt: integer('limits_at'),
  checkedAt: integer('checked_at').notNull(),
}, (t) => [primaryKey({ columns: [t.bridgeId, t.accountId] })]);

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

// ── Phase 5: pipeline ──────────────────────────────────────────────────────────

export type ProjectRules = {
  allowedProviders: string[];
  ciRequired: boolean;
  coverageFloor: number | null;
  merge: { mode: 'hold' } | { mode: 'auto'; maxLines: number };
  healthUrl: string | null;
  maxWorkers: number;
  mergeMethod: 'squash' | 'merge' | 'rebase';
};

/** A GitHub repository plus its rules. Each member points at their own clone through their own Bridge. */
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  repo: text('repo').notNull(),
  installationId: integer('installation_id').notNull(),
  defaultBranch: text('default_branch').notNull(),
  rules: text('rules', { mode: 'json' }).$type<ProjectRules>().notNull(),
  sealedAt: integer('sealed_at'),
  createdAt: createdAt(),
});

export const projectMembers = sqliteTable('project_members', {
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['owner', 'member', 'viewer'] }).notNull(),
  /** This member's own clone: a folder on their own Bridge. */
  bridgeId: text('bridge_id').references(() => bridges.id, { onDelete: 'set null' }),
  folderId: text('folder_id'),
  addedAt: integer('added_at').notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId] })]);

export const decisions = sqliteTable('decisions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  runId: text('run_id'),
  vetoedBy: text('vetoed_by'),
  vetoedAt: integer('vetoed_at'),
  vetoReason: text('veto_reason'),
  at: integer('at').notNull(),
}, (t) => [uniqueIndex('decision_no').on(t.projectId, t.number)]);

export const dossierEntries = sqliteTable('dossier_entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  text: text('text').notNull(),
  runId: text('run_id'),
  userId: text('user_id'),
  at: integer('at').notNull(),
}, (t) => [index('dossier_project').on(t.projectId, t.at)]);

export type Ownership = { owns: string[]; mayEdit: string[]; readOnly: string[] };
export type WorkOrderBody = {
  goal: string;
  acceptance: string[];
  risks: string[];
  master: { bridgeId: string; agentId: string } | null;
  workers: { agentId: string; task: string; ownership: Ownership }[];
  budget: { maxTurns: number; maxMinutes: number; maxPaidInr: number };
  allowedProviders: string[];
};

export const workOrders = sqliteTable('work_orders', {
  id: text('id').notNull(),
  version: integer('version').notNull(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  body: text('body', { mode: 'json' }).$type<WorkOrderBody>().notNull(),
  hash: text('hash').notNull(),
  createdAt: createdAt(),
  signedBy: text('signed_by'),
  signedAt: integer('signed_at'),
  playbookId: text('playbook_id'),
}, (t) => [primaryKey({ columns: [t.id, t.version] }), index('wo_project').on(t.projectId)]);

export type PlaybookVar = { name: string; pattern?: string; values?: string[] };
export type Schedule = { every: 'day' | 'weekdays' | 'week'; at: string; day?: number; tz: string };

export const playbooks = sqliteTable('playbooks', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  template: text('template', { mode: 'json' }).$type<WorkOrderBody & { title: string }>().notNull(),
  variables: text('variables', { mode: 'json' }).$type<PlaybookVar[]>().notNull(),
  schedule: text('schedule', { mode: 'json' }).$type<Schedule | null>(),
  scheduleVars: text('schedule_vars', { mode: 'json' }).$type<Record<string, string>>(),
  hash: text('hash').notNull(),
  signedAt: integer('signed_at'),
  nextRunAt: integer('next_run_at'),
  lastRunId: text('last_run_id'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: createdAt(),
});

export const RUN_STAGES = ['plan', 'build', 'integrate', 'evidence', 'push', 'ci', 'guard', 'review', 'pr', 'merge', 'deploy', 'done'] as const;
export type RunStage = (typeof RUN_STAGES)[number];
export type RunState = 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';

export const runs = sqliteTable('runs', {
  id: text('id').primaryKey(),
  workOrderId: text('work_order_id').notNull(),
  version: integer('version').notNull(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['work', 'revert'] }).notNull().default('work'),
  title: text('title').notNull(),
  stage: text('stage').$type<RunStage>().notNull(),
  state: text('state').$type<RunState>().notNull(),
  /** Why it waits or stopped, in plain words. */
  note: text('note'),
  bridgeId: text('bridge_id'),
  folderId: text('folder_id'),
  masterAgent: text('master_agent'),
  branch: text('branch').notNull(),
  baseSha: text('base_sha'),
  headSha: text('head_sha'),
  prNumber: integer('pr_number'),
  mergeSha: text('merge_sha'),
  /** Stage-specific memory (session ids, attempts, timers) so a restart resumes. */
  memo: text('memo', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  turns: integer('turns').notNull().default(0),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('run_user').on(t.userId, t.startedAt), index('run_project').on(t.projectId)]);

export const runSteps = sqliteTable('run_steps', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: text('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  status: text('status', { enum: ['running', 'ok', 'failed', 'waiting', 'skipped'] }).notNull(),
  title: text('title').notNull(),
  detail: text('detail', { mode: 'json' }).$type<Record<string, unknown>>(),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
}, (t) => [index('step_run').on(t.runId)]);

/** The live stream (agent messages, tool calls, plan). Kept 30 days; the steps keep the summary. */
export const runEvents = sqliteTable('run_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: text('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  at: integer('at').notNull(),
}, (t) => [index('event_run').on(t.runId, t.id)]);

export const evidence = sqliteTable('evidence', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: text('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  at: integer('at').notNull(),
}, (t) => [index('evidence_run').on(t.runId)]);

export const receipts = sqliteTable('receipts', {
  runId: text('run_id').primaryKey().references(() => runs.id, { onDelete: 'cascade' }),
  body: text('body', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  at: integer('at').notNull(),
});

export type InboxOption = { id: string; label: string; tone?: 'primary' | 'danger' };
export const inboxItems = sqliteTable('inbox_items', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  runId: text('run_id'),
  projectId: text('project_id'),
  kind: text('kind', { enum: ['notify', 'question', 'review'] }).notNull(),
  /** What the answer goes to (permission, guard, merge, ci, offline, budget, deploy, …). */
  topic: text('topic').notNull(),
  title: text('title').notNull(),
  body: text('body'),
  options: text('options', { mode: 'json' }).$type<InboxOption[]>().notNull(),
  ref: text('ref', { mode: 'json' }).$type<Record<string, unknown>>(),
  state: text('state', { enum: ['open', 'answered', 'cancelled', 'read'] }).notNull(),
  answer: text('answer'),
  note: text('note'),
  answeredBy: text('answered_by'),
  answeredAt: integer('answered_at'),
  expiresAt: integer('expires_at'),
  at: integer('at').notNull(),
}, (t) => [index('inbox_user').on(t.userId, t.state, t.at)]);

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  label: text('label').notNull(),
  createdAt: createdAt(),
  lastOkAt: integer('last_ok_at'),
  failures: integer('failures').notNull().default(0),
});

/** Your conversation with Scout, the agent that runs the hive for you. */
export const scoutMessages = sqliteTable('scout_messages', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** 'you' wrote it; 'scout' answered; 'step' is a progress line from a run Scout started. */
  role: text('role', { enum: ['you', 'scout', 'step'] }).notNull(),
  text: text('text').notNull(),
  /** Links and choices: the run or project it's about, buttons to press, the request waiting on a choice. */
  ref: text('ref', { mode: 'json' }).$type<ScoutRef>(),
  at: integer('at').notNull(),
}, (t) => [index('scout_user_at').on(t.userId, t.at)]);
export type ScoutRef = { runId?: string; projectId?: string; workOrderId?: string; playbookId?: string; choices?: { id: string; label: string }[]; pending?: string; tone?: 'done' | 'need' | 'fail' | 'work' };

/** What Scout did for you after you said OK (a chat, a Team up, a project), so you can see it and undo it. */
export const scoutActions = sqliteTable('scout_actions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['chat', 'teamup', 'build'] }).notNull(),
  label: text('label').notNull(),
  /** The chat or project it made. */
  targetId: text('target_id').notNull(),
  link: text('link').notNull(),
  undoneAt: integer('undone_at'),
  at: integer('at').notNull(),
}, (t) => [index('scout_actions_user_at').on(t.userId, t.at)]);

/** Chat: plain conversations with any AI. What a reply makes (slides, a document, a chart…) lives in its text as fenced blocks. */
export const chats = sqliteTable('chats', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  /** A folder name in the sidebar, or null. */
  folder: text('folder'),
  /** Set while the chat is shared: anyone with /s/<token> can read it. */
  shareToken: text('share_token').unique(),
  /** When the share link stops working, or null for never. */
  shareExpiresAt: integer('share_expires_at'),
  /** A password the reader must type (hashed), or null for none. */
  sharePassHash: text('share_pass_hash'),
  createdAt: createdAt(),
  updatedAt: integer('updated_at').notNull().default(now),
}, (t) => [index('chats_user_updated').on(t.userId, t.updatedAt)]);

export const chatMessages = sqliteTable('chat_messages', {
  id: text('id').primaryKey(),
  chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['user', 'assistant'] }).notNull(),
  text: text('text').notNull(),
  /** Who answered: the source's name and the model, and a note when Auto moved on from a source that was out. */
  meta: text('meta', { mode: 'json' }).$type<ChatMeta>(),
  at: integer('at').notNull(),
}, (t) => [index('chat_messages_chat_at').on(t.chatId, t.at)]);

/** Prompt library: prompts anyone in this Hive can publish and use. Admins can hide one; its author still sees it. */
export const prompts = sqliteTable('prompts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  text: text('text').notNull(),
  tag: text('tag'),
  uses: integer('uses').notNull().default(0),
  hiddenAt: integer('hidden_at'),
  hiddenBy: text('hidden_by'),
  createdAt: createdAt(),
}, (t) => [index('prompts_created').on(t.createdAt)]);

/** Scheduled asks: a question Hive asks for you daily or weekly; the answer lands in a chat, the Inbox and a push. */
export const scheduledAsks = sqliteTable('scheduled_asks', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** The chat answers go to; made on the first run. */
  chatId: text('chat_id').references(() => chats.id, { onDelete: 'set null' }),
  text: text('text').notNull(),
  every: text('every', { enum: ['daily', 'weekly'] }).notNull(),
  /** Minutes after midnight in your time zone. */
  minute: integer('minute').notNull(),
  /** 0 = Sunday, for weekly asks. */
  weekday: integer('weekday'),
  source: text('source').notNull().default('auto'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  nextAt: integer('next_at').notNull(),
  lastAt: integer('last_at'),
  lastOk: integer('last_ok', { mode: 'boolean' }),
  createdAt: createdAt(),
}, (t) => [index('scheduled_asks_next').on(t.enabled, t.nextAt), index('scheduled_asks_user').on(t.userId)]);

/** Branches: the rest of a chat from one point on, set aside when you edited a message or asked again there.
 *  `anchor` is the message just before the fork ('' for the very start); switching puts one back and sets the other aside. */
export const chatBranches = sqliteTable('chat_branches', {
  id: text('id').primaryKey(),
  chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  anchor: text('anchor').notNull(),
  messages: text('messages', { mode: 'json' }).notNull().$type<{ id: string; role: 'user' | 'assistant'; text: string; meta: ChatMeta | null; at: number }[]>(),
  at: integer('at').notNull(),
}, (t) => [index('chat_branches_chat').on(t.chatId, t.anchor)]);

/** Pictures added to a chat. Stored once (small JPEG/PNG/WebP, up to 5 MB) and shown only to the chat's owner. */
export const chatFiles = sqliteTable('chat_files', {
  id: text('id').primaryKey(),
  chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  data: blob('data', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
}, (t) => [index('chat_files_chat').on(t.chatId)]);
/** Long documents in a chat (up to ~500 pages), cut into parts that are searched for each question (chat/docs.ts). */
export const chatDocs = sqliteTable('chat_docs', {
  id: text('id').primaryKey(),
  chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  pages: integer('pages'),
  chars: integer('chars').notNull(),
  parts: text('parts', { mode: 'json' }).notNull().$type<{ p: string; t: string }[]>(),
  createdAt: createdAt(),
}, (t) => [index('chat_docs_chat').on(t.chatId)]);
export type ChatMeta = { source?: string; model?: string; entryId?: string | null; note?: string; error?: boolean; tool?: string; files?: string[]; web?: boolean; sources?: { title: string; url: string; quote?: string }[];
  /** Research mode: how deep the web research went. */
  research?: 'quick' | 'standard' | 'deep'; searchNote?: string; memory?: string[];
  /** Ask-all: every AI's answer as a vote card; `picked` is the winner you chose. */
  edited?: boolean;
  mode?: 'all' | 'swarm' | 'teamup'; candidates?: { source: string; model: string; text: string; ok: boolean }[]; picked?: number;
  /** Second opinion: another AI checked a fact, code or maths answer. */
  check?: { source: string; agree: boolean; note?: string };
  /** Swarm: the parts the bees wrote, and who wrote each. */
  swarm?: { title: string; source?: string; state: 'done' | 'fail' }[];
  /** Team up: the job (team_ups row) that made this answer, for "How it was made". */
  teamup?: string;
  /** Study mode: the tutor teaches one step at a time; `progress` is where this reply left the topic. */
  study?: boolean; progress?: { topic: string; step: number; of: number };
  /** Pictures added to this message (ids in chat_files). */
  images?: { id: string; name: string }[];
  /** Set when the AI that answered can't see pictures, so it only got their names. */
  blind?: boolean;
  /** Links in the question that were read (web pages, YouTube transcripts). */
  links?: { url: string; ok: boolean; kind: 'page' | 'video'; title?: string; note?: string }[];
  /** The AI's own reasoning as its provider sent it, and how long it thought (ms). Only when the AI sent some. */
  thinking?: { text: string; ms: number };
  /** The real steps taken for this answer, in order, each with how long it took (ms). */
  steps?: { k: 'plan' | 'search' | 'read' | 'docs' | 'memory' | 'skill' | 'skip' | 'ask' | 'think' | 'check' | 'remember' | 'wake'; label: string; ms?: number }[]; };

/** Living catalogs: providers, models and extensions read from public registries, refreshed daily. */
export const catalogs = sqliteTable('catalogs', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<unknown>(),
  count: integer('count').notNull().default(0),
  added: text('added', { mode: 'json' }).$type<string[]>(),
  /** When each id was first seen (0 = it was there on the first fetch), to mark what is new this week. */
  seen: text('seen', { mode: 'json' }).$type<Record<string, number>>(),
  fetchedAt: integer('fetched_at'),
  checkedAt: integer('checked_at').notNull().default(now),
  error: text('error'),
});

/** Extensions (MCP servers) an admin installed for this Hive. Secrets they need live in the vault. */
export const extensions = sqliteTable('extensions', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  title: text('title').notNull(),
  version: text('version').notNull(),
  spec: text('spec', { mode: 'json' }).$type<ExtensionSpec>().notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  vaultItemId: text('vault_item_id'),
  addedBy: text('added_by').notNull(),
  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now),
});
export type ExtensionSpec =
  | { kind: 'remote'; url: string; transport: 'streamable-http' | 'sse'; headers: { name: string; secret: boolean }[] }
  | { kind: 'package'; registryType: 'npm' | 'pypi' | 'oci'; identifier: string; version: string; env: { name: string; secret: boolean; required: boolean; description?: string }[] };

/** Outside accounts a person signs in with (today: Google). One outside account belongs to one Hive account. */
export const userIdentities = sqliteTable('user_identities', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider', { enum: ['google', 'github'] }).notNull(),
  subject: text('subject').notNull(),
  email: text('email'),
  createdAt: createdAt(),
  lastUsedAt: integer('last_used_at'),
}, (t) => [uniqueIndex('identities_subject').on(t.provider, t.subject), index('identities_user').on(t.userId)]);

export const TEAM_ROLES = ['owner', 'admin', 'member'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/** A team inside this Hive: its own address, members and ways in. */
export const teams = sqliteTable('teams', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  /** Verified Google accounts at this domain may join from the team sign-in. Only Hive admins set it. */
  googleDomain: text('google_domain'),
  /** Hash of the current join code; null when joining by code is off. */
  joinCodeHash: text('join_code_hash'),
  /** The code itself, sealed, so team admins can show it again. */
  joinCodeSealed: text('join_code_sealed'),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('teams_slug').on(t.slug), index('teams_code').on(t.joinCodeHash)]);

export const teamMembers = sqliteTable('team_members', {
  teamId: text('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role', { enum: TEAM_ROLES }).notNull(),
  joinedVia: text('joined_via').notNull(), // created | code | google | added
  joinedAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index('team_members_user').on(t.userId)]);

/** Team pool: a key its owner shares with a team. Members' requests run on it; its caps and the ₹0 guard are the owner's. */
export const keyShares = sqliteTable('key_shares', {
  entryId: text('entry_id').notNull().references(() => keyringEntries.id, { onDelete: 'cascade' }),
  teamId: text('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  sharedBy: text('shared_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.entryId, t.teamId] }), index('key_shares_team').on(t.teamId)]);

/** Tools (MCP servers), skills and plugins a person installed; userId null means an admin installed it for everyone. */
export const extensionInstalls = sqliteTable('extension_installs', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['tool', 'skill', 'plugin'] }).notNull(),
  /** The catalog id: registry name, skill id, or marketplace/plugin. */
  ref: text('ref').notNull(),
  title: text('title').notNull(),
  /** Pinned version (registry version, or the content hash for skills and plugins). */
  version: text('version').notNull(),
  spec: text('spec', { mode: 'json' }).$type<InstallSpec>().notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  autoUpdate: integer('auto_update', { mode: 'boolean' }).notNull().default(true),
  /** A newer version that changes how it runs or needs new keys: waits for you. */
  updateTo: text('update_to'),
  createdBy: text('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: integer('updated_at').notNull().default(now),
}, (t) => [index('ext_installs_user').on(t.userId), index('ext_installs_ref').on(t.kind, t.ref)]);

/** Extensions an admin blocked: they can't be installed and are left out of every session. */
export const extensionBlocks = sqliteTable('extension_blocks', {
  kind: text('kind', { enum: ['tool', 'skill', 'plugin'] }).notNull(),
  ref: text('ref').notNull(),
  reason: text('reason'),
  blockedBy: text('blocked_by').notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.kind, t.ref] })]);

/** The tool list a person approved for one server of an install, as a hash. A different hash means "ask again". */
export const extensionApprovals = sqliteTable('extension_approvals', {
  installId: text('install_id').notNull().references(() => extensionInstalls.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  server: text('server').notNull(),
  hash: text('hash').notNull(),
  tools: text('tools', { mode: 'json' }).$type<{ name: string; description: string }[]>().notNull(),
  approvedAt: integer('approved_at'),
  /** Set when a session saw different tools than the approved ones. */
  changedAt: integer('changed_at'),
  seenHash: text('seen_hash'),
}, (t) => [primaryKey({ columns: [t.installId, t.userId, t.server] })]);

export type McpEnv = { name: string; secret: boolean; required: boolean; description?: string };
/** One MCP server, ready to hand to an agent: run on the Bridge (stdio) or reached online (remote). */
export type McpServerSpec = {
  name: string;
  stdio?: { command: 'npx' | 'uvx' | 'docker'; args: string[]; env: McpEnv[] };
  remote?: { type: 'http' | 'sse'; url: string; headers: McpEnv[] };
};
export type SkillDoc = { name: string; description: string; body: string; from?: string };
export type InstallSpec = { servers: McpServerSpec[]; skills: SkillDoc[]; skipped: string[] };

/** One answer a model wrote for a Team up part. */
export type TeamCand = { source: string; model: string; text?: string; ok?: boolean; note?: string; ms?: number; role?: string; at?: number };
/** Who you put on a Team up and what each does: writers write every part, the judge picks, the editor merges. */
export type TeamMember = { id: string; role: 'writer' | 'judge' | 'editor'; focus?: string };
/** One part of a Team up job: several models write it, a judge (or you) picks the best. */
export type TeamPart = { title: string; state: 'wait' | 'work' | 'vote' | 'done' | 'fail'; cands: TeamCand[]; pick?: number; by?: 'judge' | 'you' | 'only'; judge?: { source: string; model: string; why: string; missed?: string } };
/** Team up: many models on one task. Runs on the server, so it keeps going when you leave. */
export const teamUps = sqliteTable('team_ups', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  chatId: text('chat_id').notNull().references(() => chats.id, { onDelete: 'cascade' }),
  ask: text('ask').notNull(),
  /** all: runs to the end by itself. step: waits for you after the plan and before the merge. */
  how: text('how', { enum: ['all', 'step'] }).notNull(),
  state: text('state', { enum: ['planning', 'plan', 'running', 'review', 'merging', 'done', 'failed', 'stopped'] }).notNull(),
  parts: text('parts', { mode: 'json' }).$type<TeamPart[]>().notNull(),
  merge: text('merge', { mode: 'json' }).$type<{ source: string; model: string; text?: string } | null>(),
  /** The team you picked; null means Hive picks (the best-scored AIs for the ask). */
  team: text('team', { mode: 'json' }).$type<TeamMember[] | null>(),
  messageId: text('message_id'),
  note: text('note'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  finishedAt: integer('finished_at'),
}, (t) => [index('team_ups_user').on(t.userId, t.createdAt)]);

/** Builder: a small site, app or script you make by chatting. Files live in Hive; checkpoints are full snapshots. */
export type BuildKind = 'site' | 'app' | 'pwa' | 'python' | 'blank';
export const builds = sqliteTable('builds', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').$type<BuildKind>().notNull(),
  /** Where it started: a chat description, a template, a GitHub repository or files from your device. */
  source: text('source', { enum: ['chat', 'template', 'github', 'upload'] }).notNull(),
  /** owner/name on GitHub, when it came from or goes to a repository. */
  repo: text('repo'),
  installationId: integer('installation_id'),
  defaultBranch: text('default_branch'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('builds_user').on(t.userId, t.updatedAt)]);

export const buildFiles = sqliteTable('build_files', {
  buildId: text('build_id').notNull().references(() => builds.id, { onDelete: 'cascade' }),
  path: text('path').notNull(),
  content: text('content').notNull(),
  /** Who wrote it last: 'you', or the AI's name and logo key. */
  by: text('by').notNull(),
  byKey: text('by_key'),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [primaryKey({ columns: [t.buildId, t.path] })]);

/** One task: its own branch. Kept tasks merge into main; dropped ones roll back to where they started. */
export const buildTasks = sqliteTable('build_tasks', {
  id: text('id').primaryKey(),
  buildId: text('build_id').notNull().references(() => builds.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  branch: text('branch').notNull(),
  state: text('state', { enum: ['open', 'kept', 'dropped'] }).notNull(),
  /** The checkpoint the task started from. */
  baseId: text('base_id'),
  prUrl: text('pr_url'),
  createdAt: integer('created_at').notNull(),
  closedAt: integer('closed_at'),
}, (t) => [index('build_tasks_build').on(t.buildId, t.createdAt)]);

/** A checkpoint: like a commit. `files` is the whole project at that moment. */
export const buildCheckpoints = sqliteTable('build_checkpoints', {
  id: text('id').primaryKey(),
  buildId: text('build_id').notNull().references(() => builds.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  message: text('message').notNull(),
  by: text('by').notNull(),
  byKey: text('by_key'),
  files: text('files', { mode: 'json' }).$type<Record<string, string>>().notNull(),
  stat: text('stat', { mode: 'json' }).$type<{ added: string[]; changed: string[]; removed: string[] }>().notNull(),
  at: integer('at').notNull(),
}, (t) => [index('build_cp_build').on(t.buildId, t.at)]);

export type BuildRef = { kind: 'file' | 'element' | 'code'; path?: string; text: string; lines?: [number, number] };
export const buildMessages = sqliteTable('build_messages', {
  id: text('id').primaryKey(),
  buildId: text('build_id').notNull().references(() => builds.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  role: text('role', { enum: ['user', 'assistant'] }).notNull(),
  text: text('text').notNull(),
  meta: text('meta', { mode: 'json' }).$type<{ refs?: BuildRef[]; pic?: string; source?: string; model?: string; byKey?: string; checkpointId?: string; changed?: string[]; error?: boolean }>(),
  at: integer('at').notNull(),
}, (t) => [index('build_msgs_build').on(t.buildId, t.at)]);
