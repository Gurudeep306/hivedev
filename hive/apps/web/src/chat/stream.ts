import { useEffect, useRef, useState } from 'react';

/**
 * Words arrive from an AI in uneven bursts. This shows them at a steady pace instead: it never invents text and
 * never lags far behind. The bigger the backlog, the faster it catches up (about 1/8 of what's waiting each frame),
 * and it always stops on a word boundary. When streaming ends, everything shows at once.
 */
export function useSmooth(target: string, on: boolean): string {
  const [shown, setShown] = useState(target);
  const n = useRef(target.length);
  const goal = useRef(target);
  goal.current = target;
  useEffect(() => {
    if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) { n.current = goal.current.length; setShown(goal.current); return; }
    let raf = 0, last = performance.now();
    const tick = (t: number) => {
      const g = goal.current;
      if (n.current > g.length) n.current = 0; // a new answer replaced the old one
      const back = g.length - n.current;
      if (back > 0) {
        const dt = Math.min(64, t - last);
        let to = n.current + Math.max(1, Math.ceil(back * dt / 130));
        const sp = g.slice(to).search(/\s/);
        to = sp < 0 || sp > 24 ? Math.min(g.length, to) : to + sp;
        n.current = Math.min(g.length, to);
        setShown(g.slice(0, n.current));
      }
      last = t;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]);
  return on ? shown : target;
}

/**
 * Splits Markdown into blocks at blank lines (never inside a code fence or an indented continuation), so finished
 * blocks can be drawn once and only the block being written is parsed again.
 */
export function blocks(md: string): string[] {
  const out: string[] = [];
  let cur: string[] = [], fence = false, gap = false;
  for (const line of md.split('\n')) {
    if (!fence && !line.trim()) { gap = true; cur.push(line); continue; }
    if (gap && !fence && !/^\s/.test(line) && cur.some((l) => l.trim())) { out.push(cur.join('\n')); cur = []; }
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
    gap = false;
    cur.push(line);
  }
  if (cur.length) out.push(cur.join('\n'));
  return out;
}

/** The block being written may stop mid-way: close an open code fence or bold so it doesn't flash as raw text. */
export function closeOpen(md: string): string {
  let s = md;
  if ((s.match(/^\s{0,3}```/gm)?.length ?? 0) % 2) s += '\n```';
  else {
    const lastLine = s.slice(s.lastIndexOf('\n') + 1);
    if ((lastLine.match(/\*\*/g)?.length ?? 0) % 2) s += '**';
    if (((lastLine.replace(/\*\*/g, '').match(/`/g)?.length) ?? 0) % 2) s += '`';
  }
  return s;
}

/** Heading levels for the whole answer (h2 first, no skipped levels), so blocks drawn on their own still agree. */
export function headingMap(md: string): Map<number, number> {
  let fence = false;
  const used = new Set<number>();
  for (const line of md.split('\n')) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && /^\s{0,3}(#{1,6})\s/.exec(line);
    if (m) used.add(m[1]!.length);
  }
  return new Map([...used].sort().map((l, i) => [l, Math.min(6, i + 2)]));
}
