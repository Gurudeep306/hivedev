// Opens every menu, dropdown and popover on every page and checks that what opens is fully visible:
// not cut off by the screen edge or by a box that scrolls or hides overflow. The UI audit only sees pages
// as they load; this sees them after you press things. Also reports page errors a click causes.
// Run against a running Hive, like the audit: HIVE_URL, HIVE_USER, HIVE_PASS and the HIVE_* ids it uses.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.env.HIVE_URL ?? 'http://localhost:4500';
const src = readFileSync(new URL('./ui-audit.mjs', import.meta.url), 'utf8');
// The audit's own page list, so a page added there is poked here too.
const grab = (k) => eval(src.match(new RegExp('export const ' + k + ' = (\\[[\\s\\S]*?\\]);'))[1]);
const APP = grab('APP');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const MAX = 30;

const TRIGGERS = 'button[aria-expanded="false"]:not([disabled]), [aria-haspopup]:not([disabled]):not([aria-expanded="true"])';
const POPS = '[role=menu], [role=listbox], [role=dialog], dialog[open], .cp-menu, .sp-menu, [class*="-menu"]:not(nav):not(.menu-btn), [class*="popover"], [class*="dropdown"]';

/** In the page: every visible pop-up and how much of it is hidden, by what. */
const measure = (sel) => {
  const vis = (el) => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.05 && r.width > 2 && r.height > 2; };
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!vis(el) || el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    let box = { l: 0, t: 0, r: innerWidth, b: innerHeight }, by = 'screen edge';
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.position === 'fixed' && !/(hidden|clip|auto|scroll)/.test(s.overflow)) break;
      if (/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) {
        const q = p.getBoundingClientRect();
        const nb = { l: Math.max(box.l, q.left), t: Math.max(box.t, q.top), r: Math.min(box.r, q.right), b: Math.min(box.b, q.bottom) };
        if ((nb.r - nb.l) * (nb.b - nb.t) < (box.r - box.l) * (box.b - box.t) - 1) by = `${p.tagName.toLowerCase()}.${[...p.classList].join('.')}`;
        box = nb;
      }
    }
    const w = Math.max(0, Math.min(r.right, box.r) - Math.max(r.left, box.l)), h = Math.max(0, Math.min(r.bottom, box.b) - Math.max(r.top, box.t));
    const shown = (w * h) / (r.width * r.height);
    out.push({ what: `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`, shown, by, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
  }
  return out;
};

const b = await chromium.launch();
const problems = [];
for (const view of ['desktop', 'phone']) {
  const ctx = await b.newContext(view === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem('hive.scout.nudges', '0'); });
  await ctx.request.post(BASE + '/api/auth/login', { data: { username: process.env.HIVE_USER ?? 'owner', password: process.env.HIVE_PASS ?? 'demo-password-123' }, headers: { 'x-hive': '1', origin: BASE } });
  const page = await ctx.newPage();
  // Every chat, not only the audit's few: answers differ (charts, slides, code, pictures, Team ups).
  const chats = ((await (await ctx.request.get(BASE + '/api/chats', { headers: { 'x-hive': '1' } })).json().catch(() => ({}))).chats ?? []).map((c, i) => [`chat${i}`, `/c/${c.id}`]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const [name, path] of [...APP, ...chats]) {
    if (only && !only.includes(name)) continue;
    await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(1200);
    const url = page.url();
    const before = new Set((await page.evaluate(measure, POPS)).map((p) => p.what + p.rect));
    for (const p of await page.evaluate(measure, POPS)) if (p.shown < 0.97) problems.push({ view, name, trigger: '(on load)', ...p });
    const n = Math.min(MAX, await page.locator(TRIGGERS).count());
    for (let i = 0; i < n; i++) {
      const t = page.locator(TRIGGERS).nth(i);
      if (!(await t.isVisible().catch(() => false))) continue;
      const label = ((await t.getAttribute('aria-label').catch(() => null)) ?? (await t.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (/sign out|log ?out|delete|remove|stop|undo/i.test(label)) continue;
      errors.length = 0;
      try { await t.click({ timeout: 2000 }); } catch { continue; }
      await page.waitForTimeout(300);
      if (page.url() !== url) { await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(800); continue; }
      for (const p of await page.evaluate(measure, POPS)) {
        if (before.has(p.what + p.rect)) continue;
        if (p.shown < 0.97) problems.push({ view, name, trigger: label, ...p });
      }
      for (const e of errors) problems.push({ view, name, trigger: label, what: 'page error', shown: 0, by: e.slice(0, 160) });
      await page.keyboard.press('Escape'); await page.waitForTimeout(120);
      if ((await t.getAttribute('aria-expanded').catch(() => null)) === 'true') { await t.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(120); }
      if (page.url() !== url) { await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(800); }
    }
  }
  await ctx.close();
}
await b.close();
const seen = new Set();
for (const p of problems) {
  const k = `${p.view}|${p.name}|${p.trigger}|${p.what}`;
  if (seen.has(k)) continue; seen.add(k);
  console.log(`· ${p.view.padEnd(7)} ${p.name.padEnd(18)} [${p.trigger}] ${p.what.slice(0, 50)}  ${p.what === 'page error' ? p.by : `${Math.round(p.shown * 100)}% visible, cut by ${p.by}`}`);
}
console.log(`\nUI poke: ${seen.size} problem${seen.size === 1 ? '' : 's'}`);
process.exit(seen.size ? 1 : 0);
