// Checks Hive runs on a diff itself: no model, just rules you can read.

export type FileDiff = { path: string; deleted: boolean; added: string[]; removed: string[]; addedAt: number[] };

/** Splits a unified diff into files, with the added and removed lines (and the new line number of each added line). */
export function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  let newLine = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(line);
      cur = { path: m?.[1] ?? '', deleted: false, added: [], removed: [], addedAt: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('deleted file mode')) { cur.deleted = true; continue; }
    if (line.startsWith('+++ ') || line.startsWith('--- ') || line.startsWith('index ') || line.startsWith('new file mode') || line.startsWith('similarity') || line.startsWith('rename ')) continue;
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (h) { newLine = Number(h[1]); continue; }
    if (line.startsWith('+')) { cur.added.push(line.slice(1)); cur.addedAt.push(newLine); newLine++; }
    else if (line.startsWith('-')) cur.removed.push(line.slice(1));
    else if (line.startsWith(' ')) newLine++;
  }
  return files;
}

export const isTest = (p: string) => /(^|\/)(tests?|__tests__|spec|specs)\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p) || /(_test\.(go|py)|(^|\/)test_[^/]*\.py|Tests?\.(java|kt|cs)|_spec\.rb)$/.test(p);
const TEST_CASE = /\b(it|test|describe|context)(\.each\([^)]*\))?\s*\(|^\s*def test_|^\s*func Test|@Test\b|#\[test\]|^\s*(async\s+)?def test/;
const SKIP = /\b(it|test|describe|context)\.(skip|todo|only)\s*\(|\bx(it|describe|test)\s*\(|@pytest\.mark\.(skip|skipif|xfail)|\bt\.Skip(Now|f)?\(|@Disabled\b|@Ignore\b|#\[ignore\]|\bpending\s*\(|\bself\.skipTest\(|unittest\.skip/;
const ASSERT = /\bexpect\s*\(|\bassert(Equal|True|False|That|Raises|_eq|_ne)?\b|\bshould\b|\.to(Be|Equal|Have|Throw|Match)/;
const TEST_CONFIG = /^\.github\/workflows\/|(^|\/)(jest|vitest|karma|playwright|cypress|mocha|ava)\.config\.|(^|\/)(\.mocharc|pytest\.ini|tox\.ini|setup\.cfg|\.coveragerc|codecov\.ya?ml|\.nycrc)|(^|\/)\.circleci\/|(^|\/)\.gitlab-ci\.yml$/;

export type GuardHit = { kind: 'deleted-test' | 'fewer-tests' | 'skip' | 'fewer-assertions' | 'test-config' | 'coverage'; file: string; detail: string };

/** The test guard: anything that makes tests weaker needs your approval. */
export function testGuard(files: FileDiff[], coverage?: { floor: number | null; found: number | null }): GuardHit[] {
  const hits: GuardHit[] = [];
  for (const f of files) {
    if (TEST_CONFIG.test(f.path)) hits.push({ kind: 'test-config', file: f.path, detail: 'Changed CI or test settings' });
    if (!isTest(f.path)) {
      const skips = f.added.filter((l) => SKIP.test(l)).length;
      if (skips) hits.push({ kind: 'skip', file: f.path, detail: `${skips} skip or focus marker${skips === 1 ? '' : 's'} added` });
      continue;
    }
    if (f.deleted) { hits.push({ kind: 'deleted-test', file: f.path, detail: 'Test file deleted' }); continue; }
    const cases = f.removed.filter((l) => TEST_CASE.test(l)).length - f.added.filter((l) => TEST_CASE.test(l)).length;
    if (cases > 0) hits.push({ kind: 'fewer-tests', file: f.path, detail: `${cases} test case${cases === 1 ? '' : 's'} removed` });
    const skips = f.added.filter((l) => SKIP.test(l)).length;
    if (skips) hits.push({ kind: 'skip', file: f.path, detail: `${skips} skip or focus marker${skips === 1 ? '' : 's'} added` });
    const asserts = f.removed.filter((l) => ASSERT.test(l)).length - f.added.filter((l) => ASSERT.test(l)).length;
    if (asserts > 0) hits.push({ kind: 'fewer-assertions', file: f.path, detail: `${asserts} fewer assertion${asserts === 1 ? '' : 's'}` });
  }
  if (coverage?.floor != null && coverage.found != null && coverage.found < coverage.floor) hits.push({ kind: 'coverage', file: '', detail: `Coverage ${coverage.found}% is under the project’s floor of ${coverage.floor}%` });
  return hits;
}

/** Reads "Coverage: 82.4%" from CI check titles or summaries. */
export function coverageFrom(texts: (string | null | undefined)[]): number | null {
  for (const t of texts) { const m = /coverage[^0-9%\n]{0,20}(\d{1,3}(?:\.\d+)?)\s*%/i.exec(t ?? ''); if (m) return Number(m[1]); }
  return null;
}

const SECRETS: [string, RegExp][] = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
  ['Private key', /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----/],
];
const ASSIGN = /(api[_-]?key|secret|token|passw(or)?d|client[_-]?secret|access[_-]?key)["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i;
const LOCKFILE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/;

function entropy(s: string) {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const v of n.values()) { const p = v / s.length; h -= p * Math.log2(p); }
  return h;
}

export type SecretHit = { file: string; line: number; kind: string };

/** Looks at added lines only. Values are never stored: only the file, the line and what kind of secret it looks like. */
export function secretScan(files: FileDiff[]): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const f of files) {
    if (LOCKFILE.test(f.path)) continue;
    f.added.forEach((l, i) => {
      for (const [kind, re] of SECRETS) if (re.test(l)) { hits.push({ file: f.path, line: f.addedAt[i] ?? 0, kind }); return; }
      const m = ASSIGN.exec(l);
      if (m && entropy(m[3]!) >= 3.5 && !/^(\$\{|process\.env|os\.environ|<|xxx|your[_-])/i.test(m[3]!)) hits.push({ file: f.path, line: f.addedAt[i] ?? 0, kind: 'Hard-coded secret' });
    });
  }
  return hits.slice(0, 50);
}

export const MANIFEST = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|Pipfile(\.lock)?|go\.mod|go\.sum|Cargo\.(toml|lock)|Gemfile(\.lock)?|pom\.xml|build\.gradle(\.kts)?|composer\.(json|lock))$/;

/** Merge-readiness, worked out from facts only. Each reason says what moved the score. */
export function readiness(f: { ciOk: boolean | null; guardHits: number; guardApproved: boolean; secrets: number; findings: { severity: string }[]; reviewed: boolean; lines: number; vulns: number }) {
  const reasons: { ok: boolean; text: string; points: number }[] = [];
  const add = (ok: boolean, text: string, points: number) => reasons.push({ ok, text, points: ok ? points : 0 });
  add(f.ciOk === true, f.ciOk == null ? 'No CI ran on this change' : f.ciOk ? 'CI passed' : 'CI failed', 30);
  add(f.guardHits === 0 || f.guardApproved, f.guardHits === 0 ? 'Tests were not weakened' : f.guardApproved ? `Test changes approved by you (${f.guardHits})` : `${f.guardHits} test guard hit${f.guardHits === 1 ? '' : 's'}`, 20);
  add(f.secrets === 0, f.secrets === 0 ? 'No secrets found in the change' : `${f.secrets} possible secret${f.secrets === 1 ? '' : 's'}`, 15);
  const high = f.findings.filter((x) => x.severity === 'high').length, medium = f.findings.filter((x) => x.severity === 'medium').length;
  if (!f.reviewed) add(false, 'No independent review', 20);
  else add(high === 0, high ? `${high} high-severity review finding${high === 1 ? '' : 's'}` : medium ? `Reviewed: ${medium} medium finding${medium === 1 ? '' : 's'}` : 'Reviewed: no serious findings', medium && !high ? 12 : 20);
  add(f.lines <= 400, f.lines <= 400 ? `Small enough to review (${f.lines} lines)` : `Large change (${f.lines} lines)`, 10);
  add(f.vulns === 0, f.vulns ? `${f.vulns} new dependency vulnerabilit${f.vulns === 1 ? 'y' : 'ies'}` : 'No known vulnerable dependencies added', 5);
  return { score: reasons.reduce((a, r) => a + r.points, 0), reasons: reasons.map(({ ok, text }) => ({ ok, text })) };
}
