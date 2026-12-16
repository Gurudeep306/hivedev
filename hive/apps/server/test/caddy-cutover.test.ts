// The cut-over's Caddyfile rewrite, on the shapes a real Caddyfile can have.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module, no types
import { cutover, parse } from '../../../deploy/caddy-cutover.mjs';

const o = { domain: 'hivedev.in', preview: 'new.hivedev.in', port: 4101 };
const sites = (t: string) => (parse(t) as { kind: string; addrs: string[] }[]).filter((p) => p.kind === 'site').map((p) => p.addrs.join(','));

const today = `{
\temail admin@example.com
}

# The old Hive
hivedev.in {
\tencode gzip
\treverse_proxy 127.0.0.1:3000
\theader {
\t\tStrict-Transport-Security "max-age=31536000"
\t}
}

new.hivedev.in {
\tencode gzip
\treverse_proxy 127.0.0.1:4101 {
\t\tflush_interval -1
\t}
}
`;

describe('Caddyfile cut-over', () => {
  it('points the domain at the new Hive and keeps the preview for Bridges and webhooks', () => {
    const out = cutover(today, o);
    expect(sites(out)).toEqual(['hivedev.in', 'new.hivedev.in']);
    expect(out).toContain('email admin@example.com'); // global options kept
    expect(out).toContain('# The old Hive');
    expect(out).not.toContain('127.0.0.1:3000');
    expect(out).toMatch(/hivedev\.in \{\n\t# hive: cut-over\n\tencode gzip\n\treverse_proxy 127\.0\.0\.1:4101/);
    expect(out).toContain('@keep path /api/bridge/* /bridge/* /api/github/webhook');
    expect(out).toContain('redir https://hivedev.in{uri} 308');
  });

  it('is the same when run twice', () => {
    const once = cutover(today, o);
    expect(cutover(once, o)).toBe(once);
  });

  it('keeps www, other sites and snippets', () => {
    const t = `(common) {\n\tencode gzip\n}\nhivedev.in, www.hivedev.in {\n\timport common\n\treverse_proxy localhost:3000\n}\nfarm.example.com {\n\treverse_proxy localhost:8000 # models\n}\n`;
    const out = cutover(t, o);
    expect(sites(out)).toEqual(['hivedev.in', 'farm.example.com', 'www.hivedev.in', 'new.hivedev.in']);
    expect(out).toContain('(common) {');
    expect(out).toContain('reverse_proxy localhost:8000 # models');
    expect(out).toContain('redir https://hivedev.in{uri} 308\n}');
    expect(cutover(out, o)).toBe(out);
  });

  it('splits a block that also serves another site', () => {
    const out = cutover(`hivedev.in, other.example {\n\treverse_proxy :3000\n}\n`, o);
    expect(sites(out)).toEqual(['other.example', 'hivedev.in', 'new.hivedev.in']);
    expect(out).toContain('other.example {\n\treverse_proxy :3000\n}');
  });

  it('understands scheme and port in addresses, and adds what is missing', () => {
    expect(sites(cutover(`https://hivedev.in:443 {\n\troot * /srv\n\tfile_server\n}\n`, o))).toEqual(['hivedev.in', 'new.hivedev.in']);
    expect(sites(cutover(`other.example {\n\trespond "hi"\n}\n`, o))).toEqual(['other.example', 'hivedev.in', 'new.hivedev.in']);
  });

  it('refuses a file with unbalanced braces', () => {
    expect(() => cutover(`hivedev.in {\n\treverse_proxy :3000\n`, o)).toThrow(/unbalanced/);
  });

  it('ignores braces inside quotes and comments', () => {
    const out = cutover(`hivedev.in {\n\trespond "}{" # {\n}\nkeep.example {\n\trespond "ok"\n}\n`, o);
    expect(sites(out)).toEqual(['hivedev.in', 'keep.example', 'new.hivedev.in']);
  });
});
