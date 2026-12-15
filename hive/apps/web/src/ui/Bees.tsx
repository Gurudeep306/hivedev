import { memo, useEffect, useMemo, useRef, useState } from 'react';

/* Bees for Hive: a small flat bee drawn in the site's own colours, a honeycomb that bees fly into and fill,
   and a tiny pair of bees that circle anything that is working right now. Everything stops for reduced motion. */

const hexPts = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

export type Cell = { id: string; x: number; y: number; k: number };

/** The comb used on the front page and the sign-in art: a band of honey that fades out like a halftone. Deterministic. */
export function combCells(W = 760, H = 900, r = 21): Cell[] {
  const w = Math.sqrt(3) * r, rh = 1.5 * r;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: Cell[] = [];
  for (let row = -1; row * rh < H + r; row++) for (let col = -1; col * w < W + w; col++) {
    const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh;
    const cy = 60 + (W - x) * 0.6 + Math.sin(x / 120) * 46, d = Math.abs(y - cy), v = Math.exp(-(d * d) / (2 * 58 * 58));
    const k = v * Math.min(1, (y / H) * 4) * Math.min(1, ((H - y) / H) * 2.4) * (0.9 + rnd() * 0.2);
    out.push({ id: `${row}:${col}`, x, y, k });
  }
  return out;
}

/** One bee, centred on 0,0, facing right. Wings flap with CSS. */
export function BeeShape({ s = 1 }: { s?: number }) {
  return (
    <g className="bee" transform={`scale(${s})`}>
      <g className="wings"><ellipse cx="-1.5" cy="-6" rx="4.2" ry="6.2" transform="rotate(-18 -1.5 -6)" /><ellipse cx="2.5" cy="-5.5" rx="3.6" ry="5.4" transform="rotate(16 2.5 -5.5)" /></g>
      <ellipse className="body" cx="0" cy="0" rx="7.2" ry="5" />
      <path className="stripe" d="M-2.6 -4.7 q1.2 4.7 0 9.4 M1.2 -4.9 q1.2 4.9 0 9.8" />
      <circle className="head" cx="7.4" cy="-0.4" r="3.1" />
      <path className="sting" d="M-7 0 l-2.6 0.4" />
    </g>
  );
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

type Flight = { x: number; y: number; fx: number; fy: number; tx: number; ty: number; cx: number; cy: number; t0: number; dur: number; rest: number; target?: Cell; a: number };

/**
 * The living comb: the same honeycomb as before, with bees that fly along gentle curves, land on cells and fill them
 * with honey. Cells near the pointer glow, and one bee drifts after the pointer while it is over the comb.
 */
export const LiveHive = memo(function LiveHive({ bees = 5, className = 'field', W = 760, H = 900 }: { bees?: number; className?: string; W?: number; H?: number }) {
  const cells = useMemo(() => combCells(W, H), [W, H]);
  const svg = useRef<SVGSVGElement>(null);
  const glow = useRef<SVGCircleElement>(null);
  const beeEls = useRef<(SVGGElement | null)[]>([]);
  const [filled, setFilled] = useState<string[]>([]);
  const pointer = useRef<{ x: number; y: number; on: boolean }>({ x: 0, y: 0, on: false });

  // cells a bee may land on: the soft edge of the band, so landings visibly grow it
  const landing = useMemo(() => cells.filter((c) => c.k > 0.06 && c.k < 0.35 && c.x > 20 && c.x < W - 20 && c.y > 30 && c.y < H - 30), [cells, W, H]);
  const start = useMemo(() => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    return Array.from({ length: bees }, () => landing[Math.floor(rnd() * landing.length)] ?? { x: W / 2, y: H / 2 });
  }, [bees, landing, W, H]);

  useEffect(() => {
    const el = svg.current;
    if (!el || reduced() || !landing.length) return;
    let raf = 0, visible = true, last = performance.now();
    const pick = (): Cell => landing[Math.floor(Math.random() * landing.length)]!;
    const plan = (f: Flight, now: number, tx: number, ty: number, target?: Cell) => {
      const dx = tx - f.x, dy = ty - f.y, dist = Math.hypot(dx, dy) || 1;
      const bend = (Math.random() - 0.5) * Math.min(260, dist * 0.8);
      Object.assign(f, { fx: f.x, fy: f.y, tx, ty, target, t0: now, dur: 1400 + dist * 6 + Math.random() * 600, rest: 0,
        cx: (f.x + tx) / 2 - (dy / dist) * bend, cy: (f.y + ty) / 2 + (dx / dist) * bend });
    };
    const now0 = performance.now();
    const fl: Flight[] = start.map((c, i) => { const f = { x: c.x, y: c.y, a: 0 } as Flight; const t = pick(); plan(f, now0 - i * 500, t.x, t.y, t); return f; });

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const dt = Math.min(64, now - last); last = now;
      fl.forEach((f, i) => {
        const g = beeEls.current[i]; if (!g) return;
        let nx = f.x, ny = f.y;
        if (i === 0 && pointer.current.on) {
          // follow the pointer lazily, hovering a little off to the side
          const tx = pointer.current.x - 26, ty = pointer.current.y - 18;
          nx = f.x + (tx - f.x) * Math.min(1, dt / 420); ny = f.y + (ty - f.y) * Math.min(1, dt / 420) + Math.sin(now / 160) * 0.6;
          f.t0 = now; f.rest = 0;
          if (Math.hypot(tx - nx, ty - ny) < 2) f.target = undefined;
        } else if (f.rest > 0) {
          f.rest -= dt; ny = f.y + Math.sin(now / 130 + i) * 0.35;
          if (f.rest <= 0) { const t = pick(); plan(f, now, t.x, t.y, t); }
        } else {
          const p = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e = ease(p), u = 1 - e;
          nx = u * u * f.fx + 2 * u * e * f.cx + e * e * f.tx + Math.sin(now / 90 + i * 2) * 0.8 * (1 - p);
          ny = u * u * f.fy + 2 * u * e * f.cy + e * e * f.ty + Math.cos(now / 110 + i) * 0.8 * (1 - p);
          if (p >= 1) {
            f.rest = 700 + Math.random() * 1300;
            const c = f.target;
            if (c) setFilled((xs) => (xs.includes(c.id) ? xs : [...xs.slice(-34), c.id]));
          }
        }
        const vx = nx - f.x, vy = ny - f.y;
        if (Math.hypot(vx, vy) > 0.15) { const want = Math.atan2(vy, vx) * 180 / Math.PI; let d = want - f.a; d = ((d + 540) % 360) - 180; f.a += d * Math.min(1, dt / 120); }
        f.x = nx; f.y = ny;
        const flip = Math.abs(((f.a % 360) + 360) % 360 - 180) < 90;
        g.setAttribute('transform', `translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.a.toFixed(1)}) scale(1 ${flip ? -1 : 1})`);
      });
    };
    raf = requestAnimationFrame(tick);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting && !document.hidden; last = performance.now(); });
    io.observe(el);
    const vis = () => { visible = !document.hidden; last = performance.now(); };
    document.addEventListener('visibilitychange', vis);
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', vis); };
  }, [landing, start]);

  const move = (e: React.PointerEvent) => {
    const el = svg.current, m = el?.getScreenCTM(); if (!el || !m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    pointer.current = { x: p.x, y: p.y, on: e.pointerType === 'mouse' };
    if (glow.current) { glow.current.setAttribute('cx', p.x.toFixed(0)); glow.current.setAttribute('cy', p.y.toFixed(0)); glow.current.style.opacity = '1'; }
  };
  const leave = () => { pointer.current.on = false; if (glow.current) glow.current.style.opacity = '0'; };
  const set = new Set(filled);
  const maskId = useMemo(() => `comb-${Math.random().toString(36).slice(2, 8)}`, []);

  return (
    <svg ref={svg} className={`${className} live-hive`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" onPointerMove={move} onPointerLeave={leave}>
      <defs>
        <mask id={maskId}>{cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, 19)} fill="#fff" />)}</mask>
        <radialGradient id={`${maskId}-g`}><stop offset="0" className="glow-a" /><stop offset="1" className="glow-b" /></radialGradient>
      </defs>
      {cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, 19)} className="cell" />)}
      <g mask={`url(#${maskId})`}><circle ref={glow} className="glow" r="120" cx="-200" cy="-200" fill={`url(#${maskId}-g)`} /></g>
      {cells.map((c) => (c.k > 0.2 ? <polygon key={c.id + 'f'} points={hexPts(c.x, c.y, 19 * Math.min(1, (c.k - 0.16) * 1.3))} className="cell f" /> : null))}
      {cells.filter((c) => set.has(c.id)).map((c) => <polygon key={c.id + 'h'} points={hexPts(c.x, c.y, 19)} className="cell f landed" style={{ transformOrigin: `${c.x}px ${c.y}px` }} />)}
      {start.map((c, i) => <g key={i} ref={(n) => { beeEls.current[i] = n; }} transform={`translate(${c.x} ${c.y})`} className="flyer"><BeeShape s={1.6} /></g>)}
    </svg>
  );
});

/** Two tiny bees circling something that is working right now. Decorative. */
export function BusyBees({ size = 22 }: { size?: number }) {
  return (
    <span className="busy-bees" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="-20 -20 40 40" width={size} height={size}>
        <g className="orbit"><g transform="translate(11 0) rotate(90)"><BeeShape s={0.95} /></g></g>
        <g className="orbit o2"><g transform="translate(-6 0) rotate(-90)"><BeeShape s={0.75} /></g></g>
      </svg>
    </span>
  );
}
