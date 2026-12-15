#!/usr/bin/env node
// Records every Hive-side step of the set-up guides as real video, in dark and light, from a running demo Hive:
//
//   pnpm --filter @hivedev/bridge exec tsx scripts/demo-seed.ts     (Hive on http://localhost:4500, sample data)
//   node apps/web/scripts/record-guides.mjs [--only=box-make,plan-add] [--theme=dark]
//
// Each clip is the real app being used: real pages, real dialogs, real answers from the demo's stand-ins
// (FakeGitHub, the stand-in plan program; nothing calls a real AI or GitHub). Output: apps/web/public/guides.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hands, listClips, pointerScript, record } from './guide-rec.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.HIVE_URL ?? 'http://localhost:4500';
const PASS = process.env.HIVE_PASS ?? 'demo-password-123';
const BRIDGE = join(import.meta.dirname, '..', '..', 'bridge', 'dist', 'hive-bridge.mjs');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const only = args.only?.split(',');
const themes = args.theme ? [args.theme] : ['dark', 'light'];
const H = { 'x-hive': '1', origin: BASE };

const browser = await chromium.launch();
const made = [];

async function session(user, theme) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'no-preference' });
  await ctx.addInitScript((t) => { try { localStorage.setItem('hive-theme', t); } catch { /* sandboxed frame */ } }, theme);
  await ctx.addInitScript(pointerScript);
  const r = await ctx.request.post(`${BASE}/api/auth/login`, { data: { username: user, password: PASS }, headers: H });
  if (!r.ok()) throw new Error(`Sign-in as ${user} failed: ${r.status()}`);
  const page = await ctx.newPage();
  // Leaving Hive for github.com etc. isn't part of a Hive clip: those pages come from the owner's own recordings.
  await page.route(/^https:\/\/(github\.com|api\.github\.test)\//, (route) => route.fulfill({ status: 204, body: '' }));
  return { ctx, page, api: ctx.request, h: hands(page) };
}
const want = (name) => !only || only.includes(name);
async function clip(name, user, theme, fn) {
  if (!want(name)) return;
  const s = await session(user, theme);
  try {
    await fn(s, async (rec, opts, as = name) => { if (!want(as) && as !== name) return; const out = await rec.stop(`${as}-${theme}`, opts); made.push(`${as}-${theme}`); console.log(`✓ ${out}`); });
  } finally { await s.ctx.close(); }
}
const settle = (page, ms = 700) => page.waitForLoadState('networkidle').then(() => page.waitForTimeout(ms));
const boxOf = async (loc, pad = 16) => { const b = await loc.boundingBox(); return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 }; };

for (const theme of themes) {
  // ── Cloud box (a person with no box yet) ──
  await clip('box-connect', 'meera', theme, async ({ page, api, h }, done) => {
    await api.delete(`${BASE}/api/box`, { headers: H }).catch(() => null);
    await api.delete(`${BASE}/api/box/github`, { headers: H });
    await page.goto(`${BASE}/keyring`); await settle(page);
    const card = page.locator('.cloud-box');
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    const rec = await record(page);
    await h.rest(700);
    await h.click(card.getByRole('button', { name: 'Connect GitHub' }));
    await done(rec, { crop: await boxOf(card) });
  });

  await clip('box-make', 'meera', theme, async ({ page, api, h }, done) => {
    await api.delete(`${BASE}/api/box`, { headers: H }).catch(() => null);
    // Come back from GitHub exactly as the real redirect does (the demo's GitHub is FakeGitHub).
    const { url } = await (await api.post(`${BASE}/api/box/github`, { headers: H, data: {} })).json();
    const state = new URL(url).searchParams.get('state');
    await api.get(`${BASE}/api/box/github/callback?code=box-code&state=${state}`, { maxRedirects: 0 });
    await page.goto(`${BASE}/keyring?box=connected`); await settle(page);
    const card = page.locator('.cloud-box');
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    const crop = await boxOf(card, 24);
    const rec = await record(page);
    await h.rest(900);
    await h.click(card.getByRole('button', { name: 'Make my cloud box' }));
    await card.getByText(/Being made|Starting|Pairing/).first().waitFor();
    await h.rest(1800);
    await done(rec, { crop: { ...crop, height: Math.max(crop.height, (await boxOf(card, 24)).height) } });
    await api.delete(`${BASE}/api/box`, { headers: H });
  });

  // ── Plan accounts (on the owner's laptop Bridge, with the stand-in plan program) ──
  await clip('plan-add', 'owner', theme, async ({ page, api, h }, done) => {
    const card = page.locator('.plan-accts');
    await page.goto(`${BASE}/keyring`); await settle(page);
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    let rec = await record(page);
    await h.rest(600);
    await h.click(card.getByRole('button', { name: 'Add account' }));
    const dlg = page.locator('dialog[open]');
    await h.click(dlg.getByRole('radio').first().or(dlg.getByText('Claude', { exact: true })).first());
    await h.type(dlg.getByLabel('Name'), 'Study');
    const sel = dlg.locator('select');
    if (await sel.count()) { await h.point(sel); await sel.selectOption({ label: 'laptop' }).catch(() => undefined); }
    await h.click(dlg.getByRole('button', { name: 'Add and sign in' }));
    await page.locator('dialog[open]').getByText(/Open sign-in page|Paste the code/).first().waitFor({ timeout: 20_000 });
    await h.rest(1400);
    await done(rec);

    // The same dialog, next step: paste the code from the sign-in page.
    await recordPaste(page, h, done);
    // Leave the demo as it was.
    const plans = await (await api.get(`${BASE}/api/plans`, { headers: H })).json();
    for (const p of plans.plans.filter((x) => x.label === 'Study')) await api.delete(`${BASE}/api/plans/${p.bridgeId}/${p.id}`, { headers: H });
  });

  await clip('plan-chat', 'owner', theme, async ({ page, h }, done) => {
    await page.goto(`${BASE}/`); await settle(page);
    const rec = await record(page);
    await h.rest(500);
    const pick = page.locator('select').filter({ has: page.locator('option', { hasText: 'Claude · Work' }) }).first();
    await h.click(pick);
    await pick.selectOption({ label: 'Claude · Work (paid)' }).catch(() => pick.selectOption({ index: 1 }));
    await h.type(page.locator('#chat-box'), 'Explain recursion in one line, with an example');
    await page.keyboard.press('Enter');
    await page.getByText('factorial(1) = 1').first().waitFor({ timeout: 30_000 });
    await h.rest(2200);
    await done(rec);
  });

  // ── Adding an API key (Groq; the demo answers Groq's key check itself) ──
  await clip('key-add', 'owner', theme, async ({ page, api, h }, done) => {
    await page.goto(`${BASE}/keyring`); await settle(page);
    const rec = await record(page);
    await h.rest(500);
    await h.click(page.getByRole('button', { name: 'Add source' }).first());
    const dlg = page.locator('dialog[open]');
    await h.type(dlg.getByPlaceholder(/Search/), 'groq', 90);
    await h.click(dlg.locator('.cat-item', { hasText: 'Groq' }).first());
    await h.type(dlg.locator('#sk'), 'gsk_demo7Hq2mVx9LpR4tK8nW3sZ', 28);
    await h.click(dlg.getByRole('button', { name: /Check and add/ }));
    await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 20_000 }).catch(() => undefined);
    await h.rest(1800);
    await done(rec);

    // Then use it: pick Groq in a new chat and ask something (the demo's stand-in answers).
    await page.goto(`${BASE}/`); await settle(page);
    const rec2 = await record(page);
    await h.rest(500);
    const pick = page.locator('select').filter({ has: page.locator('option', { hasText: 'Groq' }) }).first();
    await h.click(pick);
    const opt = await pick.locator('option', { hasText: 'Groq' }).first().getAttribute('value');
    await pick.selectOption(opt);
    await h.type(page.locator('#chat-box'), 'Give me three tips for a DBMS exam');
    await page.keyboard.press('Enter');
    await page.locator('.msg, [data-role="assistant"]').last().waitFor({ timeout: 30_000 }).catch(() => undefined);
    await page.waitForTimeout(4500);
    await done(rec2, undefined, 'key-chat');
    const kr = await (await api.get(`${BASE}/api/keyring`, { headers: H })).json();
    for (const e of (kr.entries ?? []).filter((x) => x.provider === 'groq')) await api.delete(`${BASE}/api/keyring/${e.id}`, { headers: H });
  });

  // ── Pairing a computer: a real Bridge pairs and connects while the dialog is open ──
  await clip('bridge-open', 'owner', theme, async ({ page, api, h }, done) => {
    await page.goto(`${BASE}/bridges`); await settle(page);
    let rec = await record(page);
    await h.rest(500);
    await h.click(page.getByRole('button', { name: /Pair/ }).first());
    const dlg = page.locator('dialog[open]');
    await dlg.getByText(/works once/).waitFor();
    await h.point(dlg.getByRole('link', { name: /hive-bridge\.mjs/ }));
    await h.rest(1200);
    await done(rec);

    // Next step on the same dialog: the pair command runs in a real terminal; Hive updates as it happens.
    const code = (await dlg.locator('.big-code').textContent()).trim();
    const home = mkdtempSync(join(tmpdir(), 'bridge-rec-'));
    const term = await terminal(page);
    rec = await record(page);
    await h.point(dlg.locator('.copybox').first());
    await term.run(`node hive-bridge.mjs pair ${new URL(BASE).host} ${code} --name "Desk PC"`, ['pair', BASE, code, '--name', 'Desk PC'], home);
    await dlg.getByText('Paired.').waitFor({ timeout: 20_000 });
    await h.rest(600);
    const live = await term.start('node hive-bridge.mjs start', ['start'], home);
    await dlg.getByText(/Connected\. Your agents/).waitFor({ timeout: 30_000 });
    await h.rest(2000);
    await done(rec, undefined, 'bridge-pair');
    live.stdout.removeAllListeners('data'); live.stderr.removeAllListeners('data'); live.kill();
    const bs = await (await api.get(`${BASE}/api/bridges`, { headers: H })).json();
    for (const b of (bs.bridges ?? []).filter((x) => x.name === 'Desk PC')) await api.delete(`${BASE}/api/bridges/${b.id}`, { headers: H });
    rmSync(home, { recursive: true, force: true });
  });

  // ── Owner: turning cloud boxes on ──
  await clip('box-app-save', 'owner', theme, async ({ page, h }, done) => {
    await page.goto(`${BASE}/settings/github`); await settle(page);
    const card = page.locator('section:has(#box-cid)').last();
    await card.locator('#box-cid').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    await card.locator('#box-cid').fill('');
    const rec = await record(page);
    await h.rest(500);
    await h.type(card.locator('#box-cid'), 'Ov23liBoxClient01', 45);
    await h.type(card.locator('#box-sec'), 'box0secret0value0abcdef0123456789', 22);
    await h.click(card.getByRole('button', { name: 'Save', exact: true }));
    await page.getByText('Cloud boxes are on').first().waitFor({ timeout: 10_000 });
    await h.rest(1500);
    await done(rec);
  });

  // ── Owner: creating Hive's GitHub App (last: it disconnects the demo's app) ──
  await clip('gh-app-start', 'owner', theme, async ({ page, api, h }, done) => {
    await api.delete(`${BASE}/api/admin/github`, { headers: H }).catch(() => null);
    // The real button posts a form to github.com; stop it there, that page is the owner's own recording.
    await page.route('https://github.com/**', (r) => r.fulfill({ status: 204, body: '' }));
    await page.goto(`${BASE}/settings/github`); await settle(page);
    const card = page.locator('section:has(#org)').last();
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    const rec = await record(page);
    await h.rest(700);
    await h.click(card.getByRole('button', { name: 'Create on GitHub', exact: true }));
    await h.rest(900);
    await done(rec, { crop: await boxOf(card) });
  });
}

async function recordPaste(page, h, done) {
  const name = 'plan-paste';
  const dlg = page.locator('dialog[open]');
  const input = dlg.getByLabel('Code from the sign-in page');
  const rec = await record(page);
  await h.rest(500);
  await h.type(input, 'GOOD-CODE', 80);
  await h.click(dlg.getByRole('button', { name: 'Sign in', exact: true }));
  await dlg.getByText('Signed in').first().waitFor({ timeout: 20_000 });
  await h.rest(1800);
  await done(rec, undefined, name);
}

/**
 * A terminal panel on the recording, showing a real Bridge process: the command and its real output, as it runs.
 * (The Bridge really pairs with and connects to this Hive.)
 */
async function terminal(page) {
  await page.evaluate(() => {
    const t = document.createElement('div');
    t.id = '__guide_term';
    t.style.cssText = 'position:fixed;right:20px;bottom:20px;width:520px;max-height:230px;overflow:hidden;z-index:2147483646;border-radius:12px;background:#15130f;color:#ece6da;font:12.5px/1.55 ui-monospace,Menlo,monospace;box-shadow:0 18px 50px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.08)';
    t.innerHTML = '<div style="padding:8px 12px;background:#211e18;color:#a59d8e;font:12px system-ui">Terminal · ~/Downloads</div><pre style="margin:0;padding:10px 12px;white-space:pre-wrap"></pre>';
    // A popover sits in the top layer, above the open dialog, like a real terminal window beside the browser.
    t.popover = 'manual';
    t.style.inset = 'auto 20px 20px auto'; t.style.margin = '0'; t.style.padding = '0'; t.style.border = '0';
    document.body.appendChild(t);
    t.showPopover();
  });
  const pre = page.locator('#__guide_term pre');
  const add = (s) => pre.evaluate((el, s) => { el.textContent += s; el.parentElement.scrollTop = 1e9; }, s).catch(() => undefined); // late output after the clip ends
  const typeCmd = async (shown) => { await add('$ '); for (const ch of shown) { await add(ch); await page.waitForTimeout(18); } await add('\n'); };
  const spawnBridge = (argv, home) => spawn(process.execPath, [BRIDGE, ...argv], { env: { ...process.env, HIVE_BRIDGE_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  return {
    async run(shown, argv, home) {
      await typeCmd(shown);
      const p = spawnBridge(argv, home);
      p.stdout.on('data', (d) => void add(String(d))); p.stderr.on('data', (d) => void add(String(d)));
      await new Promise((r) => p.on('exit', r));
    },
    async start(shown, argv, home) {
      await typeCmd(shown);
      const p = spawnBridge(argv, home);
      p.stdout.on('data', (d) => void add(String(d))); p.stderr.on('data', (d) => void add(String(d)));
      return p;
    },
  };
}

await browser.close();
listClips();
console.log(`Recorded ${made.length} clips.`);
