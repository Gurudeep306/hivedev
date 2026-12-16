import type { Hive } from '../app.js';
import { checkUrl, defaultLookup, type Lookup } from '../chat/read.js';

// Extension and plugin pictures, fetched by the server and kept in memory so a visitor's browser
// never calls another site. Only public https addresses, every redirect hop checked again,
// only small pictures (≤ 200 KB, a picture type), and misses are remembered too.

const MAX = 200_000;
const KEEP = 7 * 864e5, MISS = 864e5, SIZE = 800;
const TYPES = /^image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon|avif)$/;
type Hit = { type: string; body: Buffer; at: number } | { miss: true; at: number };
const cache = new Map<string, Hit>();

/** The GitHub user or organization behind a source link, if there is one. */
export function githubOwner(url?: string | null): string | null {
  const m = url?.match(/^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))(?:[/?#]|$)/);
  return m && !['orgs', 'apps', 'topics', 'features', 'marketplace', 'sponsors'].includes(m[1]!.toLowerCase()) ? m[1]! : null;
}

/** Where an entry's picture comes from: its own icon, else its GitHub owner's avatar. */
export function iconFrom(e: { icon?: string; source?: string }): string | null {
  if (e.icon?.startsWith('https://')) return e.icon;
  const o = githubOwner(e.source);
  return o ? `https://github.com/${o}.png?size=96` : null;
}

async function pull(hive: Hive, raw: string, lookup: Lookup): Promise<{ type: string; body: Buffer } | null> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = await checkUrl(url, lookup);
    if (u.protocol !== 'https:') return null;
    const r = await hive.fetch(u.toString(), { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'hive-icons', Accept: 'image/*' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location')!, u).toString(); continue; }
    if (!r.ok) return null;
    const type = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!TYPES.test(type) || Number(r.headers.get('content-length') ?? 0) > MAX) return null;
    const body = Buffer.from(await r.arrayBuffer());
    if (body.length === 0 || body.length > MAX) return null;
    if (type === 'image/svg+xml' && /<script|on[a-z]+\s*=|javascript:|<foreignObject/i.test(body.toString('utf8'))) return null;
    return { type, body };
  }
  return null;
}

/** The picture for `key` from `url`, cached; null when there is none worth showing. */
export async function iconFor(hive: Hive, key: string, url: string): Promise<{ type: string; body: Buffer } | null> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < ('miss' in hit ? MISS : KEEP)) return 'miss' in hit ? null : hit;
  const lookup = (hive as Hive & { lookup?: Lookup }).lookup ?? defaultLookup;
  const got = await pull(hive, url, lookup).catch(() => null);
  if (cache.size >= SIZE) cache.delete(cache.keys().next().value!);
  cache.delete(key);
  cache.set(key, got ? { ...got, at: now } : { miss: true, at: now });
  return got;
}
export const resetIcons = () => cache.clear();
