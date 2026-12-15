import { memo, useEffect, useMemo, useRef, useState } from 'react';

/* Bees for Hive: a realistic honeybee, a honeycomb that bees fly into and fill,
   and a tiny pair of bees that circle anything that is working right now. Everything stops for reduced motion. */

const hexPts = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

export type Cell = { id: string; x: number; y: number; k: number };

/** The comb used on the front page and the sign-in art: a band of honey that fades out like a halftone. Deterministic. */
export function combCells(W = 760, H = 900, r = 21, wide = false): Cell[] {
  const w = Math.sqrt(3) * r, rh = 1.5 * r;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: Cell[] = [];
  for (let row = -1; row * rh < H + r; row++) for (let col = -1; col * w < W + w; col++) {
    const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh;
    let k: number;
    if (wide) {
      // a band that rises from the left and swells to the right: for wide, short banners
      const cy = H * 0.7 - (x / W) * H * 0.45 + Math.sin(x / 80) * H * 0.1, d = Math.abs(y - cy), sd = H * (0.06 + (x / W) * 0.12);
      k = Math.exp(-(d * d) / (2 * sd * sd)) * Math.min(1, Math.max(0, (x / W - 0.15) * 1.6)) * (0.9 + rnd() * 0.2);
    } else {
      const cy = 60 + (W - x) * 0.6 + Math.sin(x / 120) * 46, d = Math.abs(y - cy), v = Math.exp(-(d * d) / (2 * 58 * 58));
      k = v * Math.min(1, (y / H) * 4) * Math.min(1, ((H - y) / H) * 2.4) * (0.9 + rnd() * 0.2);
    }
    out.push({ id: `${row}:${col}`, x, y, k });
  }
  return out;
}

/**
 * Shared gradients for the honeybee, mounted once on the page (inline SVGs can share defs).
 * Kept off-screen rather than display:none, which would break the gradients.
 */
export function BeeDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="hb-abd" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4c15a" /><stop offset=".45" stopColor="#d99a2b" /><stop offset="1" stopColor="#6e4210" />
        </linearGradient>
        <radialGradient id="hb-thx" cx=".45" cy=".35" r=".7">
          <stop offset="0" stopColor="#e0b067" /><stop offset=".55" stopColor="#9a6324" /><stop offset="1" stopColor="#3c240e" />
        </radialGradient>
        <radialGradient id="hb-head" cx=".6" cy=".35" r=".8">
          <stop offset="0" stopColor="#5a3a1c" /><stop offset="1" stopColor="#1c120a" />
        </radialGradient>
        <radialGradient id="hb-eye" cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#6b6158" /><stop offset=".35" stopColor="#231a14" /><stop offset="1" stopColor="#0c0806" />
        </radialGradient>
        <linearGradient id="hb-wing" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".55" /><stop offset=".6" stopColor="#d6e6f2" stopOpacity=".22" /><stop offset="1" stopColor="#b8cfe0" stopOpacity=".12" />
        </linearGradient>
        {/* Comb cells: honey lit from the top left, a glassy top sheen, and bevelled edges that follow the theme */}
        <radialGradient id="hx-honey" cx=".3" cy=".22" r=".95">
          <stop offset="0" stopColor="#ffe3a1" /><stop offset=".32" stopColor="#f6bb3c" /><stop offset=".72" stopColor="#d88d16" /><stop offset="1" stopColor="#9a5a08" />
        </radialGradient>
        <linearGradient id="hx-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hx-edge" x1=".2" y1="0" x2=".8" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--text)' }} stopOpacity=".34" /><stop offset=".55" style={{ stopColor: 'var(--text)' }} stopOpacity=".1" /><stop offset="1" style={{ stopColor: 'var(--text)' }} stopOpacity=".05" />
        </linearGradient>
        <linearGradient id="hx-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--text)' }} stopOpacity=".07" /><stop offset="1" style={{ stopColor: 'var(--text)' }} stopOpacity="0" />
        </linearGradient>
        <clipPath id="hb-abd-clip"><path d="M1 -1.6 C-1.6 -4.8 -9.6 -4.4 -12.6 -0.6 C-13.6 0.5 -13.5 1.2 -12.4 2 C-9 5.2 -1.8 5 1 1.8 Z" /></clipPath>
      </defs>
    </svg>
  );
}

/**
 * A honeybee in side view, centred on 0,0 and facing right: furry thorax, banded abdomen, big compound eye,
 * elbowed antennae, six legs with a pollen load, and two pairs of veined, see-through wings that blur as they beat.
 * Needs <BeeDefs/> somewhere on the page.
 */
export function BeeShape({ s = 1 }: { s?: number }) {
  return (
    <g className="bee hb" transform={`scale(${s * 0.82})`}>
      {/* far-side wings sit behind the body */}
      <g className="wing-far"><path d="M0.6 -3.6 C-2.5 -9.5 -9.5 -11.8 -12.6 -9.6 C-13.8 -8.4 -11 -6.4 -6.5 -4.9 C-3.6 -4 -1.2 -3.5 0.6 -3.6 Z" /></g>
      {/* legs: fore, mid, hind (with pollen basket) */}
      <g className="legs">
        <path d="M5.2 2.4 L6.4 5 L8 6.2 L8.9 6.3" />
        <path d="M3.2 3 L2.7 6.4 L3.6 8.8 L4.4 9.2" />
        <path d="M0.8 3 L-2.3 6.2 L-1.5 9.4 L-0.7 9.9" />
        <ellipse className="pollen" cx="-2" cy="7.1" rx=".85" ry="1.15" transform="rotate(-25 -2 7.1)" />
      </g>
      {/* abdomen with bands, clipped to its outline */}
      <path className="abd" d="M1 -1.6 C-1.6 -4.8 -9.6 -4.4 -12.6 -0.6 C-13.6 0.5 -13.5 1.2 -12.4 2 C-9 5.2 -1.8 5 1 1.8 Z" />
      <g clipPath="url(#hb-abd-clip)" className="bands">
        <path d="M-3.2 -6 C-2 -1 -2 2 -3.4 6 L-4.9 6 C-3.6 2 -3.6 -1 -4.8 -6 Z" />
        <path d="M-6.6 -6 C-5.4 -1 -5.4 2 -6.8 6 L-8.4 6 C-7.1 2 -7.1 -1 -8.3 -6 Z" />
        <path d="M-10 -6 C-8.9 -1 -8.9 2 -10.2 6 L-14 6 L-14 -6 Z" />
        <path className="sheen" d="M-1.5 -3.4 C-5 -4.6 -9 -3.8 -11 -1.6" />
      </g>
      <path className="sting" d="M-12.8 0.6 L-14.6 1.1" />
      {/* thorax: fuzzy */}
      <circle className="thx" cx="2.6" cy="-0.2" r="3.7" />
      <circle className="fuzz" cx="2.6" cy="-0.2" r="3.75" />
      <circle className="fuzz f2" cx="2.6" cy="-0.2" r="3.3" />
      {/* head, eye, mouth parts, antennae */}
      <ellipse className="head" cx="7.6" cy="0.3" rx="2.5" ry="3" />
      <ellipse className="eye" cx="7.9" cy="-0.5" rx="1.45" ry="2.15" />
      <circle className="glint" cx="7.5" cy="-1.5" r=".45" />
      <path className="mouth" d="M8.6 3 L9.2 4.6" />
      <path className="antenna" d="M8.6 -2.4 L9.8 -5.1 L12.4 -5.6" /><path className="antenna far" d="M8 -2.6 L8.8 -5.4 L11 -6.4" />
      {/* near-side wings, on top, hinged at the thorax */}
      <g className="wing-near">
        <path className="fw" d="M1.4 -3.4 C-1 -10.4 -8.6 -13.6 -12 -11.4 C-13.4 -10 -10.4 -7.4 -5.6 -5.4 C-2.6 -4.2 -0.4 -3.4 1.4 -3.4 Z" />
        <path className="vein" d="M1.2 -3.6 C-2.4 -7.2 -7 -9.6 -11.6 -10.8 M0 -3.8 C-3.2 -5.6 -6.4 -6.6 -9.6 -7.4 M-3.4 -6.2 L-5.6 -9.4" />
        <path className="hw" d="M0.6 -2.8 C-2.4 -6.2 -7.2 -7.2 -9.2 -5.8 C-9.8 -5 -7.6 -3.8 -4.6 -3.1 C-2.4 -2.7 -0.8 -2.6 0.6 -2.8 Z" />
      </g>
    </g>
  );
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

type Flight = { x: number; y: number; fx: number; fy: number; tx: number; ty: number; cx: number; cy: number; t0: number; dur: number; rest: number; target?: Cell; a: number; bank?: number };

/**
 * The living comb: the same honeycomb as before, with bees that fly along gentle curves, land on cells and fill them
 * with honey. Cells near the pointer glow, and one bee drifts after the pointer while it is over the comb.
 */
export const LiveHive = memo(function LiveHive({ bees = 5, className = 'field', W = 760, H = 900, r = 21, wide = false, beeSize = 1.6 }: { bees?: number; className?: string; W?: number; H?: number; r?: number; wide?: boolean; beeSize?: number }) {
  const cells = useMemo(() => combCells(W, H, r, wide), [W, H, r, wide]);
  const hr = r * 0.9;
  const trailEls = useRef<(SVGPathElement | null)[]>([]);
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
    const trails: [number, number][][] = fl.map(() => []);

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
        let turn = 0;
        if (Math.hypot(vx, vy) > 0.15) { const want = Math.atan2(vy, vx) * 180 / Math.PI; let d = want - f.a; d = ((d + 540) % 360) - 180; turn = d * Math.min(1, dt / 120); f.a += turn; }
        // bank into turns: the body foreshortens a little as it rolls, then levels out
        f.bank = (f.bank ?? 0) + (Math.min(1, Math.abs(turn) / 6) - (f.bank ?? 0)) * Math.min(1, dt / 160);
        f.x = nx; f.y = ny;
        // a short, fading dotted trail while flying
        const tr = trails[i]!; const flying = Math.hypot(vx, vy) > 0.25;
        if (flying) tr.push([nx, ny]); else tr.shift();
        if (tr.length > 22) tr.shift();
        const te = trailEls.current[i];
        if (te) te.setAttribute('d', tr.length > 1 ? 'M' + tr.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join(' L') : '');
        const flip = Math.abs(((f.a % 360) + 360) % 360 - 180) < 90;
        g.setAttribute('transform', `translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.a.toFixed(1)}) scale(1 ${((flip ? -1 : 1) * (1 - (f.bank ?? 0) * 0.3)).toFixed(3)})`);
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
        <mask id={maskId}>{cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} fill="#fff" />)}</mask>
        <radialGradient id={`${maskId}-g`}><stop offset="0" className="glow-a" /><stop offset="1" className="glow-b" /></radialGradient>
      </defs>
      {cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} className="cell" />)}
      <g mask={`url(#${maskId})`}><circle ref={glow} className="glow" r="120" cx="-200" cy="-200" fill={`url(#${maskId}-g)`} /></g>
      {cells.map((c) => (c.k > 0.2 ? <polygon key={c.id + 'f'} points={hexPts(c.x, c.y, hr * Math.min(1, (c.k - 0.16) * 1.3))} className="cell f" /> : null))}
      {cells.filter((c) => set.has(c.id)).map((c) => (
        <g key={c.id + 'h'} style={{ transformOrigin: `${c.x}px ${c.y}px` }} className="landed-g">
          <polygon points={hexPts(c.x, c.y, hr)} className="cell f landed" />
          <polygon points={hexPts(c.x, c.y, hr)} className="ripple" />
        </g>
      ))}
      {start.map((_, i) => <path key={'t' + i} ref={(n) => { trailEls.current[i] = n; }} className="trail" />)}
      {start.map((c, i) => <g key={i} ref={(n) => { beeEls.current[i] = n; }} transform={`translate(${c.x} ${c.y})`} className="flyer"><BeeShape s={beeSize} /></g>)}
    </svg>
  );
});

/** Two tiny bees circling something that is working right now. Decorative. */
export function BusyBees({ size = 22 }: { size?: number }) {
  return (
    <span className="busy-bees" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="-17 -17 34 34" width={size} height={size}>
        <circle className="bb-ring" r="10" />
        <g className="orbit"><g transform="translate(10 0) rotate(90)"><BeeShape s={1.05} /></g></g>
        <g className="orbit o2"><g transform="translate(-6 0) rotate(-90)"><BeeShape s={0.8} /></g></g>
      </svg>
    </span>
  );
}

/** For empty pages: a small cluster of comb cells, one filled with lit honey. Decorative; no cartoon. */
export function RestingBee({ size = 120 }: { size?: number }) {
  const cells: [number, number][] = [[-15.6, 9], [15.6, 9], [0, -18], [0, 18], [-15.6, -9], [15.6, -9]];
  return (
    <svg className="resting-bee" viewBox="-40 -40 80 80" width={size} height={size} aria-hidden="true">
      {cells.map(([x, y], i) => <polygon key={i} className="rc" points={hexPts(x, y, 9.4)} style={{ opacity: 1 - i * 0.12 }} />)}
      <polygon className="rc glow" points={hexPts(0, 0, 10.4)} />
      <polygon className="rc f" points={hexPts(0, 0, 9.4)} />
      <polygon className="rc shine" points={hexPts(0, -0.6, 7.8)} />
    </svg>
  );
}

/** A run's progress as a short row of comb cells: filled up to where it is, the current one pulsing. */
export function HexSteps({ at, total = 12, state }: { at: number; total?: number; state: string }) {
  const r = 6, w = Math.sqrt(3) * r + 2.2;
  const done = state === 'done';
  return (
    <svg className={`hex-steps s-${state}`} viewBox={`-${r + 1} -${r + 1} ${w * total + 2} ${2 * r + 2}`} width={(w * total + 2) * 0.95} height={(2 * r + 2) * 0.95} role="img" aria-label={`Step ${Math.min(at + 1, total)} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <polygon key={i} points={hexPts(i * w, 0, r)} className={done || i < at ? 'hs ok' : i === at ? 'hs now' : 'hs'} />
      ))}
    </svg>
  );
}
