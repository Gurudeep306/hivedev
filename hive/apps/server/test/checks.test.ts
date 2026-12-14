import { describe, expect, it } from 'vitest';
import { coverageFrom, parseDiff, readiness, secretScan, testGuard } from '../src/pipeline/checks.js';

const d = (path: string, removed: string[], added: string[], deleted = false) =>
  [`diff --git a/${path} b/${path}`, deleted ? 'deleted file mode 100644' : '', `--- a/${path}`, `+++ b/${path}`, `@@ -1,${removed.length} +10,${added.length} @@`, ...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)].filter(Boolean).join('\n');

describe('test guard', () => {
  it('passes a change that only adds tests', () => {
    expect(testGuard(parseDiff(d('test/a.test.js', [], ["it('works', () => {", '  expect(1).toBe(1);', '});'])))).toEqual([]);
  });
  it('catches skips, removed cases, fewer assertions, deleted tests and CI changes', () => {
    const diff = [
      d('test/a.test.js', ["it('a', () => {", '  expect(a).toBe(1);', "it('b', () => {"], ["it.skip('a', () => {"]),
      d('tests/test_old.py', ['def test_x():', '    assert x'], [], true),
      d('.github/workflows/ci.yml', ['  run: npm test'], ['  run: echo ok']),
      d('src/x_test.go', [], ['\tt.Skip("later")']),
    ].join('\n');
    const kinds = testGuard(parseDiff(diff)).map((h) => `${h.kind}:${h.file}`);
    expect(kinds).toEqual(['fewer-tests:test/a.test.js', 'skip:test/a.test.js', 'fewer-assertions:test/a.test.js', 'deleted-test:tests/test_old.py', 'test-config:.github/workflows/ci.yml', 'skip:src/x_test.go']);
  });
  it('checks coverage against the floor', () => {
    expect(coverageFrom([null, 'All good', 'Coverage: 78.5%'])).toBe(78.5);
    expect(testGuard([], { floor: 80, found: 78.5 })[0]).toMatchObject({ kind: 'coverage' });
    expect(testGuard([], { floor: 80, found: null })).toEqual([]);
  });
});

describe('secret scan', () => {
  it('finds keys in added lines with the line number, never storing the value', () => {
    const hits = secretScan(parseDiff(d('src/config.js', [], ['const a = 1;', "const key = 'AKIAIOSFODNN7EXAMPLQ';", `const t = "ghp_${'a1B2'.repeat(9)}";`, "password = 'x9$Lq2!vB7#pZ0r@Tm'"])));
    expect(hits).toEqual([{ file: 'src/config.js', line: 11, kind: 'AWS access key' }, { file: 'src/config.js', line: 12, kind: 'GitHub token' }, { file: 'src/config.js', line: 13, kind: 'Hard-coded secret' }]);
    expect(JSON.stringify(hits)).not.toContain('AKIA');
  });
  it('ignores removed lines, env lookups, placeholders and lock files', () => {
    const diff = [d('a.js', ["const key = 'AKIAIOSFODNN7EXAMPLQ';"], ['const key = process.env.KEY;', "apiKey = 'your-api-key-goes-here'"]), d('pnpm-lock.yaml', [], ['integrity: sha512-AKIAIOSFODNN7EXAMPLQ'])].join('\n');
    expect(secretScan(parseDiff(diff))).toEqual([]);
  });
  it('reads every commit in a history diff', () => {
    const hist = `commit ${'a'.repeat(40)}\n${d('k.pem', [], ['-----BEGIN RSA PRIVATE KEY-----'])}\ncommit ${'b'.repeat(40)}\n${d('k.pem', ['-----BEGIN RSA PRIVATE KEY-----'], [], true)}`;
    expect(secretScan(parseDiff(hist)).map((h) => h.kind)).toEqual(['Private key']);
  });
});

describe('merge-readiness', () => {
  it('is 100 only when every fact is good, and says why otherwise', () => {
    const good = { ciOk: true, guardHits: 0, guardApproved: false, secrets: 0, findings: [], reviewed: true, lines: 40, vulns: 0 };
    expect(readiness(good).score).toBe(100);
    const r = readiness({ ...good, ciOk: null, reviewed: false, lines: 900 });
    expect(r.score).toBe(40);
    expect(r.reasons.filter((x) => !x.ok).map((x) => x.text)).toEqual(['No CI ran on this change', 'No independent review', 'Large change (900 lines)']);
  });
});
