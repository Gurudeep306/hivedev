import { memo, useEffect, useMemo, useRef, useState } from 'react';

/* Bees for Hive: a realistic honeybee, a lit honeycomb,
   and a tiny pair of bees that circle anything that is working right now. Everything stops for reduced motion. */

export const hexPts = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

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
  // clockwise from the top, then the centre: the bee flies in and fills them in this order, once
  const cells: [number, number][] = [[0, -18], [15.6, -9], [15.6, 9], [0, 18], [-15.6, 9], [-15.6, -9]];
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const path = 'M-52 -40 C-30 -40 -8 -30 0 -18 C6 -12 12 -12 15.6 -9 C19 -4 19 4 15.6 9 C10 14 4 17 0 18 C-4 17 -10 14 -15.6 9 C-19 4 -19 -4 -15.6 -9 C-12 -9 -4 -4 0 0';
  return (
    <svg className={`resting-bee${still ? ' still' : ''}`} viewBox="-40 -40 80 80" width={size} height={size} aria-hidden="true">
      {cells.map(([x, y], i) => <polygon key={i} className="rc" points={hexPts(x, y, 9.4)} />)}
      {cells.map(([x, y], i) => <polygon key={'f' + i} className="rc f part" points={hexPts(x, y, 9.4)} style={{ animationDelay: `${0.75 + i * 0.42}s`, '--o': (0.5 - i * 0.05).toFixed(2) } as React.CSSProperties} />)}
      <polygon className="rc glow" points={hexPts(0, 0, 10.4)} />
      <polygon className="rc f core" points={hexPts(0, 0, 9.4)} />
      <polygon className="rc shine" points={hexPts(0, -0.6, 7.8)} />
      {!still && (
        <g className="rb-bee">
          <g transform="rotate(0)"><BeeShape s={0.5} /></g>
          <animateMotion dur="3.6s" fill="freeze" rotate="auto" path={path} calcMode="spline" keyTimes="0;1" keySplines="0.3 0.1 0.4 1" />
        </g>
      )}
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

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
type HCell = { id: string; x: number; y: number; k: number; d: number };
type Flight = { x: number; y: number; fx: number; fy: number; tx: number; ty: number; cx: number; cy: number; t0: number; dur: number; rest: number; target?: HCell; a: number; bank?: number };

/**
 * A lit honeycomb: light coming up through honey, brightest at (cx, cy) and fading out over sx/sy. The cells light up
 * once from the centre. With `fly`, that many bees fly along gentle curves, land on cells and fill them with a soft
 * honey glow that fades back, so the comb stays calm. Cells near the pointer warm up. Everything stops for reduced motion.
 */
export const HoneyLight = memo(function HoneyLight({ W = 1440, H = 860, r = 24, cx = W / 2, cy = H * 0.6, sx = 560, sy = 230, bees = [], fly = 0, beeSize = 1.5, className = '' }:
  { W?: number; H?: number; r?: number; cx?: number; cy?: number; sx?: number; sy?: number; bees?: [number, number, number, number, boolean?][]; fly?: number; beeSize?: number; className?: string }) {
  const cells = useMemo(() => {
    const w = Math.sqrt(3) * r, rh = 1.5 * r, out: HCell[] = [];
    for (let row = -1; row * rh < H + r; row++) for (let col = -1; col * w < W + w; col++) {
      const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh, dx = (x - cx) / sx, dy = (y - cy) / sy;
      out.push({ id: `${row}:${col}`, x, y, k: Math.exp(-(dx * dx + dy * dy)), d: Math.hypot(x - cx, y - cy) });
    }
    return out;
  }, [W, H, r, cx, cy, sx, sy]);
  const hr = r * 0.92;
  const svg = useRef<SVGSVGElement>(null);
  const glow = useRef<SVGCircleElement>(null);
  const beeEls = useRef<(SVGGElement | null)[]>([]);
  const trailEls = useRef<(SVGPathElement | null)[]>([]);
  const [filled, setFilled] = useState<{ id: string; x: number; y: number; at: number }[]>([]);
  const pointer = useRef({ x: 0, y: 0, on: false });
  const landing = useMemo(() => cells.filter((c) => c.k > 0.12 && c.k < 0.75 && c.x > 30 && c.x < W - 30 && c.y > 30 && c.y < H - 30), [cells, W, H]);
  const start = useMemo(() => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    return Array.from({ length: fly }, () => landing[Math.floor(rnd() * landing.length)] ?? { x: cx, y: cy });
  }, [fly, landing, cx, cy]);

  // filled cells glow for a while, then go back to the comb
  useEffect(() => {
    if (!filled.length) return;
    const id = setTimeout(() => setFilled((xs) => xs.filter((f) => performance.now() - f.at < 9000)), 1000);
    return () => clearTimeout(id);
  }, [filled]);

  useEffect(() => {
    const el = svg.current;
    if (!el || !fly || reduced() || !landing.length) return;
    let raf = 0, visible = true, last = performance.now();
    const pick = () => landing[Math.floor(Math.random() * landing.length)]!;
    const plan = (f: Flight, now: number, t: HCell) => {
      const dx = t.x - f.x, dy = t.y - f.y, dist = Math.hypot(dx, dy) || 1, bend = (Math.random() - 0.5) * Math.min(260, dist * 0.8);
      Object.assign(f, { fx: f.x, fy: f.y, tx: t.x, ty: t.y, target: t, t0: now, dur: 1600 + dist * 6 + Math.random() * 700, rest: 0,
        cx: (f.x + t.x) / 2 - (dy / dist) * bend, cy: (f.y + t.y) / 2 + (dx / dist) * bend });
    };
    const now0 = performance.now();
    const fl: Flight[] = start.map((c, i) => { const f = { x: c.x, y: c.y, a: 0 } as Flight; plan(f, now0 - i * 600, pick()); return f; });
    const trails: [number, number][][] = fl.map(() => []);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const dt = Math.min(64, now - last); last = now;
      fl.forEach((f, i) => {
        const g = beeEls.current[i]; if (!g) return;
        let nx = f.x, ny = f.y;
        if (f.rest > 0) {
          f.rest -= dt; ny = f.y + Math.sin(now / 130 + i) * 0.3;
          if (f.rest <= 0) plan(f, now, pick());
        } else {
          const p = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e = ease(p), u = 1 - e;
          nx = u * u * f.fx + 2 * u * e * f.cx + e * e * f.tx + Math.sin(now / 90 + i * 2) * 0.8 * (1 - p);
          ny = u * u * f.fy + 2 * u * e * f.cy + e * e * f.ty + Math.cos(now / 110 + i) * 0.8 * (1 - p);
          if (p >= 1) {
            f.rest = 900 + Math.random() * 1500;
            const c = f.target;
            if (c) setFilled((xs) => [...xs.filter((x) => x.id !== c.id).slice(-12), { id: c.id, x: c.x, y: c.y, at: performance.now() }]);
          }
        }
        const vx = nx - f.x, vy = ny - f.y;
        let turn = 0;
        if (Math.hypot(vx, vy) > 0.15) { const want = Math.atan2(vy, vx) * 180 / Math.PI; let d = want - f.a; d = ((d + 540) % 360) - 180; turn = d * Math.min(1, dt / 120); f.a += turn; }
        f.bank = (f.bank ?? 0) + (Math.min(1, Math.abs(turn) / 6) - (f.bank ?? 0)) * Math.min(1, dt / 160);
        f.x = nx; f.y = ny;
        const tr = trails[i]!; if (Math.hypot(vx, vy) > 0.25) tr.push([nx, ny]); else tr.shift();
        if (tr.length > 18) tr.shift();
        trailEls.current[i]?.setAttribute('d', tr.length > 1 ? 'M' + tr.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join(' L') : '');
        const flip = Math.abs(((f.a % 360) + 360) % 360 - 180) < 90;
        g.setAttribute('transform', `translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.a.toFixed(1)}) scale(1 ${((flip ? -1 : 1) * (1 - (f.bank ?? 0) * 0.3)).toFixed(3)})`);
        g.classList.toggle('resting', f.rest > 0);
      });
    };
    raf = requestAnimationFrame(tick);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting && !document.hidden; last = performance.now(); });
    io.observe(el);
    const vis = () => { visible = !document.hidden; last = performance.now(); };
    document.addEventListener('visibilitychange', vis);
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', vis); };
  }, [fly, landing, start]);

  const move = (e: React.PointerEvent) => {
    const m = svg.current?.getScreenCTM(); if (!m || e.pointerType !== 'mouse') return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    pointer.current = { x: p.x, y: p.y, on: true };
    if (glow.current) { glow.current.setAttribute('cx', p.x.toFixed(0)); glow.current.setAttribute('cy', p.y.toFixed(0)); glow.current.style.opacity = '1'; }
  };
  const leave = () => { pointer.current.on = false; if (glow.current) glow.current.style.opacity = '0'; };
  const maskId = useMemo(() => `hl-${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg ref={svg} className={`honey-light ${className}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" onPointerMove={move} onPointerLeave={leave}>
      <defs>
        <mask id={maskId}>{cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} fill="#fff" />)}</mask>
        <radialGradient id={`${maskId}-g`}><stop offset="0" className="glow-a" /><stop offset="1" className="glow-b" /></radialGradient>
      </defs>
      {cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} className="hc" />)}
      <g mask={`url(#${maskId})`}><circle ref={glow} className="glow" r="150" cx="-300" cy="-300" fill={`url(#${maskId}-g)`} /></g>
      {cells.filter((c) => c.k > 0.05).map((c) => (
        <polygon key={c.id + 'h'} points={hexPts(c.x, c.y, hr)} className="hc on" style={{ '--k': c.k.toFixed(3), '--d': `${Math.round(c.d * 1.1)}ms` } as React.CSSProperties} />
      ))}
      {filled.map((f) => (
        <g key={f.id + f.at} className="fill-g" style={{ transformOrigin: `${f.x}px ${f.y}px` }}>
          <polygon points={hexPts(f.x, f.y, hr)} className="hc filled" />
          <polygon points={hexPts(f.x, f.y, hr)} className="ripple" />
        </g>
      ))}
      {bees.map(([x, y, rot, sc, flip], i) => <g key={'b' + i} className="sitter" transform={`translate(${x} ${y}) rotate(${rot})${flip ? ' scale(1 -1)' : ''}`}><BeeShape s={sc} /></g>)}
      {start.map((_, i) => <path key={'t' + i} ref={(n) => { trailEls.current[i] = n; }} className="trail" />)}
      {start.map((c, i) => <g key={'f' + i} ref={(n) => { beeEls.current[i] = n; }} transform={`translate(${c.x} ${c.y})`} className="flyer"><BeeShape s={beeSize} /></g>)}
    </svg>
  );
});
