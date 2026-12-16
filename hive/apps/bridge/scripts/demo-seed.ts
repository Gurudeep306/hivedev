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
import { chatMessages, examResults, ledger, teamUps, users, type TeamPart } from '../../server/src/db/schema.js';
import { BOX_CLIENT, BOX_SECRET_VALUE, FakeGitHub, GH_API } from '../../server/test/fake-github.js';
import { connectBoxGithub, createBox, saveBoxApp } from '../../server/src/box/box.js';
import { fakeModel } from '../test/fake-model.js';
import { Link } from '../src/link.js';
import type { Config } from '../src/config.js';

import { DEMO_PAGES, demoSearch, demoStream } from './demo-chat.js';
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
  { logger: false, fetch: (async (u: RequestInfo | URL, i?: RequestInit) => demoCatalog(String(u)) ?? (String(u) === REGISTRY ? registry() : String(u).startsWith('https://api.groq.com/openai/v1/models') ? groqModels() : String(u).startsWith('https://lite.duckduckgo.com/') ? demoSearch() : DEMO_PAGES[String(u)] ? new Response(DEMO_PAGES[String(u)], { headers: { 'content-type': 'text/html' } }) : (String(u) === 'https://text.pollinations.ai/openai' || JSON.parse(typeof i?.body === 'string' ? i.body : '{}').stream) ? demoStream(JSON.parse(String(i?.body ?? '{}'))) : (await kimi.fetch(u, i)) ?? gh.fetch(u, i))) as typeof fetch });
// Demo pages are "public" without asking real DNS (the demo never reaches the internet).
(app.hive as unknown as { lookup: () => Promise<string[]> }).lookup = async () => ['93.184.216.34'];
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
// Maths and diagrams (chat 17, for the audit's chat-maths view).
{
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  await say(c.id, { text: 'Explain compound interest with a formula and a diagram' });
}
// Team ups: a finished one (business plan, 3 parts, 3 AIs each) and one waiting for your picks.
{
  const me = app.hive.db.select({ id: users.id }).from(users).all()[0]!.id;
  const day = 864e5, now = Date.now();
  const G = { source: 'Groq · Main', model: 'demo-large' }, K = { source: 'Kimi (Moonshot) · Main', model: 'kimi-k2' }, H = { source: 'Hive free', model: 'openai' };
  const part = (title: string, texts: [string, string, string], pick: number, why: string, by: TeamPart['by'] = 'judge'): TeamPart => ({
    title, state: 'done', pick, by, judge: by === 'judge' ? { ...G, why } : undefined,
    cands: [G, K, H].map((w, i) => ({ ...w, ok: true, text: texts[i], ms: [4200, 9800, 6100][i]! + title.length * 40 })),
  });
  const made = [
    part('Market and customers', ['## Who buys\nOffice workers in Baner and Hinjewadi buy breakfast on the way in: about **2,400** walk past before 10 am. Students want cheap snacks after 4 pm.\n\n| Group | Spend | When |\n|---|---|---|\n| Office workers | ₹120–180 | 8–10 am |\n| Families | ₹400+ | Weekends |\n| Students | ₹60–90 | 4–7 pm |', '## Customers\nThree groups matter: office workers, families on weekends and students. Office workers are the biggest by volume and come every day; families spend the most per visit.', 'Customers are local people and office workers who like fresh bread.'], 0, 'It sizes each group with spend and timing, which the plan needs.'),
    part('Costs and pricing', ['## Start-up costs\nOven and proofer ₹3.2 lakh, fit-out ₹2.5 lakh, deposit ₹1.2 lakh.', '## Costs\n| Item | One-time | Monthly |\n|---|---|---|\n| Deck oven + proofer | ₹3,20,000 | — |\n| Fit-out | ₹2,50,000 | — |\n| Rent (400 sq ft) | ₹1,20,000 | ₹60,000 |\n| Staff (3) | — | ₹54,000 |\n| Ingredients | — | ~₹70,000 |\n\nPrice a loaf at ₹70 (cost ₹28), a croissant at ₹90 (cost ₹31). Break-even near **190 items a day**.', 'Costs include rent, staff and ingredients. Price items to make a profit.'], 1, 'Only one has monthly costs and a break-even point.'),
    part('Launch steps', ['## First 90 days\n1. FSSAI licence and shop act (weeks 1–3).\n2. Soft launch for offices nearby with a ₹49 breakfast box.\n3. Instagram and Google Maps listing before day one.\n4. Week 6: add a weekend family brunch.', '## Launch\nGet licences, hire bakers, then open with a discount.', '## Launch plan\nRegister, set up social media, open with offers, and review sales after a month.'], 0, 'It gives dated steps with a real first offer.', 'you'),
  ];
  const ask = 'Write a complete business plan for a small bakery in Pune';
  const c = (await api('POST', '/api/chats')).chat;
  chatIds.push(c.id);
  const at = now - 2 * day;
  app.hive.db.insert(chatMessages).values({ id: 'cm_demo_tu_q', chatId: c.id, role: 'user', text: ask, meta: { mode: 'teamup' }, at }).run();
  const answer = `# Bakery plan: Baner, Pune\n\n${made[0]!.cands[0]!.text}\n\n${made[1]!.cands[1]!.text}\n\n${made[2]!.cands[0]!.text}`;
  app.hive.db.insert(chatMessages).values({ id: 'cm_demo_tu_a', chatId: c.id, role: 'assistant', text: answer, meta: { mode: 'teamup', teamup: 'tu_demo_done', source: G.source, model: G.model, swarm: made.map((p) => ({ title: p.title, source: p.cands[p.pick!]!.source, state: 'done' as const })) }, at: at + 60_000 }).run();
  await api('PATCH', `/api/chats/${c.id}`, { title: 'Bakery business plan' });
  app.hive.db.insert(teamUps).values({ id: 'tu_demo_done', userId: me, chatId: c.id, ask, how: 'all', state: 'done', parts: made, merge: G, messageId: 'cm_demo_tu_a', createdAt: at, updatedAt: at + 60_000, finishedAt: at + 60_000 }).run();
  const c2 = (await api('POST', '/api/chats')).chat;
  chatIds.push(c2.id);
  const ask2 = 'Write a detailed one-week study plan for DBMS normalisation';
  app.hive.db.insert(chatMessages).values({ id: 'cm_demo_tu_q2', chatId: c2.id, role: 'user', text: ask2, meta: { mode: 'teamup' }, at: now - 3600_000 }).run();
  await api('PATCH', `/api/chats/${c2.id}`, { title: 'DBMS normalisation week' });
  const review = [
    part('Days 1–3: 1NF to 3NF', ['**Day 1:** atomic values and repeating groups, with 5 tables to fix.\n**Day 2:** functional dependencies.\n**Day 3:** 2NF and 3NF with the student–course example.', 'Read the textbook chapter and do exercises.', 'Learn 1NF, 2NF and 3NF over three days with examples.'], 0, 'It has a task per day with a worked example.'),
    part('Days 4–7: BCNF and practice', ['**Day 4:** BCNF and where 3NF falls short.', '**Day 4:** BCNF.\n**Day 5:** lossless joins.\n**Day 6:** 20 past-paper questions.\n**Day 7:** a timed mock and fix mistakes.', 'Practise BCNF and past papers.'], 1, 'It covers all four days, ending in a timed mock.'),
  ];
  app.hive.db.insert(teamUps).values({ id: 'tu_demo_review', userId: me, chatId: c2.id, ask: ask2, how: 'step', state: 'review', parts: review, merge: null, createdAt: now - 3600_000, updatedAt: now - 3500_000 }).run();
  await api('POST', '/api/teamups/recipes', { name: 'Business plan', parts: ['Market and customers', 'Costs and pricing', 'Launch steps'] });
}
let buildId = '';
// Builder: a bakery site the AI is working on (an open task), plus a Python report and a web app.
{
  const wait = async (id: string) => { for (let i = 0; i < 400; i++) { if (!(await api('GET', `/api/builds/${id}`)).live) return; await new Promise((r) => setTimeout(r, 25)); } };
  await api('POST', '/api/builds', { from: 'template', kind: 'python', name: 'Sales report' });
  await api('POST', '/api/builds', { from: 'template', kind: 'app', name: 'Notes app' });
  const { id } = await api('POST', '/api/builds', { from: 'template', kind: 'site', name: 'Crumb & Co. bakery' });
  buildId = id;
  await api('POST', `/api/builds/${id}/ask`, { text: 'Make this a site for my home bakery Crumb & Co. in Baner: a menu with prices, hours and an order form', refs: [] });
  await wait(id);
  await api('POST', `/api/builds/${id}/ask`, { text: 'Add an order total with ₹40 delivery under ₹500, and a test for it', refs: [{ kind: 'element', path: 'section#order', text: '<section id="order" class="contact">…</section>' }] });
  await wait(id);
  await api('PATCH', `/api/builds/${id}`, { repo: 'acme/docs', installationId: gh.installations[0]!.id });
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
// Project notes on the folder, a few shared prompts and two scheduled asks, so those screens aren't empty.
await api('PUT', `/api/chat/folders/${encodeURIComponent('Biology class')}/notes`, { text: 'Semester 3 biology. Exam on 12 Jan. Explain with diagrams and short examples; quiz me at the end.' });
for (const p of [
  { title: 'Viva practice', text: 'Ask me 5 viva questions on my final-year project, one at a time. Wait for my answer, then tell me what a strong answer would add.', tag: 'Study' },
  { title: 'Explain like a senior', text: 'Explain this the way a helpful final-year senior would: plain words, one example from campus life, then the formal definition.', tag: 'Study' },
  { title: 'Code review, kindly', text: 'Review this code. List only what matters: bugs first, then risky parts, then one or two clean-ups. Show fixed lines.', tag: 'Code' },
  { title: 'Polite email to a professor', text: 'Write a short, polite email to my professor asking for an extension. Reason: ___. Keep it under 120 words.', tag: 'Writing' },
]) await api('POST', '/api/prompts', p);
await api('POST', '/api/chat/schedules', { text: 'Give me one GATE DBMS question with the answer hidden at the end.', every: 'daily', minute: 8 * 60 });
await api('POST', '/api/chat/schedules', { text: 'Summarise this week in AI for a student, in 5 bullet points.', every: 'weekly', minute: 18 * 60, weekday: 0 });
console.log(`Demo Hive on ${origin} · owner / ${PASSWORD} · runs: ${shipped} (done), ${waiting} (merge), ${asks} (question) · build: ${buildId} · chats: ${chatIds.join(', ')}`);
