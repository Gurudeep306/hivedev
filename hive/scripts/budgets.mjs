// CI budgets: fails the build when Hive gets heavier than agreed, or when release notes drift apart.
//   node scripts/budgets.mjs        (from hive/, after `pnpm build`)
// Raise a limit only on purpose, in the same commit as the change that needs it, and say why.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const KB = 1024;
// Measured on 15 Dec 2026: web JS 172.5 KB gz (one chunk), CSS 22.9 KB gz, Bridge 937 KB. Limits leave ~15% room.
const LIMITS = { webJsGz: 200 * KB, webCssGz: 27 * KB, webChunkGz: 200 * KB, bridge: 1100 * KB };

const fails = [], rows = [];
const check = (name, value, limit, unit = 'KB') => {
  const ok = value <= limit;
  rows.push(`${ok ? 'ok  ' : 'OVER'} ${name.padEnd(34)} ${(value / KB).toFixed(1).padStart(7)} / ${(limit / KB).toFixed(0)} ${unit}`);
  if (!ok) fails.push(`${name} is ${(value / KB).toFixed(1)} ${unit}, over the ${(limit / KB).toFixed(0)} ${unit} budget`);
};

const assets = 'apps/web/dist/assets';
let js = 0, css = 0, chunk = 0;
for (const f of readdirSync(assets)) {
  if (!/\.(js|css)$/.test(f)) continue;
  const gz = gzipSync(readFileSync(join(assets, f)), { level: 9 }).length;
  if (f.endsWith('.js')) { js += gz; chunk = Math.max(chunk, gz); } else css += gz;
}
check('web JavaScript, gzipped', js, LIMITS.webJsGz);
check('web largest chunk, gzipped', chunk, LIMITS.webChunkGz);
check('web CSS, gzipped', css, LIMITS.webCssGz);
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
