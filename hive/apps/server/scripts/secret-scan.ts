// Scans files for secrets with the same rules as a run's secret check.
//   npx tsx scripts/secret-scan.ts <root> [file ...]     (no files: every file git tracks under <root>)
// Exits 1 and lists each hit (file, line, kind: never the value) if anything is found.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { secretScan, type FileDiff } from '../src/pipeline/checks.js';

const [root = '.', ...given] = process.argv.slice(2);
const files = given.length ? given : execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
/** Test fixtures carry fake keys on purpose, to prove the scanner catches them. Listed here, so each one is a decision. */
const FIXTURES = new Set([
  'hive/apps/server/test/checks.test.ts', 'hive/apps/bridge/test/fake-github.ts', 'hive/apps/server/test/fake-github.ts', 'hive/apps/bridge/test/pipeline.test.ts',
  'hive/apps/bridge/test/fake-agent.mjs', // AWS's documented example key, one letter changed: the fake Copilot "leaks" it
  'hive/apps/server/test/control.test.ts', // a fake GitHub manifest answer with a dummy PEM
  'hive/apps/server/test/vault-audit-stream.test.ts', // made-up values stored in the vault
]);
const diffs: FileDiff[] = [];
for (const f of files) {
  const p = join(root, f);
  let st; try { st = statSync(p); } catch { continue; }
  if (!st.isFile() || st.size > 2_000_000) continue;
  const buf = readFileSync(p);
  if (buf.includes(0)) continue; // binary
  const lines = buf.toString('utf8').split('\n');
  diffs.push({ path: f, deleted: false, added: lines, removed: [], addedAt: lines.map((_, i) => i + 1) });
}
const hits = secretScan(diffs);
const real = hits.filter((h) => ![...FIXTURES].some((x) => h.file.endsWith(x.replace(/^hive\//, '')) || h.file === x));
const fixtures = hits.length - real.length;
for (const h of real) console.log(`${h.file}:${h.line}  ${h.kind}`);
console.log(`${diffs.length} files scanned: ${real.length} secret${real.length === 1 ? '' : 's'} found${fixtures ? `, ${fixtures} in test fixtures (fake on purpose)` : ''}.`);
process.exit(real.length ? 1 : 0);
