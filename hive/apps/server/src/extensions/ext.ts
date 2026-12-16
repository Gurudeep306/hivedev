// Extensions: tools (MCP servers), skills (SKILL.md) and plugins (bundles of both), open source first.
// Installing pins a version. Stdio servers only ever run on the person's own Bridge; the server keeps metadata and
// sealed keys. See docs/hive/EXTENSIONS-PLAN.md.
import { createHash } from 'node:crypto';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { extensionApprovals, extensionBlocks, extensionInstalls, vaultItems, type InstallSpec, type McpEnv, type McpServerSpec, type SkillDoc } from '../db/schema.js';
import { readCatalog, frontmatter, type CatExtension, type CatPlugin, type CatSkill } from '../catalog/sync.js';
import { HttpError } from '../lib/errors.js';
import { newId } from '../lib/ids.js';
import { openFor, sealFor } from '../lib/vault.js';

export type Kind = 'tool' | 'skill' | 'plugin';
const T = 20_000;
const UA = 'hive-server (extensions)';

// ── Saying what each one does, in its own words ──

const BOILER = [
  /^(?:an?\s+|the\s+)?(?:official\s+)?(?:mcp|model context protocol)\s+server\s+(?:for|that|to|which|providing|with)\s+/i,
  /^(?:an?\s+|the\s+)?(?:official\s+)?(?:mcp|model context protocol)\s+(?:server|integration)\s*[-–:,]\s*/i,
  /^(?:this|the)\s+(?:plugin|server|skill|tool)\s+/i,
  /^(?:a\s+)?(?:claude code\s+)?plugin\s+(?:for|that|to)\s+/i,
  /^(?:mcp|model context protocol)\s+/i,
];
const VERBS: Record<string, string> = {
  create: 'creates', search: 'searches', find: 'finds', manage: 'manages', read: 'reads', write: 'writes', get: 'gets', fetch: 'fetches', run: 'runs',
  build: 'builds', analyze: 'analyzes', analyse: 'analyses', generate: 'generates', query: 'queries', connect: 'connects', access: 'accesses', automate: 'automates',
  review: 'reviews', track: 'tracks', monitor: 'monitors', deploy: 'deploys', convert: 'converts', send: 'sends', control: 'controls', check: 'checks', explore: 'explores',
  interact: 'interacts', provide: 'provides', use: 'uses', integrate: 'integrates', add: 'adds', turn: 'turns', help: 'helps', let: 'lets', enable: 'lets you',
  browse: 'browses', scan: 'scans', test: 'tests', design: 'designs', edit: 'edits', upload: 'uploads', download: 'downloads', translate: 'translates', summarize: 'summarizes', open: 'opens', click: 'clicks', draft: 'drafts', filter: 'filters', export: 'exports', import: 'imports', compare: 'compares',
  share: 'shares', publish: 'publishes', sync: 'syncs', store: 'stores', save: 'saves', schedule: 'schedules', book: 'books', watch: 'watches', post: 'posts',
};
/** "Read and draft events" → "Reads and drafts events": the leading verbs of a sentence, joined by commas, "and" or "or". */
function conjugate(s: string) {
  const words = s.split(' ');
  let joinable = true;
  for (let k = 0; k < Math.min(words.length, 8); k++) {
    const raw = words[k]!, bare = raw.replace(/,$/, '').toLowerCase();
    if (bare === 'and' || bare === 'or') { joinable = true; continue; }
    if (joinable && VERBS[bare]) words[k] = VERBS[bare] + (raw.endsWith(',') ? ',' : '');
    joinable = raw.endsWith(',');
  }
  const out = words.join(' ');
  return out[0]!.toUpperCase() + out.slice(1);
}
const THIRD = new Set(Object.values(VERBS).concat(['gives', 'shows', 'answers', 'brings', 'keeps', 'makes', 'puts', 'looks', 'teaches', 'guides', 'offers', 'exposes', 'wraps', 'enables', 'allows', 'supports', 'returns', 'lists', 'retrieves']));

/** One plain line that starts with what it does, made from its own description, so no two cards read alike. */
export function plainLine(kind: Kind, title: string, description: string): string {
  let d = description.replace(/\s+/g, ' ').trim();
  for (const b of BOILER) d = d.replace(b, '');
  const first = (/^(.{20,180}?[.!?])(?:\s|$)/.exec(d)?.[1] ?? d.slice(0, 180)).replace(/[.!?]+$/, '').trim();
  if (!first) return kind === 'skill' ? `Gives your AI the “${title}” way of working.` : `Adds ${title} to what your AI can do.`;
  const w = first.split(' ')[0]!.toLowerCase().replace(/[^a-z]/g, '');
  const rest = first.slice(first.indexOf(' ') + 1);
  let line: string;
  if (kind === 'skill' && /^use (?:this )?(?:skill )?(?:when|whenever|for|to)\b/i.test(first)) line = `Steps in ${first.replace(/^use (?:this )?(?:skill )?/i, '')}`;
  else if (THIRD.has(w)) line = first[0]!.toUpperCase() + first.slice(1);
  else if (VERBS[w]) line = conjugate(first);
  else line = `${kind === 'skill' ? 'Teaches your AI' : 'Gives your AI'} ${/^[A-Z]{2,}/.test(first) ? first : first[0]!.toLowerCase() + first.slice(1)}`;
  return `${line.length > 170 ? `${line.slice(0, 167).replace(/\s+\S*$/, '')}…` : line}.`;
}

const TRY: [RegExp, (t: string) => string][] = [
  [/\b(postgres|mysql|sql|database|supabase|sqlite|mongo|redis|neon|bigquery|snowflake)\b/i, (t) => `Using ${t}, show me the five biggest tables and what each one holds.`],
  [/\b(github|gitlab|pull request|repo(?:sitor(?:y|ies))?|issues?)\b/i, (t) => `With ${t}, list the open pull requests that wait on me.`],
  [/\b(slack|discord|teams|chat|message|email|gmail|mail)\b/i, (t) => `Through ${t}, sum up what I missed since yesterday.`],
  [/\b(calendar|meeting|schedule)\b/i, (t) => `Ask ${t} for a free hour this week and hold it for deep work.`],
  [/\b(web ?search|search the web|crawl|scrap|browser|playwright|puppeteer|web page)\b/i, (t) => `With ${t}, find three recent sources on this and quote them.`],
  [/\b(docs?|documentation|library|api reference|sdk)\b/i, (t) => `Check ${t} for the current way to do this, then show a short example.`],
  [/\b(figma|design|ui|component)\b/i, (t) => `With ${t}, turn this screen into tidy, reusable components.`],
  [/\b(deploy|vercel|netlify|cloudflare|aws|azure|gcp|kubernetes|docker)\b/i, (t) => `Using ${t}, tell me what is running and whether anything is failing.`],
  [/\b(security|vulnerab|owasp|secret|audit)\b/i, (t) => `Run ${t} over this project and explain the riskiest finding first.`],
  [/\b(test|qa|e2e)\b/i, (t) => `With ${t}, write the missing tests for the last change.`],
  [/\b(jira|linear|asana|notion|trello|task|ticket|project management)\b/i, (t) => `With ${t}, turn these notes into tasks with owners and dates.`],
  [/\b(pdf|docx|word|excel|xlsx|spreadsheet|pptx|slides|presentation)\b/i, (t) => `Use ${t} to turn this into a clean file I can send.`],
  [/\b(map|weather|location|travel|flight)\b/i, (t) => `Ask ${t} what I should plan around for Saturday.`],
  [/\b(price|shop|stock|finance|payment|stripe|invoice)\b/i, (t) => `With ${t}, compare the options and show the cheapest that fits.`],
  [/\b(monitor|logs?|sentry|error|observab|metrics)\b/i, (t) => `Using ${t}, what broke in the last 24 hours and why?`],
  [/\b(commit|git)\b/i, (t) => `Use ${t} to tidy my changes into clear commits.`],
  [/\b(review)\b/i, (t) => `Run ${t} on my latest change and list only what really matters.`],
];
/** An example request that uses the item's own name and subject. */
export function tryAsking(kind: Kind, title: string, description: string) {
  const t = kind === 'skill' ? `/${title}` : title;
  for (const [re, f] of TRY) if (re.test(`${title} ${description}`)) return f(t);
  return kind === 'skill' ? `${t} — then describe what you need.` : `What can ${t} do here? Try one thing for me.`;
}

/** What it touches, worked out from how it runs. */
export function touches(kind: Kind, spec: { servers?: McpServerSpec[]; oauth?: boolean; skills?: number; lsp?: boolean; inlineMcp?: boolean }): string[] {
  const out: string[] = [];
  if (kind === 'skill') return ['Instructions only', 'No keys'];
  const sv = spec.servers ?? [];
  if (sv.some((s) => s.stdio)) out.push('Runs on your computer');
  if (sv.some((s) => s.remote)) out.push('Online service');
  if (sv.some((s) => [...(s.stdio?.env ?? []), ...(s.remote?.headers ?? [])].some((e) => e.secret))) out.push('Needs a key');
  if (spec.oauth) out.push('Signs in with OAuth');
  if (kind === 'plugin') { if (spec.inlineMcp) out.push('Has tools'); if (spec.lsp) out.push('Code intelligence'); }
  if (spec.skills) out.push(`${spec.skills} skill${spec.skills === 1 ? '' : 's'}`);
  return out;
}

// ── Turning catalog entries into something to run ──

const safeArg = (s: string) => /^[\w@./:=+-]{1,200}$/.test(s);
/** A registry server: its first runnable package (pinned) and its remotes. */
export function toolSpec(e: CatExtension): InstallSpec {
  const servers: McpServerSpec[] = [];
  const pkg = e.packages.find((p) => p.transport === 'stdio' && safeArg(p.identifier) && safeArg(p.version) && p.version !== 'latest');
  const short = e.name.split('/').pop()!.replace(/[^\w-]/g, '-').slice(0, 40) || 'tool';
  if (pkg) {
    const env = pkg.env.map((v) => ({ ...v }));
    const args = pkg.registryType === 'npm' ? ['-y', `${pkg.identifier}@${pkg.version}`]
      : pkg.registryType === 'pypi' ? [`${pkg.identifier}==${pkg.version}`]
      : ['run', '--rm', '-i', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', ...env.flatMap((v) => ['-e', v.name]), `${pkg.identifier}:${pkg.version}`];
    servers.push({ name: short, stdio: { command: pkg.registryType === 'npm' ? 'npx' : pkg.registryType === 'pypi' ? 'uvx' : 'docker', args, env } });
  }
  const r = e.remotes[0];
  if (r) servers.push({ name: pkg ? `${short}-online` : short, remote: { type: r.type === 'sse' ? 'sse' : 'http', url: r.url, headers: r.headers.map((h) => ({ name: h.name, secret: h.secret, required: h.secret, description: h.description })) } });
  return { servers, skills: [], skipped: servers.length ? [] : ['No package or online address Hive can run.'] };
}

const get = async (hive: Pick<Hive, 'fetch'>, url: string, max = 200_000) => {
  const r = await hive.fetch(url, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': UA } });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, 'ext_fetch', `GitHub answered ${r.status}. Try again in a minute.`);
  return (await r.text()).slice(0, max);
};
const raw = (repo: string, ref: string, path: string) => `https://raw.githubusercontent.com/${repo}/${ref}/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;

export async function skillSpec(hive: Pick<Hive, 'fetch'>, s: CatSkill): Promise<InstallSpec> {
  const body = await get(hive, raw(s.repo, 'HEAD', s.path), 64_000);
  if (!body) throw new HttpError(502, 'ext_fetch', 'That skill’s file is gone from its repository.');
  return { servers: [], skills: [{ name: s.name, description: s.description, body, from: s.url }], skipped: [] };
}

/** Converts one entry of a plugin's .mcp.json, if it can run without the plugin's own files. */
export function pluginServer(name: string, v: any, skipped: string[]): McpServerSpec | null {
  const n = name.replace(/[^\w-]/g, '-').slice(0, 40) || 'tool';
  const envNames = (o: unknown) => Object.entries((o && typeof o === 'object' ? o : {}) as Record<string, unknown>).filter(([k]) => /^[A-Z_][A-Z0-9_]*$/i.test(k))
    .map(([k, val]): McpEnv => ({ name: k, secret: /key|token|secret|password|auth/i.test(k), required: typeof val === 'string' && /\$\{/.test(val), description: undefined }));
  if (typeof v?.url === 'string' && /^https:\/\//.test(v.url)) {
    return { name: n, remote: { type: v.type === 'sse' ? 'sse' : 'http', url: v.url.slice(0, 500), headers: envNames(v.headers).map((h) => ({ ...h, secret: true, required: true })) } };
  }
  const cmd = typeof v?.command === 'string' ? v.command : '';
  const args: string[] = Array.isArray(v?.args) ? v.args.filter((a: unknown): a is string => typeof a === 'string').slice(0, 20) : [];
  if (!['npx', 'uvx', 'docker'].includes(cmd) || args.some((a) => a.includes('${') || !safeArg(a) && !/^-/.test(a))) {
    skipped.push(`${name}: needs the plugin’s own files or a program Hive doesn’t start (${cmd || 'unknown'}).`);
    return null;
  }
  return { name: n, stdio: { command: cmd as 'npx' | 'uvx' | 'docker', args, env: envNames(v.env) } };
}

/** Opens a plugin on GitHub: its MCP servers become tools, its skills and commands become / skills. */
export async function pluginSpec(hive: Pick<Hive, 'fetch'>, p: CatPlugin): Promise<InstallSpec> {
  if (!p.src) throw new HttpError(409, 'ext_source', 'Hive can’t open this plugin’s files (it isn’t on GitHub).');
  const { repo, ref } = p.src; const base = p.src.path ? `${p.src.path}/` : '';
  const skipped: string[] = []; const servers: McpServerSpec[] = []; const skills: SkillDoc[] = [];
  for (const f of ['.mcp.json', '.claude-plugin/plugin.json']) {
    const text = await get(hive, raw(repo, ref, `${base}${f}`));
    if (!text) continue;
    let j: any; try { j = JSON.parse(text); } catch { continue; }
    const map = f === '.mcp.json' ? (j?.mcpServers ?? j) : j?.mcpServers;
    if (map && typeof map === 'object' && !Array.isArray(map)) for (const [k, v] of Object.entries(map).slice(0, 8)) { const s = pluginServer(k, v, skipped); if (s && !servers.some((x) => x.name === s.name)) servers.push(s); }
    if (f.endsWith('plugin.json')) { if (j?.hooks) skipped.push('Hooks: Hive doesn’t run them.'); if (j?.lspServers) skipped.push('Language servers: they need the plugin installed in your editor.'); }
  }
  const tree = await get(hive, `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, 4_000_000);
  const paths: string[] = tree ? ((JSON.parse(tree)?.tree ?? []) as { path: string; type: string }[]).filter((x) => x.type === 'blob' && x.path.startsWith(base)).map((x) => x.path) : [];
  const wanted = paths.filter((x) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(skills/[^/]+/SKILL\\.md|commands/[^/]+\\.md)$`).test(x)).slice(0, 24);
  for (const path of wanted) {
    const text = await get(hive, raw(repo, ref, path), 64_000);
    if (!text) continue;
    const fm = frontmatter(text);
    const isCmd = path.includes('/commands/');
    const name = (isCmd ? path.split('/').pop()!.replace(/\.md$/, '') : String(fm.name ?? path.split('/').slice(-2, -1)[0])).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 64);
    const description = String(fm.description ?? (isCmd ? `The ${name} command from ${p.name}.` : '')).slice(0, 1024);
    if (name && !skills.some((s) => s.name === name)) skills.push({ name, description, body: text, from: `https://github.com/${repo}/blob/${ref}/${path}` });
  }
  if (paths.some((x) => x.startsWith(`${base}agents/`))) skipped.push('Sub-agents: not used yet.');
  if (!servers.length && !skills.length) skipped.unshift('Nothing in it that Hive can run.');
  return { servers, skills, skipped };
}

export const specHash = (spec: InstallSpec) => createHash('sha256').update(JSON.stringify(spec)).digest('hex').slice(0, 12);

/** The same hash the Bridge makes of a server's tool list (name, description, input schema; sorted). */
export function toolsHash(tools: { name: string; description?: string; inputSchema?: unknown }[]) {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v;
  const list = [...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => norm({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema ?? {} }));
  return createHash('sha256').update(JSON.stringify(list)).digest('hex');
}

// ── Blocks, installs, keys ──

export const blocked = (hive: Pick<Hive, 'db'>, kind: Kind, ref: string) => !!hive.db.select().from(extensionBlocks).where(and(eq(extensionBlocks.kind, kind), eq(extensionBlocks.ref, ref))).get();

/** What applies to this person: their own installs plus the ones installed for everyone, minus blocked ones. */
export function installsFor(hive: Pick<Hive, 'db'>, userId: string) {
  const rows = hive.db.select().from(extensionInstalls).where(or(eq(extensionInstalls.userId, userId), isNull(extensionInstalls.userId))).all();
  const blocks = new Set(hive.db.select().from(extensionBlocks).all().map((b) => `${b.kind}:${b.ref}`));
  return rows.filter((r) => !blocks.has(`${r.kind}:${r.ref}`));
}

const VAULT_NAME = (installId: string) => `extension:${installId}`;
export function readSecrets(hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string, installId: string): Record<string, string> {
  const row = hive.db.select().from(vaultItems).where(and(eq(vaultItems.userId, userId), eq(vaultItems.name, VAULT_NAME(installId)))).get();
  if (!row || row.locked) return {};
  try { return JSON.parse(openFor(hive, userId, row.id, row.sealed)) as Record<string, string>; } catch { return {}; }
}
export function saveSecrets(hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string, installId: string, values: Record<string, string>) {
  const merged = { ...readSecrets(hive, userId, installId), ...values };
  for (const k of Object.keys(merged)) if (!merged[k]) delete merged[k];
  const existing = hive.db.select().from(vaultItems).where(and(eq(vaultItems.userId, userId), eq(vaultItems.name, VAULT_NAME(installId)))).get();
  const id = existing?.id ?? newId('v_');
  const sealed = sealFor(hive, userId, id, JSON.stringify(merged));
  const hint = Object.keys(merged).length ? `${Object.keys(merged).length} key${Object.keys(merged).length === 1 ? '' : 's'}` : null;
  if (existing) hive.db.update(vaultItems).set({ sealed, hint, updatedAt: Date.now() }).where(eq(vaultItems.id, id)).run();
  else hive.db.insert(vaultItems).values({ id, userId, name: VAULT_NAME(installId), kind: 'token', hint, sealed, updatedAt: Date.now() }).run();
  return Object.keys(merged);
}
export const dropSecrets = (hive: Pick<Hive, 'db'>, installId: string) => hive.db.delete(vaultItems).where(eq(vaultItems.name, VAULT_NAME(installId))).run();

export const needed = (spec: InstallSpec) => spec.servers.flatMap((s) => [...(s.stdio?.env ?? []), ...(s.remote?.headers ?? [])]).filter((e) => e.required || e.secret);

/** A server as the Bridge needs it for ACP session/new, with this person's keys filled in. */
export type BridgeMcp = { installId: string; server: string; approved: string | null; stdio?: { command: string; args: string[]; env: { name: string; value: string }[] }; remote?: { type: 'http' | 'sse'; url: string; headers: { name: string; value: string }[] } };

export function mcpFor(hive: Pick<Hive, 'db' | 'instanceKey'>, userId: string): BridgeMcp[] {
  const out: BridgeMcp[] = [];
  for (const i of installsFor(hive, userId)) {
    if (!i.enabled || !i.spec.servers.length) continue;
    const keys = readSecrets(hive, userId, i.id);
    for (const s of i.spec.servers) {
      const fill = (list: McpEnv[]) => list.filter((e) => keys[e.name]).map((e) => ({ name: e.name, value: keys[e.name]! }));
      const missing = [...(s.stdio?.env ?? []), ...(s.remote?.headers ?? [])].some((e) => e.required && !keys[e.name]);
      if (missing) continue; // can't start without its key: leave it out rather than fail the session
      const ap = hive.db.select().from(extensionApprovals).where(and(eq(extensionApprovals.installId, i.id), eq(extensionApprovals.userId, userId), eq(extensionApprovals.server, s.name))).get();
      if (!ap?.approvedAt) continue; // tools not approved yet
      out.push({
        installId: i.id, server: s.name, approved: ap.hash,
        stdio: s.stdio ? { command: s.stdio.command, args: s.stdio.args, env: fill(s.stdio.env) } : undefined,
        remote: s.remote ? { type: s.remote.type, url: s.remote.url, headers: fill(s.remote.headers) } : undefined,
      });
    }
  }
  return out;
}

/** What a session.start result says about the servers: remember new hashes, ask again when tools changed. */
export function noteSessionTools(hive: Pick<Hive, 'db'>, userId: string, seen: { installId: string; server: string; hash: string; ok: boolean }[] | undefined) {
  const changed: string[] = [];
  for (const s of seen ?? []) {
    const ap = hive.db.select().from(extensionApprovals).where(and(eq(extensionApprovals.installId, s.installId), eq(extensionApprovals.userId, userId), eq(extensionApprovals.server, s.server))).get();
    if (!ap || ap.hash === s.hash || !s.hash) continue;
    hive.db.update(extensionApprovals).set({ changedAt: Date.now(), seenHash: s.hash, approvedAt: null }).where(and(eq(extensionApprovals.installId, s.installId), eq(extensionApprovals.userId, userId), eq(extensionApprovals.server, s.server))).run();
    changed.push(s.server);
  }
  return changed;
}

/** Skills this person can call with /name in a chat. */
export function skillsFor(hive: Pick<Hive, 'db'>, userId: string): (SkillDoc & { installId: string })[] {
  return installsFor(hive, userId).filter((i) => i.enabled).flatMap((i) => i.spec.skills.map((s) => ({ ...s, installId: i.id })));
}

/** Daily: take safe updates of tools by themselves; mark the rest "update ready". */
export function updateTools(hive: Pick<Hive, 'db'> & { db: Hive['db'] }) {
  const cat = new Map((readCatalog<CatExtension[]>(hive as Hive, 'extensions') ?? []).map((e) => [e.name, e]));
  let auto = 0, held = 0;
  for (const i of hive.db.select().from(extensionInstalls).where(eq(extensionInstalls.kind, 'tool')).all()) {
    const e = cat.get(i.ref);
    if (!e || e.version === i.version) continue;
    const next = toolSpec(e);
    const same = (a: McpServerSpec[], b: McpServerSpec[]) => a.length === b.length && a.every((s, k) => {
      const t = b[k]!;
      const pkg = (x: McpServerSpec) => x.stdio ? `${x.stdio.command}:${x.stdio.args.find((y) => /[@=:]/.test(y) && !y.startsWith('-'))?.replace(/(@|==|:)[^@=:]*$/, '')}` : `remote:${x.remote?.url}`;
      return pkg(s) === pkg(t);
    });
    const oldKeys = new Set(needed(i.spec).map((x) => x.name));
    const safe = same(i.spec.servers, next.servers) && needed(next).every((x) => oldKeys.has(x.name));
    if (safe && i.autoUpdate) { hive.db.update(extensionInstalls).set({ version: e.version, spec: next, updateTo: null, updatedAt: Date.now() }).where(eq(extensionInstalls.id, i.id)).run(); auto++; }
    else if (i.updateTo !== e.version) { hive.db.update(extensionInstalls).set({ updateTo: e.version }).where(eq(extensionInstalls.id, i.id)).run(); held++; }
  }
  return { auto, held };
}

export type SeenTools = { installId: string; server: string; hash: string; ok: boolean }[];
/** After a session starts: servers whose tools changed are paused and the person is asked again (Inbox). */
export function toolsChanged(hive: Hive, userId: string, seen: SeenTools | undefined) {
  const changed = noteSessionTools(hive, userId, seen);
  if (changed.length) hive.engine.inbox.notify(userId, `Tools changed: ${changed.join(', ')}`, { topic: 'extensions', body: 'An extension now offers different tools than the ones you approved, so Hive left it out. Open Extensions, check what changed, and approve it again if it looks right.' });
}
