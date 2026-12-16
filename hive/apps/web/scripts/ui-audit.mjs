#!/usr/bin/env node
// Hive UI audit: opens every page in a real browser, at desktop and phone size, in dark and light,
// and checks it against docs/hive/DESIGN-SYSTEM.md §8 (the engineering rules).
//
//   HIVE_URL=http://localhost:4100 HIVE_USER=owner HIVE_PASS='…' node scripts/ui-audit.mjs [--only=runs,settings] [--json=out.json]
//
// Needs Playwright with Chromium (PLAYWRIGHT=/path/to/playwright if it isn't installed here) and axe-core.
// Exit code 1 when a page has a blocking problem. Warnings are printed and don't fail.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
async function loadPlaywright() {
  if (process.env.PLAYWRIGHT) return import(process.env.PLAYWRIGHT);
  try { return await import('playwright'); } catch {}
  // Fall back to a global install (npm i -g playwright).
  const { execSync } = await import('node:child_process');
  const root = execSync('npm root -g').toString().trim();
  return import(`${root}/playwright/index.js`);
}
const pw = await loadPlaywright();
const { chromium, devices } = pw.chromium ? pw : pw.default;
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const BASE = process.env.HIVE_URL ?? 'http://localhost:4100';
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const only = args.only?.split(',');

/** Public pages first, then pages behind sign-in. Keep this list in step with main.tsx. */
export const PUBLIC = [['welcome', '/'], ['sign-in', '/sign-in'], ['sign-in-team', '/sign-in?team=acme'], ['sign-up', '/sign-up'], ['recover', '/recover'], ['privacy', '/privacy'], ['terms', '/terms'], ['models-public', '/models'], ['model-public', '/models/demo-large']];
export const APP = [
  ['chat-new', '/'], ['chat', '/c/' + (process.env.HIVE_CHAT ?? 'none')], ['library', '/library'], ['study', '/study'], ['extensions', '/extensions'], ['extensions-skills', '/extensions?kind=skill'], ['extensions-plugins', '/extensions?kind=plugin'], ['chat-study', '/c/' + (process.env.HIVE_STUDY ?? 'none')], ['chat-pic', '/c/' + (process.env.HIVE_PIC ?? 'none')], ['chat-maths', '/c/' + (process.env.HIVE_MATHS ?? 'none')], ['radar', '/radar'], ['team-ups', '/team-ups'], ['builder', '/make'], ['build-ws', '/make/' + (process.env.HIVE_BUILD ?? 'none')], ['build-code', '/make/' + (process.env.HIVE_BUILD ?? 'none') + '?view=code&file=order.js'], ['build-map', '/make/' + (process.env.HIVE_BUILD ?? 'none') + '?view=map'], ['build-time', '/make/' + (process.env.HIVE_BUILD ?? 'none') + '?view=timeline'], ['chat-team', '/c/' + (process.env.HIVE_TEAM ?? 'none') + '?team=tu_demo_done'], ['chat-team-review', '/c/' + (process.env.HIVE_TEAM2 ?? 'none') + '?team=tu_demo_review'], ['models', '/models'], ['scout', '/library#scout'], ['prompts', '/library?view=prompts'], ['models-free', '/models?free=1&sort=coding'], ['model', '/models/demo-large'], ['model-score-only', '/models/orion-pro'], ['models-compare', '/models/compare?keys=demo-large,kimi-k2,gemini-flash'], ['memory', '/settings/memory'], ['settings-security', '/settings/security'], ['settings-chat', '/settings/chat'], ['settings-appearance', '/settings/appearance'], ['build', '/build'], ['inbox', '/inbox'], ['runs', '/runs'], ['run', '/runs/' + (process.env.HIVE_RUN ?? 'r1')],
  ['projects', '/projects'], ['work', '/work'], ['work-new', '/work/new'], ['playbooks', '/playbooks'], ['playbook-new', '/playbooks/new'],
  ['bridges', '/bridges'], ['agents', '/agents'], ['keyring', '/keyring'], ['fuel', '/fuel'],
  ['teams', '/teams'], ['team', '/teams/acme'], ['settings', '/settings'], ['scout', '/settings/scout'], ['notifications', '/settings/notifications'], ['activity', '/settings/activity'],
  ['advanced', '/settings/advanced'], ['admin', '/admin'], ['admin-people', '/admin#people'], ['admin-usage', '/admin#usage'], ['admin-signin', '/admin#signin'], ['admin-github', '/admin#github'], ['admin-catalogs', '/admin#catalogs'],
  ['admin-backups', '/admin#backups'], ['admin-audit', '/admin#audit'], ['admin-terms', '/admin#terms'], ['admin-server', '/admin#server'], ['admin-announce', '/admin#announce'], ['admin-limits', '/admin#limits'], ['admin-reports', '/admin#reports'], ['admin-retention', '/admin#retention'], ['not-found', '/no-such-page'],
];

/** Runs inside the page. Returns rule hits for the engineering rules that axe doesn't cover. */
function pageChecks(phone) {
  const out = [];
  const add = (rule, level, el, detail) => {
    const id = el ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}` : '';
    const text = el ? (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    out.push({ rule, level, target: id, text, detail });
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"], [inert], dialog:not([open])'); };

  // 1. Nothing scrolls sideways.
  if (document.documentElement.scrollWidth > innerWidth + 1) add('no-sideways-scroll', 'error', null, `page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);

  // 2. Hit targets: ≥ 24 px everywhere, ≥ 40 px on phones (44 for the main controls). Links inside running text are exempt.
  const min = phone ? 40 : 24;
  for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=option], summary')) {
    if (!visible(el) || el.closest('p, li > small, .lede, .faint, td, dd, .crumbs, .fine') && el.tagName === 'A') continue;
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue;
    // a "stretched" link whose ::after covers its whole row has the row as its target
    if (getComputedStyle(el, '::after').position === 'absolute' && getComputedStyle(el, '::after').content !== 'none') continue;
    const r = el.getBoundingClientRect();
    if (Math.min(r.width, r.height) < min - 0.5) add('hit-target', Math.min(r.width, r.height) < 20 ? 'error' : 'warn', el, `${Math.round(r.width)}×${Math.round(r.height)} px, needs ${min}`);
  }

  // 3. Phone inputs are ≥ 16 px so iOS doesn't zoom on focus.
  if (phone) for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) {
    if (visible(el) && parseFloat(getComputedStyle(el).fontSize) < 16) add('phone-input-16px', 'error', el, getComputedStyle(el).fontSize);
  }

  // 4. Text: nothing under 11 px; "…" not "..."; no layout-breaking overflow.
  const sizes = new Map(), weights = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.trim(); const el = n.parentElement;
    if (!t || !el || !visible(el) || el.closest('svg, script, style, code, pre, .mono, kbd, textarea')) continue;
    const s = getComputedStyle(el); const fs = Math.round(parseFloat(s.fontSize) * 2) / 2;
    sizes.set(fs, (sizes.get(fs) ?? 0) + 1); weights.set(s.fontWeight, (weights.get(s.fontWeight) ?? 0) + 1);
    // What Scout made (a slide, a document) scales with its own frame: its text sizes aren't UI type.
    if (el.closest('[data-artifact]')) continue;
    if (fs < 11) add('min-text-11px', 'error', el, `${fs}px`);
    // Typeset maths sizes its symbols by TeX's rules (scripts at 70%), so only the 11 px floor applies there.
    else if (fs < 40 && !el.closest('.katex') && ![11, 12, 13, 14, 15, 16, 18, 20, 24, 26, 28, 30, 32, 34, 36, 38].includes(fs)) add('type-scale', 'warn', el, `${fs}px is off the type scale`);
    if (/\.\.\./.test(t)) add('ellipsis-char', 'warn', el, 'use “…” not "..."');
    if (/(^|\s)"[^"]+"(\s|$|[.,])/.test(t)) add('curly-quotes', 'warn', el, 'use “ ” not " "');
    if (el.scrollWidth > el.clientWidth + 2 && s.overflow === 'visible' && s.display !== 'inline' && el.clientWidth > 0 && !el.closest('.stream, table')) add('text-overflow', 'warn', el, 'text spills out of its box');
  }

  // 5. Every icon-only control has a name.
  for (const el of document.querySelectorAll('button, a[href], [role=button]')) {
    if (visible(el) && !(el.textContent || '').trim() && !el.getAttribute('aria-label') && !el.getAttribute('title') && !el.getAttribute('aria-labelledby')) add('icon-needs-label', 'error', el, 'no accessible name');
  }

  // 6. One h1 per page, and a real title.
  const h1 = [...document.querySelectorAll('h1')].filter(visible).length;
  if (h1 !== 1) add('one-h1', 'warn', null, `${h1} visible h1`);
  if (!document.title || document.title === 'Vite App') add('page-title', 'error', null, 'missing title');

  return { hits: out, sizes: [...sizes.entries()].sort((a, b) => a[0] - b[0]), weights: [...weights.keys()] };
}

const results = [];
const browser = await chromium.launch();
for (const theme of ['dark', 'light']) {
  for (const phone of [false, true]) {
    const ctx = await browser.newContext({ ...(phone ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 } }), bypassCSP: true });
    await ctx.addInitScript((t) => { try { localStorage.setItem('hive-theme', t); } catch {} }, theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const visit = async (name, path) => {
      if (only && !only.includes(name)) return;
      errors.length = 0;
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      // reveal scroll-triggered sections before measuring
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 700)); });
      await page.addScriptTag({ content: axeSource });
      const axe = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] }, resultTypes: ['violations'] });
        return r.violations.map((v) => ({ rule: 'axe:' + v.id, level: v.impact === 'critical' || v.impact === 'serious' ? 'error' : 'warn', target: String(v.nodes[0]?.target ?? ''), text: v.help, detail: `${v.nodes.length} node(s)` }));
      });
      const own = await page.evaluate(pageChecks, phone);
      for (const e of errors) own.hits.push({ rule: 'js-error', level: 'error', target: '', text: e.slice(0, 80), detail: '' });
      results.push({ page: name, theme, size: phone ? 'phone' : 'desktop', hits: [...axe, ...own.hits], sizes: own.sizes, weights: own.weights });
    };
    for (const [n, p] of PUBLIC) await visit(n, p);
    if (process.env.HIVE_USER) {
      await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
      await page.fill('#u', process.env.HIVE_USER);
      await page.fill('input[type="password"]', process.env.HIVE_PASS ?? '');
      await page.keyboard.press('Enter');
      await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 10000 });
      for (const [n, p] of APP) await visit(n, p);
    }
    await ctx.close();
  }
}
await browser.close();

// Report: one line per distinct problem, with where it happens.
const byRule = new Map();
for (const r of results) for (const h of r.hits) {
  const k = `${h.level}|${h.rule}|${h.target}|${h.detail}`;
  const e = byRule.get(k) ?? { ...h, where: new Set() };
  e.where.add(`${r.page}/${r.theme}/${r.size}`); byRule.set(k, e);
}
const list = [...byRule.values()].sort((a, b) => (a.level === b.level ? a.rule.localeCompare(b.rule) : a.level === 'error' ? -1 : 1));
const errs = list.filter((x) => x.level === 'error').length;
console.log(`Hive UI audit · ${results.length} page views · ${errs} blocking · ${list.length - errs} warnings\n`);
for (const x of list) console.log(`${x.level === 'error' ? '✗' : '·'} ${x.rule}  ${x.target}  “${x.text}”  ${x.detail}  [${[...x.where].slice(0, 4).join(', ')}${x.where.size > 4 ? ` +${x.where.size - 4}` : ''}]`);
const allSizes = new Set(results.flatMap((r) => r.sizes.map(([s]) => s)));
console.log(`\nText sizes in use: ${[...allSizes].sort((a, b) => a - b).join(', ')} px`);
if (args.json) writeFileSync(args.json, JSON.stringify({ results, list: list.map((x) => ({ ...x, where: [...x.where] })) }, null, 2));
process.exit(errs ? 1 : 0);
