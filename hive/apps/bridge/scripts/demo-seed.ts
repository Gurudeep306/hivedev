/**
 * A Hive full of sample work, for the static demo and screenshots: the real server, the real Bridge, the fake ACP
 * agent, a fake GitHub backed by real git repositories and a fake free model. No AI and no github.com is called.
 *   pnpm --filter @hivedev/bridge exec tsx scripts/demo-seed.ts      → Hive on http://localhost:4500 (owner / demo-password-123)
 * Then record it for the static demo: node ../web/scripts/demo-record.mjs
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config.js';
import { examResults, ledger, users } from '../../server/src/db/schema.js';
import { BOX_CLIENT, BOX_SECRET_VALUE, FakeGitHub, GH_API } from '../../server/test/fake-github.js';
import { connectBoxGithub, createBox, saveBoxApp } from '../../server/src/box/box.js';
import { fakeModel } from '../test/fake-model.js';
import { Link } from '../src/link.js';
import type { Config } from '../src/config.js';

import { demoSearch, demoStream } from './demo-chat.js';
import { demoCatalog, nextDay } from './demo-catalogs.js';
const PORT = Number(process.env.PORT ?? 4500), PASSWORD = 'demo-password-123';
const FAKE = fileURLToPath(new URL('../test/fake-agent.mjs', import.meta.url));
const FAKE_PLAN = fileURLToPath(new URL('../test/fake-plan.mjs', import.meta.url));
const KIMI_KEY = 'sk-kimi-test-key-1234567890';
const dir = mkdtempSync(join(tmpdir(), 'hive-demo-'));
process.env.HIVE_BRIDGE_HOME = join(dir, 'bridge-home');
// What the stand-in plan program answers in the demo (it never calls any AI).
process.env.HIVE_DEMO_PLAN_REPLY = 'Recursion is when a function solves a problem by calling itself on a smaller piece of it, until the piece is simple enough to answer directly. Example: factorial(n) = n × factorial(n − 1), with factorial(1) = 1.';
const kimi = fakeModel('api.moonshot.ai', KIMI_KEY);
const gh = new FakeGitHub();
/** Groq's model list, so a demo Groq key checks out (recordings of adding a key). Nothing is sent to Groq. */
const groqModels = () => new Response(JSON.stringify({ object: 'list', data: [{ id: 'demo-fast', object: 'model', owned_by: 'demo' }, { id: 'demo-large', object: 'model', owned_by: 'demo' }] }), { headers: { 'content-type': 'application/json' } });
gh.installations[0]!.repos.push('acme/docs');
gh.createRepo('acme/docs');
const clone = (repo: string) => { const to = join(dir, repo.split('/')[1]!); execFileSync('git', ['clone', '-q', gh.bare(repo), to]); return to; };
const shop = clone('acme/shop'), docs = clone('acme/docs');

// The ACP registry, as a small sample (the demo never reaches the internet).
const REGISTRY = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const sample = (id: string, name: string, description: string) => ({ id, name, version: 'sample', description, distribution: { npx: { package: id } } });
const registry = () => new Response(JSON.stringify({ agents: [
  sample('claude-acp', 'Claude Code', 'Claude Code in ACP mode, signed in with your Claude plan.'),
  sample('codex-acp', 'Codex', 'Codex CLI in ACP mode, signed in with your ChatGPT plan.'),
  sample('copilot-acp', 'GitHub Copilot', 'Copilot CLI in ACP mode.'),
  sample('gemini', 'Gemini CLI', 'Gemini CLI with ACP support.'),
] }), { status: 200, headers: { 'content-type': 'application/json' } });

const origin = `http://localhost:${PORT}`;
const app = await buildApp(loadConfig({ HIVE_ORIGIN: origin, HIVE_DATA_DIR: join(dir, 'data'), HIVE_RP_ID: 'localhost' } as NodeJS.ProcessEnv, { githubApi: GH_API, gitBase: gh.gitBase, githubWeb: GH_API }),
  { logger: false, fetch: (async (u: RequestInfo | URL, i?: RequestInit) => demoCatalog(String(u)) ?? (String(u) === REGISTRY ? registry() : String(u).startsWith('https://api.groq.com/openai/v1/models') ? groqModels() : String(u).startsWith('https://lite.duckduckgo.com/') ? demoSearch() : (String(u) === 'https://text.pollinations.ai/openai' || JSON.parse(typeof i?.body === 'string' ? i.body : '{}').stream) ? demoStream(JSON.parse(String(i?.body ?? '{}'))) : (await kimi.fetch(u, i)) ?? gh.fetch(u, i))) as typeof fetch });
await app.listen({ port: PORT, host: '127.0.0.1' });
gh.connect(app);

let cookie = '';
async function api(method: string, url: string, body?: unknown, as?: { cookie: string }) {
  const r = await app.inject({ method: method as 'GET', url, payload: body as object, headers: { 'x-hive': '1', origin, cookie: as?.cookie ?? cookie } });
  const set = r.cookies.find((c) => c.name === 'hive');
  if (set && !as) cookie = `hive=${set.value}`;
  if (set && as) as.cookie = `hive=${set.value}`;
  return r.json();
}
const until = async (fn: () => boolean | Promise<boolean>, ms = 60_000) => { const end = Date.now() + ms; while (!(await fn())) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };
const run = (id: string) => api('GET', `/api/runs/${id}`);
const at = (id: string, stage: string, state?: string) => until(async () => { app.hive.engine.poll(); const r = (await run(id)).run; if (r.state === 'failed' || r.state === 'cancelled') throw new Error(`Run ${id} ${r.state} at ${r.stage}: ${r.note}`); return r.stage === stage && (!state || r.state === state); }).catch(async (e) => { const r = await run(id); throw new Error(`${e.message} · run is ${r.run?.state} at ${r.run?.stage}: ${r.run?.note ?? JSON.stringify(r).slice(0, 300)}`); });
const ended = (id: string) => until(async () => { app.hive.engine.poll(); return ['done', 'failed', 'cancelled'].includes((await run(id)).run.state); });

const setupCode = readFileSync(join(dir, 'data', 'setup-code'), 'utf8').trim();
await api('POST', '/api/setup', { setupCode, username: 'owner', displayName: 'Asha Rao', password: PASSWORD, instanceName: 'Acme Hive' });
const userId = (await api('GET', '/api/auth/me')).user.id;
// The catalogs: read once, then “the next day” with a few new free models, a new source and new skills.
await api('POST', '/api/admin/catalogs/sync', {});
nextDay();
await api('POST', '/api/admin/catalogs/sync', {});
// Extensions: a tool for everyone, one of the owner's own, a skill and a plugin; one blocked.
await api('POST', '/api/extensions/install', { kind: 'tool', ref: 'io.github.demo/docs-search', everyone: true });
await api('POST', '/api/extensions/install', { kind: 'tool', ref: 'io.github.demo/sqlite' });
await api('POST', '/api/extensions/install', { kind: 'skill', ref: 'anthropics/skills/pdf' });
await api('POST', '/api/extensions/install', { kind: 'plugin', ref: 'anthropics/claude-plugins-official/code-review' });
await api('PUT', '/api/admin/extensions/block', { kind: 'tool', ref: 'io.github.demo/figma-bridge', reason: 'Sends design files outside' });
await api('POST', '/api/keyring', { provider: 'claude', plan: 'Max 5x' });
await api('POST', '/api/keyring', { provider: 'codex', plan: 'Plus' });
const kimiKey = (await api('POST', '/api/keyring', { provider: 'kimi', secret: KIMI_KEY })).entry;
// A key that runs out soon, to show the reminder.
await api('PATCH', `/api/keyring/${kimiKey.id}`, { expiresAt: Date.now() + 5 * 86_400_000 });
// A team with a few people who joined with its code, and a Google domain for its company accounts.
{
  const { joinCode } = await api('POST', '/api/teams', { name: 'Acme Design', slug: 'acme' });
  for (const [username, displayName] of [['ravi', 'Ravi Menon'], ['lena', 'Lena Ortiz'], ['kenji', 'Kenji Sato']]) await api('POST', '/api/teams/join/new', { code: joinCode, username, displayName, password: PASSWORD }, { cookie: '' });
  await api('PATCH', '/api/teams/acme', { googleDomain: 'acme.design' });
  const lena = (await api('GET', '/api/teams/acme')).members.find((m: { username: string }) => m.username === 'lena');
  await api('PATCH', `/api/teams/acme/members/${lena.id}`, { role: 'admin' });
  await api('POST', '/api/teams', { name: 'Platform', slug: 'platform' });
  // The team pool: Asha shares her Kimi key with Acme.
  const acme = (await api('GET', '/api/teams')).teams.find((t: { slug: string }) => t.slug === 'acme');
  await api('PUT', `/api/keyring/${kimiKey.id}/shares`, { teamIds: [acme.id] });
}

// The laptop: paired, two folders, two agents that passed the exam.
const { code } = await api('POST', '/api/bridges/pair-code');
const p = (await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code, name: 'laptop', os: 'linux', version: '0.1.0', protocol: 1 } })).json();
const cfg: Config = {
  origin, bridgeId: p.bridgeId, token: p.token, serverKey: p.serverKey, name: 'laptop',
  folders: [{ id: 'f_shop', label: 'shop', path: shop, commands: ['node', 'git'] }, { id: 'f_docs', label: 'docs', path: docs, commands: ['node', 'git'] }],
  agents: { 'claude-acp': { cmd: process.execPath, args: [FAKE] }, 'codex-acp': { cmd: process.execPath, args: [FAKE] } }, enabled: [], consents: {},
  accounts: [], planBins: { claude: FAKE_PLAN, codex: FAKE_PLAN, antigravity: FAKE_PLAN },
};
const link = new Link(cfg, { registryAgents: [], onStatus: () => undefined, noSave: true });
await link.start();
await until(() => app.hive.bridges.isOnline(cfg.bridgeId));
await api('POST', `/api/bridges/${cfg.bridgeId}/check`);
// Plan accounts: Claude · Work signed in (the stand-in program plays Claude Code), ChatGPT · Codex · Personal not yet.
chmodSync(FAKE_PLAN, 0o755);
const work = (await api('POST', '/api/plans', { bridgeId: cfg.bridgeId, cli: 'claude', label: 'Work' })).plan as { id: string };
await api('POST', '/api/plans', { bridgeId: cfg.bridgeId, cli: 'codex', label: 'Personal' });
writeFileSync(join(process.env.HIVE_BRIDGE_HOME!, 'accounts', work.id, '.fake-signed-in'), 'yes');
await api('POST', '/api/plans/check');
// One real ask through Claude · Work, so its card shows the limits the program itself reports (62% of the 5-hour
// window here). The chat it made is deleted again.
{
  process.env.HIVE_FAKE_USED = '0.62';
  const ch = (await api('POST', '/api/chats', {})).chat as { id: string };
  await app.inject({ method: 'POST', url: `/api/chats/${ch.id}/send`, payload: { text: 'hi', source: `plan:${cfg.bridgeId}:${work.id}` }, headers: { 'x-hive': '1', origin, cookie } });
  await api('DELETE', `/api/chats/${ch.id}`);
  delete process.env.HIVE_FAKE_USED;
}
// The cloud box: a Codespace in the owner's own GitHub account, paired, asleep now.
saveBoxApp(app.hive, { clientId: BOX_CLIENT, clientSecret: BOX_SECRET_VALUE, repo: 'acme/hivedev', ref: 'main' });
await connectBoxGithub(app.hive, userId, 'box-code');
const box = await createBox(app.hive, userId);
const boxCode = (await gh.openSecret('HIVE_PAIR'))!.split(' ')[1];
await app.inject({ method: 'POST', url: '/api/bridge/pair', payload: { code: boxCode, name: 'Cloud box', os: 'linux', version: '0.1.0', protocol: 1 } });
gh.codespaces.get(box.name)!.state = 'Shutdown';
for (const agentId of ['claude-acp', 'codex-acp']) app.hive.db.insert(examResults).values({ userId, bridgeId: cfg.bridgeId, agentId, version: '9.9.9', score: 1, passed: true, tasks: [], at: Date.now() }).run();
const shopId = (await api('POST', '/api/projects', { name: 'Shop', repo: 'acme/shop', installationId: 77, bridgeId: cfg.bridgeId, folderId: 'f_shop' })).id;
const docsId = (await api('POST', '/api/projects', { name: 'Docs site', repo: 'acme/docs', installationId: 77, bridgeId: cfg.bridgeId, folderId: 'f_docs' })).id;

const body = (goal: string, over: Record<string, unknown> = {}) => ({ goal, acceptance: ['discount(10, "TEN") is 9'], risks: ['rounding'], master: null, workers: [], budget: { maxTurns: 30, maxMinutes: 60, maxPaidInr: 0 }, allowedProviders: ['claude', 'codex'], ...over });
async function startRun(projectId: string, title: string, b: object) {
  const wo = await api('POST', '/api/work-orders', { projectId, title, body: b });
  const v = (await api('GET', `/api/work-orders/${wo.id}`)).versions[0];
  await api('POST', `/api/work-orders/${wo.id}/sign`, { version: v.version, hash: v.hash });
  const r = await api('POST', '/api/runs', { workOrderId: wo.id });
  if (!r.id) throw new Error(`Couldn't start "${title}": ${JSON.stringify(r)}`);
  return r.id as string;
}

// 1. Shipped: reviewed by the other family, merged from the Inbox card.
const shipped = await startRun(shopId, 'Discount codes', body('Add discount codes to the cart total.'));
await at(shipped, 'merge', 'paused');
const card = (await run(shipped)).inbox.find((i: { topic: string }) => i.topic === 'merge');
await api('POST', `/api/inbox/${card.id}/answer`, { optionId: 'merge' });
await ended(shipped);
// 2. Waiting for you at merge, with its Review Deck.
const waiting = await startRun(shopId, 'Gift cards at checkout', body('Let shoppers pay part of an order with a gift card.'));
await at(waiting, 'merge', 'paused');
// 3. The agent asked a question: an Inbox card.
const asks = await startRun(docsId, 'Document discount codes', body('Write a page about discount codes for the docs site. [fake:ask]'));
await until(async () => (await api('GET', '/api/inbox')).items.some((i: { runId: string; topic: string }) => i.runId === asks && i.topic === 'permission'));
// A Playbook, signed, on a schedule.
const pb = await api('POST', '/api/playbooks', { projectId: shopId, name: 'Weekly dependency check', template: { title: 'Dependencies {{week}}', ...body('Update dependencies for week {{week}} and keep the tests green.') }, variables: [{ name: 'week', pattern: '[0-9]{1,2}' }], schedule: { every: 'week', at: '09:00', tz: 'Asia/Kolkata', day: 1 }, scheduleVars: { week: '51' } });
if (pb.id) { const got = (await api('GET', `/api/playbooks/${pb.id}`)).playbook; await api('POST', `/api/playbooks/${pb.id}/sign`, { hash: got.hash }); }
// A backup, restore-tested.
const backup = await api('POST', '/api/admin/backups');
if (backup.backup?.id) await api('POST', `/api/admin/backups/${backup.backup.id}/verify`); else console.warn('No backup:', JSON.stringify(backup));
// People.
for (const [role, username, displayName] of [['admin', 'dev', 'Dev Iyer'], ['member', 'meera', 'Meera Shah'], ['viewer', 'sam', 'Sam Paul']] as const) {
  const inv = await api('POST', '/api/invites', { role });
  const token = String(inv.url).split('/').pop();
  await api('POST', `/api/invites/open/${token}/accept`, { username, displayName, password: PASSWORD }, { cookie: '' });
}
await api('POST', '/api/invites', { role: 'member', note: 'For the new designer' });
// Sign-up with approval: one request waiting and one banned account. GitHub sign-in on with demo keys.
await api('PATCH', '/api/admin/signup', { mode: 'approval' });
await api('POST', '/api/signup', { username: 'riya', displayName: 'Riya Menon', password: PASSWORD }, { cookie: '' });
{
  const list = (await api('GET', '/api/admin/users')).users as { id: string; username: string }[];
  const s = list.find((u) => u.username === 'sam');
  if (s) await api('POST', `/api/admin/users/${s.id}/ban`, { reason: 'Shared their account outside the team' });
}
await api('PUT', '/api/admin/signin/github', { clientId: 'Ov23liDemoSignIn01', clientSecret: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2' });
// Chats: one with slides, one with a chart.
const chatIds: string[] = [];
for (const [text, extra] of [['I’m Asha, final-year computer science at IIT. I like short answers with examples.', {}], ['How do honeybees tell each other where food is?', { web: true }], ['Make 10 slides on how honeybees talk to each other', {}], ['Chart India’s population from 1960 to 2020, every 10 years', {}], ['What’s the best way to revise for a DBMS exam in one week?', { mode: 'all' }], ['Who discovered what the waggle dance means, and when?', {}], ['Write a complete study plan for my final-year DBMS, OS and networks exams', {}], ['Make a mind map of machine learning basics', { tool: 'canvas' }], ['Put my final-year project on a board as a plan', { tool: 'canvas' }], ['Compare Python and JavaScript as a first language', { tool: 'canvas' }], ['Make a mood board for a calm honey-themed café', { tool: 'canvas' }]] as const) {
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  await app.inject({ method: 'POST', url: `/api/chats/${c.id}/send`, payload: { text, ...extra }, headers: { 'x-hive': '1', origin, cookie } });
}
// Study: two topics in progress and one finished, plus a chat with a picture.
const say = (id: string, payload: object) => app.inject({ method: 'POST', url: `/api/chats/${id}/send`, payload, headers: { 'x-hive': '1', origin, cookie } });
for (const turns of [['Teach me how SQL joins work', 'roll_no'], ['Teach me photosynthesis'], ['Teach me Big-O notation']]) {
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  for (const text of turns) await say(c.id, { text, study: true });
}
{
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  const { readFileSync } = await import('node:fs');
  const pic = readFileSync(new URL('./demo-comb.jpg', import.meta.url)).toString('base64');
  await say(c.id, { text: 'What is in this picture?', images: [{ name: 'comb.jpg', mime: 'image/jpeg', data: pic }] });
}
// A web page, for the preview's desktop, tablet and phone widths (last, so the chat order above stays the same).
{
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  await say(c.id, { text: 'Make a Pomodoro timer web page' });
}
// 30 days of usage for Admin → Usage (counts only; a fixed pattern so screenshots don't change).
{
  const ids = Object.fromEntries(app.hive.db.select({ id: users.id, u: users.username }).from(users).all().map((r) => [r.u, r.id]));
  const rows: (typeof ledger.$inferInsert)[] = [];
  const day = 864e5, today = Math.floor(Date.now() / day) * day;
  const who = [['owner', 9], ['dev', 6], ['meera', 4], ['sam', 1]] as const;
  const ais = ['openrouter', 'groq', 'gemini', 'cerebras'];
  for (let d = 29; d >= 0; d--) {
    const weekend = new Date(today - d * day).getUTCDay() % 6 === 0;
    for (const [u, base] of who) {
      const count = Math.max(0, Math.round(base * (weekend ? 0.4 : 1) * (1 + 0.5 * Math.sin((d + base) * 1.7))));
      for (let i = 0; i < count; i++) {
        const provider = ais[(d + i + base) % (u === 'meera' ? 2 : 4)]!;
        const failed = u === 'meera' && d < 4 ? i % 2 === 0 : (d * 7 + i) % 23 === 0;
        rows.push({ at: today - d * day + ((i * 53 + base * 3600) % 80000) * 1000, userId: ids[u]!, provider, model: 'demo', purpose: 'chat', status: failed ? 'error' : 'ok', costUsd: 0 });
      }
    }
  }
  // Answers long enough to measure speed (Models page): output tokens and time, a fixed pattern.
  const speed: [string, string, number][] = [['groq', 'demo-fast', 520], ['groq', 'demo-large', 240], ['kimi', 'kimi-k2', 62], ['gemini', 'gemini-flash', 180], ['openrouter', 'meta-llama/llama-3.3-70b-instruct:free', 95]];
  for (const [provider, model, tps] of speed) for (let i = 0; i < 4; i++) rows.push({ at: today - i * day, userId: ids.owner!, provider, model, purpose: 'chat', status: 'ok', costUsd: 0, tokensOut: 600 + i * 50, latencyMs: Math.round(((600 + i * 50) / tps) * 1000) });
  if (rows.length) app.hive.db.insert(ledger).values(rows).run();
}
// Admin policies: a daily cap for members, a tighter one for one person, and a year of chats kept.
{
  const ids = Object.fromEntries(app.hive.db.select({ id: users.id, u: users.username }).from(users).all().map((r) => [r.u, r.id]));
  await api('PUT', '/api/admin/limits', { all: { daily: 200, ais: null }, people: { [ids.meera!]: { daily: 50 }, [ids.sam!]: { ais: ['house', 'groq'] } } });
  await api('PUT', '/api/admin/retention', { chatsDays: 365, disabledDays: 90 });
}
await api('PATCH', `/api/chats/${chatIds[2]}`, { folder: 'Biology class' });
await api('PATCH', `/api/chats/${chatIds[1]}`, { folder: 'Biology class' });
console.log(`Demo Hive on ${origin} · owner / ${PASSWORD} · runs: ${shipped} (done), ${waiting} (merge), ${asks} (question) · chats: ${chatIds.join(', ')}`);
