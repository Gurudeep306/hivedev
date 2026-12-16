import { useEffect, useState } from 'react';

// Pictures from the free picture service, fetched one at a time from your browser. The service allows one picture
// every ~45 s per network, so Hive queues them, waits when the service says so (showing the real countdown it sends),
// and keeps each picture it got so the strip, the chat and Download reuse it instead of asking again.

export type Shape = 'square' | 'wide' | 'tall';
export const SHAPES: Record<Shape, { label: string; w: number; h: number }> = {
  square: { label: 'Square', w: 1024, h: 1024 },
  wide: { label: 'Wide', w: 1344, h: 768 },
  tall: { label: 'Tall', w: 768, h: 1344 },
};
export type PicReq = { prompt: string; seed: number; shape: Shape };
export type Pic = {
  state: 'queued' | 'wait' | 'paint' | 'ok' | 'fail';
  /** When it was asked for, when the request went out, and when the service said to try again. */
  asked: number; sent?: number; retryAt?: number;
  url?: string; blob?: Blob; ms?: number; w?: number; h?: number; bytes?: number;
  note?: string; tries: number;
  /** How many times it had to wait for the service. */
  waits?: number;
};

const GAP_MS = 45_000;
const LAST = 'hive.pic.last';
const cache = new Map<string, Pic>();
const subs = new Map<string, Set<() => void>>();
const queue: string[] = [];
let busy = false;

export const picKey = (r: PicReq) => `${r.shape}:${r.seed}:${r.prompt.trim().slice(0, 600)}`;
export const picUrl = (r: PicReq) => {
  const { w, h } = SHAPES[r.shape];
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(r.prompt.trim().slice(0, 600))}?width=${w}&height=${h}&seed=${r.seed}&nologo=true`;
};
export const seedOf = (s: string) => Math.abs([...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 100000;

const set = (k: string, p: Partial<Pic>) => { cache.set(k, { ...cache.get(k)!, ...p }); subs.get(k)?.forEach((f) => f()); };
const lastAt = () => Number(localStorage.getItem(LAST) ?? 0) || 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** "Retry after 35s" in the service's own words, or its Retry-After header. */
export function retryMs(body: string, header: string | null): number | null {
  const m = body.match(/retry after (\d+)\s*s/i);
  if (m) return Number(m[1]) * 1000;
  const h = Number(header);
  return Number.isFinite(h) && h > 0 ? h * 1000 : null;
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const k = queue[0]!;
      const p = cache.get(k)!;
      const r = (p as Pic & { req: PicReq }).req;
      // Our own last picture on this device: wait out the service's gap first rather than be refused.
      const free = lastAt() + GAP_MS - Date.now();
      if (free > 0 && p.tries === 0) { set(k, { state: 'wait', waits: (p.waits ?? 0) + 1, retryAt: Date.now() + free, note: 'The free service makes one picture every ~45 s.' }); await sleep(free); }
      set(k, { state: 'paint', sent: Date.now(), retryAt: undefined, note: undefined, tries: p.tries + 1 });
      try {
        const res = await fetch(picUrl(r));
        if (res.status === 402 || res.status === 429) {
          const wait = retryMs(await res.text().catch(() => ''), res.headers.get('retry-after')) ?? 20_000;
          if (cache.get(k)!.tries >= 6) { set(k, { state: 'fail', note: 'The free picture service stayed busy. Try again in a few minutes.' }); queue.shift(); continue; }
          set(k, { state: 'wait', waits: (cache.get(k)!.waits ?? 0) + 1, retryAt: Date.now() + wait, note: 'The free service asked Hive to wait before the next picture.' });
          await sleep(wait + 500);
          continue;
        }
        const type = res.headers.get('content-type') ?? '';
        if (!res.ok || !type.startsWith('image/')) throw new Error(`The picture service answered ${res.status}.`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const img = new Image(); img.src = url;
        await img.decode().catch(() => undefined);
        localStorage.setItem(LAST, String(Date.now()));
        set(k, { state: 'ok', url, blob, bytes: blob.size, ms: Date.now() - cache.get(k)!.sent!, w: img.naturalWidth || undefined, h: img.naturalHeight || undefined });
      } catch (e) {
        set(k, { state: 'fail', note: (e as Error).message.includes('service') ? (e as Error).message : 'Couldn’t reach the picture service. Check your connection and try again.' });
      }
      queue.shift();
    }
  } finally { busy = false; }
}

/** Asks for a picture (once per prompt, seed and shape) and returns where it is. */
export function request(r: PicReq) {
  const k = picKey(r);
  const old = cache.get(k);
  if (old && old.state !== 'fail') return k;
  cache.set(k, { state: 'queued', asked: Date.now(), tries: 0, req: r } as Pic);
  queue.push(k);
  subs.get(k)?.forEach((f) => f());
  void pump();
  return k;
}

/** A picture's state; `ask` false only watches (the chat shows a picture once the panel got it). */
export function usePicture(r: PicReq | null, ask = true): Pic | undefined {
  const k = r ? picKey(r) : '';
  const [, tick] = useState(0);
  useEffect(() => {
    if (!r) return;
    const f = () => tick((n) => n + 1);
    if (!subs.has(k)) subs.set(k, new Set());
    subs.get(k)!.add(f);
    if (ask) request(r);
    f();
    return () => { subs.get(k)?.delete(f); };
  }, [k, ask]); // eslint-disable-line react-hooks/exhaustive-deps
  return r ? cache.get(k) : undefined;
}

/** Ticks every 250 ms while on, for live timers. */
export function useClock(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(i); }, [on]);
  return now;
}

export const kb = (n?: number) => (n == null ? '' : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
