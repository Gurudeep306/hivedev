import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Hive } from '../app.js';

// Reads links pasted into a chat: web pages and YouTube videos (their transcript).
// Only public http(s) addresses: every hop of a redirect is checked again, and
// names that point at this machine or a private network are refused.

export type Read = { url: string; ok: boolean; kind: 'page' | 'video'; title?: string; text?: string; note?: string };
export type Lookup = (host: string) => Promise<string[]>;

const MAX_BYTES = 2_000_000;
const MAX_TEXT = 40_000;
const T = 10_000;
const UA = 'Mozilla/5.0 (compatible; hive-reader)';

export const findLinks = (text: string) => [...new Set((text.match(/https?:\/\/[^\s<>()"'`]+[^\s<>()"'`.,;:!?]/g) ?? []))].slice(0, 2);

export const defaultLookup: Lookup = async (host) => (await dnsLookup(host, { all: true, verbatim: true })).map((a) => a.address);

export function privateIp(ip: string): boolean {
  if (ip.startsWith('::ffff:')) return privateIp(ip.slice(7));
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff') || v.startsWith('64:ff9b');
}

/** Throws a plain sentence when the address may not be fetched. */
export async function checkUrl(raw: string, lookup: Lookup): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('That isn’t a full web address.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http and https links can be read.');
  if (u.username || u.password) throw new Error('Links with a password in them aren’t read.');
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('Only links on the usual web ports can be read.');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.') && !isIP(host)) throw new Error('Links to this computer or a private network aren’t read.');
  const ips = isIP(host) ? [host] : await lookup(host).catch(() => { throw new Error('That site’s name didn’t resolve.'); });
  if (!ips.length || ips.some(privateIp)) throw new Error('Links to this computer or a private network aren’t read.');
  return u;
}

async function get(hive: Hive, raw: string, lookup: Lookup, signal?: AbortSignal) {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = await checkUrl(url, lookup);
    const r = await hive.fetch(u.toString(), { redirect: 'manual', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(T)]) : AbortSignal.timeout(T), headers: { 'User-Agent': UA, Accept: 'text/html,text/plain,application/xhtml+xml,*/*;q=0.5', 'Accept-Language': 'en' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location')!, u).toString(); continue; }
    if (!r.ok) throw new Error(`The site answered ${r.status}.`);
    const type = r.headers.get('content-type') ?? '';
    if (/pdf/i.test(type)) throw new Error('That link is a PDF. Download it and attach it with + instead.');
    if (type && !/text|html|xml|json/i.test(type)) throw new Error('That link isn’t a page with text.');
    if (Number(r.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('That page is too big to read.');
    const reader = r.body?.getReader();
    if (!reader) return { url: u.toString(), body: await r.text() };
    const parts: Uint8Array[] = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); break; }
      parts.push(value);
    }
    return { url: u.toString(), body: new TextDecoder().decode(Buffer.concat(parts)) };
  }
  throw new Error('That link redirected too many times.');
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});

export function pageText(html: string): { title?: string; text: string } {
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim() || undefined;
  const main = html.match(/<(article|main)\b[\s\S]*?<\/\1>/i)?.[0] ?? html;
  const text = decode(main
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text: text.slice(0, MAX_TEXT) };
}

export const youtubeId = (raw: string) => {
  try {
    const u = new URL(raw); const h = u.hostname.replace(/^(www|m|music)\./, '');
    if (h === 'youtu.be') return u.pathname.slice(1, 12) || null;
    if (h !== 'youtube.com') return null;
    if (u.pathname === '/watch') return u.searchParams.get('v')?.slice(0, 11) ?? null;
    return u.pathname.match(/^\/(shorts|embed|live)\/([\w-]{11})/)?.[2] ?? null;
  } catch { return null; }
};

function playerJson(html: string): any {
  const i = html.indexOf('ytInitialPlayerResponse');
  if (i < 0) return null;
  const start = html.indexOf('{', i);
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < html.length && j < start + 3_000_000; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(html.slice(start, j + 1)); } catch { return null; } }
  }
  return null;
}

async function readVideo(hive: Hive, id: string, lookup: Lookup, signal?: AbortSignal): Promise<Read> {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const page = await get(hive, `${url}&hl=en`, lookup, signal);
  const p = playerJson(page.body);
  const d = p?.videoDetails ?? {};
  const title: string | undefined = d.title;
  const about = [d.author && `Channel: ${d.author}`, d.lengthSeconds && `Length: ~${Math.round(Number(d.lengthSeconds) / 60)} min`, d.shortDescription && `Description:\n${String(d.shortDescription).slice(0, 4000)}`].filter(Boolean).join('\n');
  const tracks: { baseUrl: string; languageCode?: string; kind?: string }[] = p?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track = tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ?? tracks.find((t) => t.languageCode?.startsWith('en')) ?? tracks[0];
  let transcript = '';
  if (track?.baseUrl) {
    try {
      const x = await get(hive, track.baseUrl, lookup, signal);
      transcript = decode(decode([...x.body.matchAll(/<(?:text|p)\b[^>]*>([\s\S]*?)<\/(?:text|p)>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '')).join(' '))).replace(/\s+/g, ' ').trim();
    } catch { /* fall back to the description */ }
  }
  if (!title && !transcript) return { url, ok: false, kind: 'video', note: 'YouTube didn’t share this video’s details.' };
  return {
    url, ok: true, kind: 'video', title,
    text: `${about}\n\n${transcript ? `Transcript:\n${transcript}` : '(No transcript was available. Only the title and description were read.)'}`.slice(0, MAX_TEXT),
    note: transcript ? undefined : 'No transcript, so only the title and description were read.',
  };
}

export async function readLink(hive: Hive, raw: string, opts: { lookup?: Lookup; signal?: AbortSignal } = {}): Promise<Read> {
  const lookup = opts.lookup ?? (hive as Hive & { lookup?: Lookup }).lookup ?? defaultLookup;
  const id = youtubeId(raw);
  try {
    if (id) return await readVideo(hive, id, lookup, opts.signal);
    const r = await get(hive, raw, lookup, opts.signal);
    const { title, text } = /<html|<body|<p\b/i.test(r.body) ? pageText(r.body) : { title: undefined, text: r.body.slice(0, MAX_TEXT) };
    if (text.length < 40) return { url: r.url, ok: false, kind: 'page', title, note: 'That page had almost no text (it may need JavaScript or a sign-in).' };
    return { url: r.url, ok: true, kind: 'page', title, text };
  } catch (e) {
    return { url: raw, ok: false, kind: id ? 'video' : 'page', note: e instanceof Error && !/fetch failed|aborted|timeout/i.test(e.message) ? e.message : 'The site didn’t answer in time.' };
  }
}

export const readsPrompt = (reads: Read[]) => reads.filter((r) => r.ok).map((r) =>
  `<${r.kind} url="${r.url.replace(/"/g, '')}"${r.title ? ` title="${r.title.replace(/"/g, '')}"` : ''}>\n${r.text}\n</${r.kind}>`).join('\n\n');
