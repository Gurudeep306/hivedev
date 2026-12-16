import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BeeShape, ease, hexPts, reduced } from './Bees';

/*
 * The sign-in art: a strap of honey running diagonally across a dark comb, lit from behind.
 * Full cells hold glossy honey (a few are capped with wax); the strap's soft edge holds half-full cells.
 * Bees fly in, land on a half-full cell and top it up, and it stays full. A slow light sweep runs along the honey.
 * With the pointer over the art, the whole swarm leaves its work and circles it in loose rings (farther bees lag, so
 * they stream behind a moving pointer), and the cells under the pointer and under each bee glow honey, fading slowly
 * after it passes. Hold the pointer still and the bees land on the cells around it and fill them. On touch, a tap does
 * the same where you tap. No bee ever sits still: one working a cell fans its wings and bobs as it fills, and the cell
 * glows under it; golden dust drifts up through the honey light. Reduced motion: a still picture with two resting bees.
 * The comb and the honey are drawn once (memoised); only the bees and newly filled cells change.
 */

type Cell = { id: string; x: number; y: number; k: number; cap: boolean; i: number };
type Mode = 'work' | 'swarm' | 'land' | 'perch';
type Fill = { c: Cell; drain: boolean; at: number };
type Flight = { still?: boolean; x: number; y: number; fx: number; fy: number; tx: number; ty: number; cx: number; cy: number; t0: number; dur: number; rest: number; target?: Cell; a: number; bank: number; alt: number; mode: Mode };

const W = 900, H = 1100, R = 24;
const FULL = 0.55, EDGE = 0.24, SPILL = 0.06;
/** Centre line and half-width of the strap at x: it rises from lower left to upper right with a gentle wave. */
const lineY = (x: number) => H * 0.7 - x * 0.5 + Math.sin(x / 170) * 34;
const halfW = (x: number) => 50 + x * 0.035;
/** How full a half-full cell is, from its distance to the strap: 0.45 at the outer edge to 0.85 near the full cells (an empty cell starts at 0.25). */
const level = (k: number) => Math.max(0.25, 0.45 + ((k - EDGE) / (FULL - EDGE)) * 0.4);
/** How far the pointer's light reaches, how close a bee's own light is, and how far the bees look for cells to fill. */
const LIGHT = 92, BEE_LIGHT = 30, REACH = 150, STILL_MS = 650, DRAIN_MS = 14_000, POOL = 56;

function comb(): Cell[] {
  const w = Math.sqrt(3) * R, rh = 1.5 * R, out: Cell[] = [];
  let seed = 23; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let i = 0;
  for (let row = -1; row * rh < H + R; row++) for (let col = -1; col * w < W + w; col++) {
    const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh, d = y - lineY(x), s = halfW(x);
    const k = Math.exp(-(d * d) / (2 * s * s)) * (0.88 + rnd() * 0.24);
    out.push({ id: `${row}:${col}`, x, y, k, cap: rnd() < 0.13, i: i++ });
  }
  return out;
}

/** One glossy honey cell: the honey, a top sheen and a small highlight. Capped cells are matte wax. */
function Honey({ c, hr }: { c: Cell; hr: number }) {
  if (c.cap) return <><polygon points={hexPts(c.x, c.y, hr)} className="hy cap" /><polygon points={hexPts(c.x, c.y, hr * 0.62)} className="hy cap-in" /></>;
  return (
    <>
      <polygon points={hexPts(c.x, c.y, hr)} className="hy" />
      <polygon points={hexPts(c.x, c.y - hr * 0.1, hr * 0.78)} className="hy-shine" />
      <ellipse cx={c.x - hr * 0.3} cy={c.y - hr * 0.42} rx={hr * 0.22} ry={hr * 0.08} transform={`rotate(-28 ${c.x - hr * 0.3} ${c.y - hr * 0.42})`} className="hy-spec" />
    </>
  );
}

export const HoneyStrap = memo(function HoneyStrap({ fly = 9, beeSize = 2.5 }: { fly?: number; beeSize?: number }) {
  const cells = useMemo(comb, []);
  const hr = R * 0.9;
  const full = useMemo(() => cells.filter((c) => c.k >= FULL), [cells]);
  const edge = useMemo(() => cells.filter((c) => c.k >= EDGE && c.k < FULL && c.x > 30 && c.x < W - 30 && c.y > 40 && c.y < H - 40), [cells]);
  // two bees resting on the honey, one in each half of the strap
  const sitters = useMemo(() => [0.3, 0.7].map((f) => full.filter((c) => !c.cap).sort((a, b) => Math.abs(a.x - W * f) - Math.abs(b.x - W * f) || Math.abs(a.y - lineY(a.x)) - Math.abs(b.y - lineY(b.x)))[0]).filter(Boolean) as Cell[], [full]);
  const start = useMemo(() => Array.from({ length: fly }, (_, i) => edge[Math.floor(((i * 0.37 + 0.11) % 1) * edge.length)] ?? { x: W / 2, y: H / 2 }), [fly, edge]);
  // Honey the bees add: on the strap's edge it stays; anywhere else it drains away after a while, so the comb stays calm.
  const [filled, setFilled] = useState<Fill[]>([]);
  useEffect(() => {
    if (!filled.some((f) => f.drain)) return;
    const t = setTimeout(() => setFilled((xs) => {
      const now = performance.now(), keep = xs.filter((f) => !f.drain || now - f.at < DRAIN_MS);
      if (keep.length === xs.length) return xs;
      for (const f of xs) if (!keep.includes(f)) done.current.delete(f.c.id); // drained: the bees may fill it again
      return keep;
    }), 1000);
    return () => clearTimeout(t);
  }, [filled]);
  const [still] = useState(reduced);
  const svg = useRef<SVGSVGElement>(null);
  const glow = useRef<SVGCircleElement>(null);
  const beeEls = useRef<(SVGGElement | null)[]>([]);
  const shadowEls = useRef<(SVGEllipseElement | null)[]>([]);
  const trailEls = useRef<(SVGPathElement | null)[]>([]);
  const pointer = useRef({ x: 0, y: 0, on: false, moved: 0, until: 0 });
  const done = useRef(new Set<string>());
  const ids = useMemo(() => `hs-${Math.random().toString(36).slice(2, 8)}`, []);

  useEffect(() => {
    const el = svg.current;
    if (!el || still || !fly || !edge.length) return;
    let raf = 0, visible = true, last = performance.now();
    const P = pointer.current;
    const claimed = new Set<string>();
    const release = (f: Flight) => { if (f.target) claimed.delete(f.target.id); };
    // Bees prefer cells that still need honey (once the strap is full they just visit it). Each claims its own cell,
    // and of a few candidates takes the one farthest from the other bees, so they spread along the strap.
    let fl: Flight[] = [];
    const pick = (f?: Flight): Cell => {
      if (f) release(f);
      const open = edge.filter((c) => !done.current.has(c.id) && !claimed.has(c.id));
      const from = open.length ? open : full.filter((c) => !claimed.has(c.id));
      let best = from[0]!, bd = -1;
      for (let n = 0; n < 6; n++) {
        const c = from[Math.floor(Math.random() * from.length)]!;
        let d = Infinity;
        for (const o of fl) if (o !== f && o.target) d = Math.min(d, Math.hypot(o.target.x - c.x, o.target.y - c.y));
        if (d > bd) { bd = d; best = c; }
      }
      claimed.add(best.id);
      return best;
    };
    /** A cell near the pointer for this bee: the closest one nobody has filled or claimed, else the closest unclaimed one. */
    const near = (): Cell | undefined => {
      let best: Cell | undefined, bestFull: Cell | undefined, bd = REACH, bf = REACH;
      for (const c of cells) {
        if (claimed.has(c.id) || c.x < 20 || c.x > W - 20 || c.y < 30 || c.y > H - 30) continue;
        const d = Math.hypot(c.x - P.x, c.y - P.y);
        if (c.k < FULL && !done.current.has(c.id)) { if (d < bd) { bd = d; best = c; } } else if (d < bf) { bf = d; bestFull = c; }
      }
      return best ?? bestFull;
    };
    const plan = (f: Flight, now: number, t: Cell) => {
      const tx = t.x - 2, ty = t.y - 4, dx = tx - f.x, dy = ty - f.y, dist = Math.hypot(dx, dy) || 1, bend = (Math.random() - 0.5) * Math.min(280, dist * 0.8);
      const quick = f.mode === 'land';
      Object.assign(f, { fx: f.x, fy: f.y, tx, ty, target: t, t0: now, dur: (quick ? 500 + dist * 4 : 1500 + dist * 6) + Math.random() * (quick ? 250 : 700), rest: 0, cx: (f.x + tx) / 2 - (dy / dist) * bend, cy: (f.y + ty) / 2 + (dx / dist) * bend });
    };
    const now0 = performance.now();
    fl = start.map((c) => ({ x: c.x, y: c.y, a: 0, bank: 0, alt: 1, mode: 'work' }) as Flight);
    fl.forEach((f, i) => plan(f, now0 - i * 600, pick(f)));
    const trails: [number, number][][] = fl.map(() => []);
    const fill = (c: Cell) => { if (c.k < FULL && !done.current.has(c.id)) { done.current.add(c.id); setFilled((xs) => [...xs, { c, drain: c.k < EDGE, at: performance.now() }]); } };
    // The light under the pointer and the bees: one number per cell, eased up fast and back down slowly. Only lit cells
    // are drawn, by a small pool of polygons that move to whichever cells are lit (the comb has ~660 cells).
    const lit = new Float32Array(cells.length), shown = new Uint8Array(cells.length);
    const pts = cells.map((c) => hexPts(c.x, c.y, hr));
    const pool = [...el.querySelectorAll<SVGPolygonElement>('.lit')], slot = new Map<number, SVGPolygonElement>(), free = [...pool];
    const paint = (j: number, v: number) => {
      const q = Math.round(v * 40); // 40 steps are smooth to the eye and skip most writes
      if (q === shown[j]) return;
      shown[j] = q;
      let p = slot.get(j);
      if (!q) { if (p) { p.style.opacity = '0'; slot.delete(j); free.push(p); } return; }
      if (!p) { p = free.pop(); if (!p) return; p.setAttribute('points', pts[j]!); slot.set(j, p); }
      p.style.opacity = (q / 40).toFixed(3);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const dt = Math.min(64, now - last); last = now;
      if (P.on && P.until && now > P.until) { P.on = false; P.until = 0; }
      const rest = P.on && now - P.moved > STILL_MS;
      fl.forEach((f, i) => {
        const g = beeEls.current[i]; if (!g) return;
        let nx = f.x, ny = f.y;
        if (!P.on && f.mode !== 'work') { f.mode = 'work'; plan(f, now, pick(f)); }
        if (P.on && f.mode === 'work') { release(f); f.target = undefined; f.mode = 'swarm'; }
        if (P.on && !rest && (f.mode === 'land' || f.mode === 'perch')) { release(f); f.mode = 'swarm'; }
        if (P.on && rest && f.mode === 'swarm') { const c = near(); if (c) { claimed.add(c.id); f.mode = 'land'; plan(f, now - i * 90, c); } }
        if (f.mode === 'swarm') {
          // loose rings around the pointer, turning slowly; each bee eases in at its own pace, so the far ones trail
          const ring = 54 + (i % 3) * 26, th = (i / fl.length) * Math.PI * 2 + now * 0.00075 * (1 + (i % 3) * 0.18);
          const tx = P.x + Math.cos(th) * ring, ty = P.y + Math.sin(th) * ring * 0.72, k = Math.min(1, dt / (200 + i * 75));
          nx = f.x + (tx - f.x) * k + Math.sin(now / 120 + i * 1.7) * 0.6;
          ny = f.y + (ty - f.y) * k + Math.cos(now / 140 + i) * 0.6;
        } else if (f.rest > 0) {
          f.rest -= dt; ny = f.y + Math.sin(now / 130 + i) * 0.3;
          if (f.rest <= 0) { if (f.mode === 'perch') { release(f); f.mode = 'swarm'; } else plan(f, now, pick(f)); }
        } else {
          const p = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e = ease(p), u = 1 - e;
          nx = u * u * f.fx + 2 * u * e * f.cx + e * e * f.tx + Math.sin(now / 90 + i * 2) * 0.8 * (1 - p);
          ny = u * u * f.fy + 2 * u * e * f.cy + e * e * f.ty + Math.cos(now / 110 + i) * 0.8 * (1 - p);
          if (p >= 1) {
            const c = f.target;
            if (f.mode === 'land') { f.mode = 'perch'; f.rest = 800 + Math.random() * 900; if (c) fill(c); }
            else { f.rest = 700 + Math.random() * 700; if (c && c.k < FULL) fill(c); }
          }
        }
        const vx = nx - f.x, vy = ny - f.y, flying = Math.hypot(vx, vy) > 0.25;
        let turn = 0;
        if (Math.hypot(vx, vy) > 0.15) { const want = (Math.atan2(vy, vx) * 180) / Math.PI; let d = want - f.a; d = ((d + 540) % 360) - 180; turn = d * Math.min(1, dt / 120); f.a += turn; }
        f.bank += (Math.min(1, Math.abs(turn) / 6) - f.bank) * Math.min(1, dt / 160);
        f.x = nx; f.y = ny;
        const tr = trails[i]!;
        if (flying) tr.push([nx, ny]); else tr.shift();
        if (tr.length > 22) tr.shift();
        trailEls.current[i]?.setAttribute('d', tr.length > 1 ? 'M' + tr.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join(' L') : '');
        if (f.still !== !flying) { f.still = !flying; g.classList.toggle('resting', f.still); }
        // A soft shadow on the comb: it drifts away and fades as the bee climbs, and tucks in under it when it lands.
        f.alt += ((flying ? 1 : 0) - f.alt) * Math.min(1, dt / 260);
        shadowEls.current[i]?.setAttribute('transform', `translate(${(f.x + 4 + f.alt * 16).toFixed(1)} ${(f.y + 7 + f.alt * 24).toFixed(1)}) scale(${(1 + f.alt * 0.45).toFixed(2)})`);
        shadowEls.current[i]?.setAttribute('opacity', (0.5 - f.alt * 0.26).toFixed(2));
        const flip = Math.abs((((f.a % 360) + 360) % 360) - 180) < 90;
        // Working a cell: the bee rocks and dips its head into the honey in short pumps, never frozen.
        const pump = f.still ? Math.max(0, Math.sin(now / 150 + i * 1.9)) : 0, wig = f.still ? Math.sin(now / 230 + i * 1.3) * 7 : 0;
        const rad = (f.a * Math.PI) / 180, dip = pump * 1.6;
        g.setAttribute('transform', `translate(${(f.x + Math.cos(rad) * dip).toFixed(1)} ${(f.y + Math.sin(rad) * dip).toFixed(1)}) rotate(${(f.a + wig).toFixed(1)}) scale(1 ${((flip ? -1 : 1) * (1 - f.bank * 0.3)).toFixed(3)})`);
      });
      // Light: the pointer lights a round patch of comb; a bee with the swarm warms the cell it flies over.
      const up = Math.min(1, dt / 70), down = Math.exp(-dt / 700);
      for (let j = 0; j < cells.length; j++) {
        const c = cells[j]!;
        let t = 0;
        if (P.on) { const d = Math.hypot(c.x - P.x, c.y - P.y); if (d < LIGHT) t = Math.pow(1 - d / LIGHT, 1.4); }
        // a bee with the swarm warms the cells it passes; any bee working a cell makes that cell glow
        for (const f of fl) { if (!(f.still || (P.on && f.mode !== 'work'))) continue; const d = Math.hypot(c.x - f.x, c.y - f.y); if (d < BEE_LIGHT) t = Math.max(t, (f.still ? 0.5 : 0.38) * (1 - d / BEE_LIGHT)); }
        const v = lit[j]!;
        if (!t && !v) continue;
        const n = t > v ? v + (t - v) * up : Math.max(t, v * down);
        lit[j] = n < 0.02 ? 0 : n;
        paint(j, lit[j]!);
      }
    };
    raf = requestAnimationFrame(tick);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting && !document.hidden; last = performance.now(); });
    io.observe(el);
    const vis = () => { visible = !document.hidden; last = performance.now(); };
    document.addEventListener('visibilitychange', vis);
    // Listen on the whole art (the brand and the claim sit on top of the comb).
    const host = (el.parentElement ?? el) as HTMLElement;
    const at = (e: PointerEvent) => { const m = el.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null; };
    const glowAt = (x: number, y: number, o: string) => { const g = glow.current; if (!g) return; g.setAttribute('cx', x.toFixed(0)); g.setAttribute('cy', y.toFixed(0)); g.style.opacity = o; };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const p = at(e); if (!p) return;
      if (!P.on || Math.hypot(p.x - P.x, p.y - P.y) > 1.5) P.moved = performance.now();
      Object.assign(P, { x: p.x, y: p.y, on: true, until: 0 });
      glowAt(p.x, p.y, '1');
    };
    const leave = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; P.on = false; glowAt(P.x, P.y, '0'); };
    // a tap: the swarm flies to it, lands around it and fills cells, then goes back to work
    const tap = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const p = at(e); if (!p) return;
      Object.assign(P, { x: p.x, y: p.y, on: true, moved: performance.now() - STILL_MS + 350, until: performance.now() + 4200 });
    };
    host.addEventListener('pointermove', move); host.addEventListener('pointerleave', leave); host.addEventListener('pointerdown', tap);
    return () => {
      cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', vis);
      host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave); host.removeEventListener('pointerdown', tap);
    };
  }, [still, fly, edge, full, start, cells, hr]);

  // Everything that never changes is built once.
  const stat = useMemo(() => {
    const line = Array.from({ length: 32 }, (_, i) => { const x = -60 + (i * (W + 120)) / 31; return `${i ? 'L' : 'M'}${x.toFixed(0)} ${lineY(x).toFixed(0)}`; }).join(' ');
    const delay = (c: Cell) => ({ '--d': `${Math.round(200 + c.x * 0.9)}ms` }) as React.CSSProperties;
    return (
      <>
        <defs>
          <linearGradient id={`${ids}-top`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="fade-a" /><stop offset="1" className="fade-b" /></linearGradient>
          <linearGradient id={`${ids}-bot`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" className="fade-a" /><stop offset="1" className="fade-b" /></linearGradient>
          <radialGradient id={`${ids}-sh`}><stop offset="0" stopColor="#1a1006" stopOpacity=".75" /><stop offset=".55" stopColor="#1a1006" stopOpacity=".35" /><stop offset="1" stopColor="#1a1006" stopOpacity="0" /></radialGradient>
          <radialGradient id={`${ids}-pg`}><stop offset="0" className="pg-a" /><stop offset="1" className="pg-b" /></radialGradient>
          <filter id={`${ids}-blur`} filterUnits="userSpaceOnUse" x={-300} y={-300} width={W + 600} height={H + 600}><feGaussianBlur stdDeviation="46" /></filter>
        </defs>
        {/* light coming up from behind the honey */}
        <path d={line} className="strap-glow" filter={`url(#${ids}-blur)`} />
        {cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} className={c.k >= SPILL && c.k < EDGE ? 'cb warm' : 'cb'} style={c.k >= SPILL && c.k < EDGE ? ({ '--k': c.k.toFixed(2) } as React.CSSProperties) : undefined} />)}
        {/* half-full cells on the strap's edge */}
        {edge.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y + hr * (1 - level(c.k)) * 0.25, hr * level(c.k))} className="hy part" style={delay(c)} />)}
        {full.map((c) => <g key={c.id} className="hy-g" style={delay(c)}><Honey c={c} hr={hr} /></g>)}
        <rect className="fade" x="0" y="0" width={W} height="200" fill={`url(#${ids}-top)`} />
        <rect className="fade" x="0" y={H - 330} width={W} height="330" fill={`url(#${ids}-bot)`} />
        {still && sitters.map((c, i) => <ellipse key={'ss' + i} className="bshadow" cx={c.x + 3} cy={c.y + 5} rx="13" ry="5.5" opacity=".5" fill={`url(#${ids}-sh)`} />)}
        {still && sitters.map((c, i) => <g key={'s' + i} className="sitter" transform={`translate(${c.x - 3} ${c.y - 2}) rotate(${i ? 200 : -24})${i ? ' scale(1 -1)' : ''}`}><BeeShape s={1.5} /></g>)}
      </>
    );
  }, [cells, full, edge, hr, ids, sitters, still]);
  const motes = useMemo(() => Array.from({ length: 18 }, (_, i) => { const x = 60 + ((i * 0.618) % 1) * (W - 120); return { x, y: lineY(x) + ((i * 0.37) % 1 - 0.5) * 140, r: 1 + (i % 3) * 0.6, d: -((i * 1370) % 9000), t: 7000 + (i % 5) * 1300, dx: ((i % 4) - 1.5) * 14 }; }), []);
  // The light sweep along the honey, clipped to the honey cells (a clip is much cheaper to redraw than a mask).
  const shine = useMemo(() => (
    <>
      <defs>
        <clipPath id={`${ids}-honey`}>{full.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} />)}</clipPath>
        <linearGradient id={`${ids}-sheen`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <g clipPath={`url(#${ids}-honey)`} className="sheen-g"><rect className="sheen" x="-200" y="-200" width="260" height={H + 400} fill={`url(#${ids}-sheen)`} /></g>
      {/* golden dust drifting up through the light over the honey */}
      {motes.map((m, i) => <circle key={i} className="mote" cx={m.x} cy={m.y} r={m.r} style={{ '--md': `${m.d}ms`, '--mt': `${m.t}ms`, '--mx': `${m.dx}px` } as React.CSSProperties} />)}
    </>
  ), [full, hr, ids, motes]);

  // Three layers, so a moving bee never makes the browser redraw the comb: the comb and honey (drawn once and kept
  // as a picture), the light sweep, and a live layer with only what moves. No blur filters in the live layer.
  const box = { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': true } as const;
  return (
    <>
      <svg className="field honey-light honey-strap hs-base" {...box}>{stat}</svg>
      {!still && <svg className="field honey-strap hs-shine" {...box}>{shine}</svg>}
      <svg ref={svg} className="field honey-light honey-strap hs-live" {...box}>
        <circle ref={glow} className="pglow" r="170" cx="-400" cy="-400" fill={`url(#${ids}-pg)`} />
        {/* the light the pointer and the bees leave on the comb: a small pool of cells, moved to wherever it is lit */}
        <g className="lit-g">{Array.from({ length: POOL }, (_, i) => <polygon key={i} points="0,0" className="lit" />)}</g>
        {filled.map(({ c, drain, at }) => (
          <g key={c.id + at} className={`hy-pour${drain ? ' drain' : ''}`} style={{ '--from': level(c.k).toFixed(2), transformOrigin: `${c.x}px ${c.y}px` } as React.CSSProperties}>
            <Honey c={{ ...c, cap: false }} hr={hr} />
            <polygon points={hexPts(c.x, c.y, hr)} className="ring" />
            {/* a few golden sparks rise from the cell as it fills */}
            {[0, 1, 2, 3, 4, 5].map((k) => <circle key={k} className="spark" cx={c.x + (k - 2.5) * hr * 0.28} cy={c.y} r={1.4 + (k % 3) * 0.5} style={{ '--sd': `${k * 70}ms`, '--sy': `${-28 - (k % 3) * 14}px`, '--sx': `${(k - 2.5) * 5}px` } as React.CSSProperties} />)}
          </g>
        ))}
        {!still && start.map((_, i) => <ellipse key={'sh' + i} ref={(n) => { shadowEls.current[i] = n; }} className="bshadow" rx="15" ry="6.5" opacity="0" fill={`url(#${ids}-sh)`} />)}
        {!still && start.map((_, i) => <path key={'t' + i} ref={(n) => { trailEls.current[i] = n; }} className="trail" />)}
        {!still && start.map((c, i) => <g key={'f' + i} ref={(n) => { beeEls.current[i] = n; }} transform={`translate(${c.x} ${c.y})`} className="flyer"><BeeShape s={beeSize} /></g>)}
      </svg>
    </>
  );
});
