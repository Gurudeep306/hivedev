// Records what a real Hive answers, page by page, for the static demo (VITE_DEMO=1 replays it).
// Start the sample Hive first (apps/bridge/scripts/demo-seed.ts), then, from apps/web:
//   node scripts/demo-record.mjs            → src/demo/fixtures.json
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { const { execSync } = await import('node:child_process'); pw = require(`${execSync('npm root -g').toString().trim()}/playwright`); }
const BASE = process.env.HIVE_URL ?? 'http://localhost:4500';
const USER = process.env.HIVE_USER ?? 'owner', PASS = process.env.HIVE_PASS ?? 'demo-password-123';
const PAGES = ['/privacy', '/terms', '/models', '/models/demo-large', '/models/orion-pro', '/models/compare?keys=demo-large,kimi-k2,gemini-flash', '/settings/security', '/settings/chat', '/library?view=prompts', '/settings/appearance', '/radar', '/team-ups', '/make', '/study', '/', '/build', '/inbox', '/runs', '/projects', '/work', '/work/new', '/playbooks', '/playbooks/new', '/bridges', '/agents', '/keyring', '/extensions', '/fuel', '/teams', '/teams/acme',
  '/settings', '/settings/scout', '/settings/notifications', '/settings/activity', '/settings/advanced', '/admin', '/admin#people', '/admin#usage', '/admin#signin',
  '/admin#github', '/admin#catalogs', '/admin#backups', '/admin#audit', '/admin#terms', '/admin#server', '/admin#announce', '/admin#limits', '/admin#reports', '/admin#retention'];
// Never put these in a public file, even from a sample Hive. (serverKey is the server’s public key: fine.)
const SECRET = /(sk-[a-z]+-[\w-]{10,}|ghs_\w+|"(token|secret|password|setupCode)":\s*"[^"]+")/i;

const fixtures = {};
const browser = await pw.chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('response', async (r) => {
  const u = new URL(r.url());
  if (r.request().method() !== 'GET' || !u.pathname.startsWith('/api/') || u.pathname === '/api/stream' || r.status() !== 200) return;
  if (!(r.headers()['content-type'] ?? '').includes('json')) return;
  try { fixtures[u.pathname + u.search] = await r.json(); } catch { /* body gone */ }
});
const visit = async (path) => { await page.goto(BASE + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); };

await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
await page.fill('#u', USER); await page.fill('input[type="password"]', PASS);
await page.click('button:has-text("Sign in")');
await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
for (const p of PAGES) await visit(p);
const get = async (u) => (await page.request.get(BASE + u, { headers: { 'x-hive': '1' } })).json();
const runs = (await get('/api/runs')).runs ?? [];
for (const r of runs) { await visit(`/runs/${r.id}`); await visit(`/review/${r.id}`); }
for (const w of (await get('/api/work-orders')).workOrders ?? []) await visit(`/work/${w.id}`);
for (const p of (await get('/api/projects')).projects ?? []) await visit(`/projects/${p.id}`);
for (const p of (await get('/api/playbooks')).playbooks ?? []) await visit(`/playbooks/${p.id}`);
for (const c of (await get('/api/chats')).chats ?? []) await visit(`/c/${c.id}`);
for (const b of (await get('/api/builds')).builds ?? []) { await visit(`/make/${b.id}`); const d = await get(`/api/builds/${b.id}`); for (const c of d.checkpoints ?? []) await get(`/api/builds/${b.id}/checkpoints/${c.id}`).then((x) => { fixtures[`/api/builds/${b.id}/checkpoints/${c.id}`] = x; }); }
// The Manage dialog of each person in Members, and a search.
await visit('/admin#people');
for (const b of await page.locator('button:has-text("Manage")').all()) { await b.click(); await page.waitForTimeout(400); await page.keyboard.press('Escape'); }
await visit('/');
await page.keyboard.press('Control+k'); await page.keyboard.type('discount'); await page.waitForTimeout(800);
await browser.close();

const text = JSON.stringify(fixtures);
const leak = SECRET.exec(text);
if (leak) { console.error(`Refusing to write: a secret-looking value is in the answers (${leak[0].slice(0, 24)}…)`); process.exit(1); }
writeFileSync(new URL('../src/demo/fixtures.json', import.meta.url), JSON.stringify(fixtures, null, 0) + '\n');
console.log(`Recorded ${Object.keys(fixtures).length} answers (${(text.length / 1024).toFixed(0)} KB) from ${runs.length} runs.`);
