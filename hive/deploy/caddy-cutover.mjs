#!/usr/bin/env node
// Rewrites a Caddyfile for the cut-over: the main domain goes to the new Hive, the preview address keeps
// serving Bridges and GitHub webhooks and sends everything else to the main domain. Nothing else is touched.
//
//   node caddy-cutover.mjs <Caddyfile> <domain> <preview-domain> <port>     (writes the file in place)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MARK = '# hive: cut-over';

/** Splits a Caddyfile into top-level pieces: { kind: 'site', addrs, text } blocks and everything between them. */
export function parse(text) {
  const out = [];
  const lines = text.split('\n');
  let i = 0, loose = [];
  const flush = () => { if (loose.length) { out.push({ kind: 'text', text: loose.join('\n') }); loose = []; } };
  while (i < lines.length) {
    const line = lines[i];
    const bare = stripComment(line).trim();
    if (bare.endsWith('{')) {
      // A block starts: collect lines until the braces balance.
      const head = bare.slice(0, -1).trim();
      let depth = 0; const body = [];
      do { const l = lines[i]; depth += count(stripComment(l)); body.push(l); i++; } while (depth > 0 && i < lines.length);
      if (depth !== 0) throw new Error('The Caddyfile has unbalanced braces.');
      flush();
      const isSite = head !== '' && !head.startsWith('(');
      out.push({ kind: isSite ? 'site' : 'text', addrs: isSite ? head.split(/[\s,]+/).filter(Boolean) : [], text: body.join('\n') });
      continue;
    }
    loose.push(line); i++;
  }
  flush();
  return out;
}
function stripComment(l) { let q = false; for (let k = 0; k < l.length; k++) { if (l[k] === '"') q = !q; if (!q && l[k] === '#' && (k === 0 || /\s/.test(l[k - 1]))) return l.slice(0, k); } return l; }
function count(l) { let d = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (!q && ch === '{') d++; else if (!q && ch === '}') d--; } return d; }
/** The host of a site address: "https://hivedev.in:443" → "hivedev.in". */
export const host = (a) => a.replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '').toLowerCase();

export function siteBlock(domain, port) {
  return `${domain} {\n\t${MARK}\n\tencode gzip\n\treverse_proxy 127.0.0.1:${port} {\n\t\tflush_interval -1\n\t}\n}`;
}
export function wwwBlock(domain) {
  return `www.${domain} {\n\t${MARK}\n\tredir https://${domain}{uri} 308\n}`;
}
/** The preview address after the switch: Bridges, Bridge downloads and GitHub webhooks still work; people are sent on. */
export function previewBlock(preview, domain, port) {
  return `${preview} {\n\t${MARK}\n\tencode gzip\n\t@keep path /api/bridge/* /bridge/* /api/github/webhook\n\thandle @keep {\n\t\treverse_proxy 127.0.0.1:${port} {\n\t\t\tflush_interval -1\n\t\t}\n\t}\n\thandle {\n\t\tredir https://${domain}{uri} 308\n\t}\n}`;
}

export function cutover(text, { domain, preview, port }) {
  const parts = parse(text);
  const mine = new Set([domain, `www.${domain}`, preview]);
  let hadWww = false, placed = false;
  const out = [];
  for (const p of parts) {
    if (p.kind !== 'site') { out.push(p.text); continue; }
    const ours = p.addrs.filter((a) => mine.has(host(a)));
    if (!ours.length) { out.push(p.text); continue; }
    if (ours.some((a) => host(a) === `www.${domain}`)) hadWww = true;
    const others = p.addrs.filter((a) => !mine.has(host(a)));
    if (others.length) {
      // The block also serves other sites: keep it for them, minus our addresses.
      const lines = p.text.split('\n');
      lines[0] = lines[0].replace(stripComment(lines[0]).trim().slice(0, -1).trim(), others.join(', '));
      out.push(lines.join('\n'));
    }
    if (!placed) { out.push(siteBlock(domain, port)); placed = true; }
  }
  if (!placed) out.push(siteBlock(domain, port));
  if (hadWww) out.push(wwwBlock(domain));
  out.push(previewBlock(preview, domain, port));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, domain, preview, port] = process.argv.slice(2);
  if (!file || !domain || !preview || !/^\d+$/.test(port ?? '')) { console.error('Usage: caddy-cutover.mjs <Caddyfile> <domain> <preview-domain> <port>'); process.exit(2); }
  writeFileSync(file, cutover(readFileSync(file, 'utf8'), { domain, preview, port: Number(port) }));
}
