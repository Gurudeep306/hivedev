/**
 * The static demo (VITE_DEMO=1): no server. GETs are answered from fixtures.json, which a real Hive answered
 * (scripts/demo-record.mjs against the sample Hive in apps/bridge/scripts/demo-seed.ts). Nothing can be changed.
 */
import { ApiError } from '../api';
import fixtures from './fixtures.json';

const F = fixtures as Record<string, unknown>;
/** The same shape with every list empty: for a search or a "newer than" query the recording doesn't have. */
const emptied = (v: unknown): unknown => Array.isArray(v) ? [] : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptied(x)])) : v;

export async function replay<T>(method: string, url: string): Promise<T> {
  await new Promise((r) => setTimeout(r, 120)); // a real network takes a moment; loading states show briefly
  if (method !== 'GET') throw new ApiError(403, 'demo', 'This is a demo with sample data, so nothing is saved. Install Hive to use it for real.');
  const u = new URL(url, 'http://demo');
  const exact = F[u.pathname + u.search];
  if (exact !== undefined) return structuredClone(exact) as T;
  const same = Object.keys(F).find((k) => k.split('?')[0] === u.pathname);
  const after = Number(u.searchParams.get('after') ?? 0);
  if (same && (u.pathname === '/api/search' || after > 0)) return emptied(F[same]) as T;
  if (same) return structuredClone(F[same]) as T;
  throw new ApiError(404, 'demo', 'This part isn’t in the demo.');
}
