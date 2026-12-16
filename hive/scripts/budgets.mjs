// CI budgets: fails the build when Hive gets heavier than agreed, or when release notes drift apart.
//   node scripts/budgets.mjs        (from hive/, after `pnpm build`)
// Raise a limit only on purpose, in the same commit as the change that needs it, and say why.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const KB = 1024;
// Measured on 15 Dec 2026: web JS 172.5 KB gz (one chunk), CSS 22.9 KB gz, Bridge 937 KB. Limits leave ~15% room.
// Chat (15 Dec 2026): the Build pages and PowerPoint export now load on demand. What the first page load downloads
// keeps the old 200 KB limit; everything, on-demand chunks included, may reach 400 KB (pptxgenjs alone is ~120 KB gz,
// and it loads only when someone downloads a deck). CSS goes to 30 KB for the chat, panel and library styles.
// Teams and the one-page Admin panel (15 Dec 2026): all chunks together ~410 KB gz and all CSS ~46 KB, so those limits go to 460 KB and 50 KB.
// Nothing changes for the first load (still 200 KB) or for the largest chunk; these pages load only when opened.
// CSS (15 Dec 2026): measured like JS. What the first load links stays under 30 KB; page styles that load with their
// page (e.g. the AIs page) may bring everything to 45 KB.
// Files in chat (15 Dec 2026): pdf.js (~130 KB gz) loads only when someone adds a PDF. Big libraries that load only for
// one file action (pdf.js, pptxgenjs) get their own budget, so the app's own chunks keep the 460 KB limit.
const LIBS = /^(pdf|pptxgen\.es)-[\w-]+\.js$/;
// Models, Team up, project builder and Scout (16 Dec 2026): the owner raised all CSS to 64 KB; first load stays 30 KB.
// Chat overhaul (16 Dec 2026): the owner raised all CSS to 72 KB for the premium chat (lazy styles); first load stays 30 KB.
// Chat overhaul (16 Dec 2026): thinking, research, quiz/flashcards and the Team up board bring app chunks to ~462 KB gz, so 480 KB.
// Maths and diagrams (16 Dec 2026): the owner asked for KaTeX and Mermaid and to raise the budget. They load only when an
// answer has maths or a ```mermaid block, never on first load. Everything reached only through chat/maths.ts or
// chat/diagrams.ts (their own code, KaTeX, Mermaid, its parsers and per-diagram chunks, and their CSS) is measured as
// one on-demand group. A diagram loads only its own kind's chunks (a flowchart ~330 KB gz), but the group counts all
// kinds (~1060 KB gz today). Mermaid's optional ELK layout (~450 KB gz) is left out of the build (apps/web/vite.config.ts).
// Chat reading aids (16 Dec 2026): the owner raised all CSS to 80 KB and app chunks to 500 KB for selecting words to ask
// about, the chat map and more polish; first load stays 200 KB JS and 30 KB CSS.
const DG_ENTRY = /^(maths|diagrams)-[\w-]+\.js$/;
const LIMITS = { webDgGz: 1200 * KB, webLibsGz: 300 * KB, webJsGz: 200 * KB, webAllJsGz: 500 * KB, webCssGz: 30 * KB, webAllCssGz: 80 * KB, webChunkGz: 200 * KB, bridge: 1100 * KB };

const fails = [], rows = [];
const check = (name, value, limit, unit = 'KB') => {
  const ok = value <= limit;
  rows.push(`${ok ? 'ok  ' : 'OVER'} ${name.padEnd(34)} ${(value / KB).toFixed(1).padStart(7)} / ${(limit / KB).toFixed(0)} ${unit}`);
  if (!ok) fails.push(`${name} is ${(value / KB).toFixed(1)} ${unit}, over the ${(limit / KB).toFixed(0)} ${unit} budget`);
};

const assets = 'apps/web/dist/assets';
// The first load: scripts and module preloads named in index.html. The rest loads on demand.
const html = readFileSync('apps/web/dist/index.html', 'utf8');
const first = new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.(?:js|css))"/g)].map((m) => m[1]));
// Chunks reached from the first load without passing through the maths and diagram entries; the rest is that group.
const imports = (f) => [...readFileSync(join(assets, f), 'utf8').matchAll(/["'`]\.\/([\w.-]+\.js)["'`]/g)].map((m) => m[1]);
const reach = new Set(), queue = [...first].filter((f) => f.endsWith('.js'));
while (queue.length) { const f = queue.pop(); if (reach.has(f) || DG_ENTRY.test(f)) continue; reach.add(f); queue.push(...imports(f)); }
const dgCss = (f) => /^(maths|diagrams)-[\w-]+\.css$/.test(f);
let js = 0, all = 0, libs = 0, css = 0, allCss = 0, chunk = 0, dg = 0;
for (const f of readdirSync(assets)) {
  if (!/\.(js|css)$/.test(f)) continue;
  const gz = gzipSync(readFileSync(join(assets, f)), { level: 9 }).length;
  if (f.endsWith('.js')) {
    chunk = Math.max(chunk, gz);
    if (!reach.has(f)) dg += gz; else if (LIBS.test(f) && !first.has(f)) libs += gz; else all += gz;
    if (first.has(f)) js += gz;
  } else if (dgCss(f)) dg += gz; else { allCss += gz; if (first.has(f)) css += gz; }
}
if (!first.size) fails.push('index.html names no script: the first-load budget can’t be measured');
check('web JavaScript, first load, gzipped', js, LIMITS.webJsGz);
check('web JavaScript, app chunks, gzipped', all, LIMITS.webAllJsGz);
check('web file libraries (on demand), gzipped', libs, LIMITS.webLibsGz);
check('web maths & diagrams (on demand), gzipped', dg, LIMITS.webDgGz);
check('web largest chunk, gzipped', chunk, LIMITS.webChunkGz);
check('web CSS, first load, gzipped', css, LIMITS.webCssGz);
check('web CSS, all pages, gzipped', allCss, LIMITS.webAllCssGz);
check('Bridge bundle', statSync('apps/bridge/dist/hive-bridge.mjs').size, LIMITS.bridge);

// Release notes: every version in the app's "What's new" has a heading in CHANGELOG.md, and the newest one is the
// version of the packages.
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const news = readFileSync('apps/web/src/whatsnew.ts', 'utf8');
const versions = [...news.matchAll(/version: '([\d.]+)'/g)].map((m) => m[1]);
for (const v of versions) if (!changelog.includes(`## [${v}]`)) fails.push(`What's new lists ${v}, but CHANGELOG.md has no "## [${v}]" heading`);
for (const p of ['package.json', 'apps/server/package.json', 'apps/web/package.json', 'apps/bridge/package.json']) {
  const v = JSON.parse(readFileSync(p, 'utf8')).version;
  if (v !== versions[0]) fails.push(`${p} is version ${v}, but the newest What's new entry is ${versions[0]}`);
}
rows.push(`${fails.some((f) => f.includes('What')) ? 'FAIL' : 'ok  '} release notes in step (${versions.join(', ')})`);

console.log(rows.join('\n'));
if (fails.length) { console.error('\nOver budget:\n- ' + fails.join('\n- ')); process.exit(1); }
