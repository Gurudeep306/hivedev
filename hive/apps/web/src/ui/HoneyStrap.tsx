import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BeeShape, ease, hexPts, reduced } from './Bees';

/*
 * The sign-in art: a strap of honey running diagonally across a dark comb, lit from behind.
 * Full cells hold glossy honey (a few are capped with wax); the strap's soft edge holds half-full cells.
 * Bees fly in, land on a half-full cell and top it up, and it stays full. One bee follows the pointer.
 * A slow light sweep runs along the honey now and then. Reduced motion: still picture, resting bees only.
 * The comb and the honey are drawn once (memoised); only the bees and newly filled cells change.
 */

type Cell = { id: string; x: number; y: number; k: number; cap: boolean; i: number };
type Flight = { x: number; y: number; fx: number; fy: number; tx: number; ty: number; cx: number; cy: number; t0: number; dur: number; rest: number; target?: Cell; a: number; bank: number; alt: number };

const W = 900, H = 1100, R = 24;
const FULL = 0.55, EDGE = 0.24, SPILL = 0.06;
/** Centre line and half-width of the strap at x: it rises from lower left to upper right with a gentle wave. */
const lineY = (x: number) => H * 0.7 - x * 0.5 + Math.sin(x / 170) * 34;
const halfW = (x: number) => 50 + x * 0.035;
/** How full a half-full cell is, from its distance to the strap: 0.45 at the outer edge to 0.85 near the full cells. */
const level = (k: number) => 0.45 + ((k - EDGE) / (FULL - EDGE)) * 0.4;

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

export const HoneyStrap = memo(function HoneyStrap({ fly = 4, beeSize = 2.1 }: { fly?: number; beeSize?: number }) {
  const cells = useMemo(comb, []);
  const hr = R * 0.9;
  const full = useMemo(() => cells.filter((c) => c.k >= FULL), [cells]);
  const edge = useMemo(() => cells.filter((c) => c.k >= EDGE && c.k < FULL && c.x > 30 && c.x < W - 30 && c.y > 40 && c.y < H - 40), [cells]);
  // two bees resting on the honey, one in each half of the strap
  const sitters = useMemo(() => [0.3, 0.7].map((f) => full.filter((c) => !c.cap).sort((a, b) => Math.abs(a.x - W * f) - Math.abs(b.x - W * f) || Math.abs(a.y - lineY(a.x)) - Math.abs(b.y - lineY(b.x)))[0]).filter(Boolean) as Cell[], [full]);
  const start = useMemo(() => Array.from({ length: fly }, (_, i) => edge[Math.floor(((i * 0.37 + 0.11) % 1) * edge.length)] ?? { x: W / 2, y: H / 2 }), [fly, edge]);
  const [filled, setFilled] = useState<Cell[]>([]);
  const [still] = useState(reduced);
  const svg = useRef<SVGSVGElement>(null);
  const glow = useRef<SVGCircleElement>(null);
  const beeEls = useRef<(SVGGElement | null)[]>([]);
  const shadowEls = useRef<(SVGEllipseElement | null)[]>([]);
  const trailEls = useRef<(SVGPathElement | null)[]>([]);
  const pointer = useRef({ x: 0, y: 0, on: false });
  const done = useRef(new Set<string>());
  const ids = useMemo(() => `hs-${Math.random().toString(36).slice(2, 8)}`, []);

  useEffect(() => {
    const el = svg.current;
    if (!el || still || !fly || !edge.length) return;
    let raf = 0, visible = true, last = performance.now();
    // bees prefer cells that still need honey; once the strap is full they just visit it
    const pick = (): Cell => {
      const open = edge.filter((c) => !done.current.has(c.id));
      const from = open.length ? open : full;
      return from[Math.floor(Math.random() * from.length)]!;
    };
    const plan = (f: Flight, now: number, t: Cell) => {
      const tx = t.x - 2, ty = t.y - 4, dx = tx - f.x, dy = ty - f.y, dist = Math.hypot(dx, dy) || 1, bend = (Math.random() - 0.5) * Math.min(280, dist * 0.8);
      Object.assign(f, { fx: f.x, fy: f.y, tx, ty, target: t, t0: now, dur: 1500 + dist * 6 + Math.random() * 700, rest: 0, cx: (f.x + tx) / 2 - (dy / dist) * bend, cy: (f.y + ty) / 2 + (dx / dist) * bend });
    };
    const now0 = performance.now();
    const fl: Flight[] = start.map((c, i) => { const f = { x: c.x, y: c.y, a: 0, bank: 0, alt: 1 } as Flight; plan(f, now0 - i * 600, pick()); return f; });
    const trails: [number, number][][] = fl.map(() => []);

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const dt = Math.min(64, now - last); last = now;
      fl.forEach((f, i) => {
        const g = beeEls.current[i]; if (!g) return;
        let nx = f.x, ny = f.y;
        if (i === 0 && pointer.current.on) {
          // follow the pointer lazily, hovering just off to one side of it
          const tx = pointer.current.x - 30, ty = pointer.current.y - 22;
          nx = f.x + (tx - f.x) * Math.min(1, dt / 380); ny = f.y + (ty - f.y) * Math.min(1, dt / 380) + Math.sin(now / 150) * 0.7;
          f.rest = -1;
        } else if (f.rest < 0) {
          plan(f, now, pick()); // the pointer left: back to work
        } else if (f.rest > 0) {
          f.rest -= dt; ny = f.y + Math.sin(now / 130 + i) * 0.3;
          if (f.rest <= 0) plan(f, now, pick());
        } else {
          const p = Math.min(1, Math.max(0, (now - f.t0) / f.dur)), e = ease(p), u = 1 - e;
          nx = u * u * f.fx + 2 * u * e * f.cx + e * e * f.tx + Math.sin(now / 90 + i * 2) * 0.8 * (1 - p);
          ny = u * u * f.fy + 2 * u * e * f.cy + e * e * f.ty + Math.cos(now / 110 + i) * 0.8 * (1 - p);
          if (p >= 1) {
            f.rest = 900 + Math.random() * 1500;
            const c = f.target;
            if (c && c.k < FULL && !done.current.has(c.id)) { done.current.add(c.id); setFilled((xs) => [...xs, c]); }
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
        g.classList.toggle('resting', !flying);
        // A soft shadow on the comb: it drifts away and fades as the bee climbs, and tucks in under it when it lands.
        f.alt += ((flying ? 1 : 0) - f.alt) * Math.min(1, dt / 260);
        shadowEls.current[i]?.setAttribute('transform', `translate(${(f.x + 4 + f.alt * 16).toFixed(1)} ${(f.y + 7 + f.alt * 24).toFixed(1)}) scale(${(1 + f.alt * 0.45).toFixed(2)})`);
        shadowEls.current[i]?.setAttribute('opacity', (0.5 - f.alt * 0.26).toFixed(2));
        const flip = Math.abs((((f.a % 360) + 360) % 360) - 180) < 90;
        g.setAttribute('transform', `translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.a.toFixed(1)}) scale(1 ${((flip ? -1 : 1) * (1 - f.bank * 0.3)).toFixed(3)})`);
      });
    };
    raf = requestAnimationFrame(tick);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting && !document.hidden; last = performance.now(); });
    io.observe(el);
    const vis = () => { visible = !document.hidden; last = performance.now(); };
    document.addEventListener('visibilitychange', vis);
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', vis); };
  }, [still, fly, edge, full, start]);

  const move = (e: React.PointerEvent) => {
    const m = svg.current?.getScreenCTM(); if (!m || e.pointerType !== 'mouse') return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    pointer.current = { x: p.x, y: p.y, on: true };
    if (glow.current) { glow.current.setAttribute('cx', p.x.toFixed(0)); glow.current.setAttribute('cy', p.y.toFixed(0)); glow.current.style.opacity = '1'; }
  };
  const leave = () => { pointer.current.on = false; if (glow.current) glow.current.style.opacity = '0'; };

  // Everything that never changes is built once.
  const stat = useMemo(() => {
    const line = Array.from({ length: 32 }, (_, i) => { const x = -60 + (i * (W + 120)) / 31; return `${i ? 'L' : 'M'}${x.toFixed(0)} ${lineY(x).toFixed(0)}`; }).join(' ');
    const delay = (c: Cell) => ({ '--d': `${Math.round(200 + c.x * 0.9)}ms` }) as React.CSSProperties;
    return (
      <>
        <defs>
          <mask id={`${ids}-comb`}>{cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} fill="#fff" />)}</mask>
          <mask id={`${ids}-honey`}>{full.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} fill="#fff" />)}</mask>
          <radialGradient id={`${ids}-pg`}><stop offset="0" className="pg-a" /><stop offset="1" className="pg-b" /></radialGradient>
          <linearGradient id={`${ids}-sheen`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
          <linearGradient id={`${ids}-top`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="fade-a" /><stop offset="1" className="fade-b" /></linearGradient>
          <linearGradient id={`${ids}-bot`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" className="fade-a" /><stop offset="1" className="fade-b" /></linearGradient>
          <filter id={`${ids}-blur`} filterUnits="userSpaceOnUse" x={-300} y={-300} width={W + 600} height={H + 600}><feGaussianBlur stdDeviation="46" /></filter>
        </defs>
        {/* light coming up from behind the honey */}
        <path d={line} className="strap-glow" filter={`url(#${ids}-blur)`} />
        {cells.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y, hr)} className={c.k >= SPILL && c.k < EDGE ? 'cb warm' : 'cb'} style={c.k >= SPILL && c.k < EDGE ? ({ '--k': c.k.toFixed(2) } as React.CSSProperties) : undefined} />)}
        {/* half-full cells on the strap's edge */}
        {edge.map((c) => <polygon key={c.id} points={hexPts(c.x, c.y + hr * (1 - level(c.k)) * 0.25, hr * level(c.k))} className="hy part" style={delay(c)} />)}
        {full.map((c) => <g key={c.id} className="hy-g" style={delay(c)}><Honey c={c} hr={hr} /></g>)}
        <g mask={`url(#${ids}-honey)`} className="sheen-g"><rect className="sheen" x="-200" y="-200" width="260" height={H + 400} fill={`url(#${ids}-sheen)`} /></g>
        <rect className="fade" x="0" y="0" width={W} height="200" fill={`url(#${ids}-top)`} />
        <rect className="fade" x="0" y={H - 330} width={W} height="330" fill={`url(#${ids}-bot)`} />
      </>
    );
  }, [cells, full, edge, hr, ids]);

  return (
    <svg ref={svg} className="field honey-light honey-strap" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" onPointerMove={move} onPointerLeave={leave}>
      {stat}
      <g mask={`url(#${ids}-comb)`}><circle ref={glow} className="pglow" r="160" cx="-400" cy="-400" fill={`url(#${ids}-pg)`} /></g>
      {filled.map((c) => (
        <g key={c.id} className="hy-pour" style={{ '--from': level(c.k).toFixed(2), transformOrigin: `${c.x}px ${c.y}px` } as React.CSSProperties}>
          <Honey c={{ ...c, cap: false }} hr={hr} />
          <polygon points={hexPts(c.x, c.y, hr)} className="ring" />
          {/* a few golden sparks rise from the cell as it fills */}
          {[0, 1, 2, 3, 4, 5].map((k) => <circle key={k} className="spark" cx={c.x + (k - 2.5) * hr * 0.28} cy={c.y} r={1.4 + (k % 3) * 0.5} style={{ '--sd': `${k * 70}ms`, '--sy': `${-28 - (k % 3) * 14}px`, '--sx': `${(k - 2.5) * 5}px` } as React.CSSProperties} />)}
        </g>
      ))}
      {sitters.map((c, i) => <ellipse key={'ss' + i} className="bshadow" cx={c.x + 3} cy={c.y + 5} rx="13" ry="5.5" opacity=".5" />)}
      {!still && start.map((_, i) => <ellipse key={'sh' + i} ref={(n) => { shadowEls.current[i] = n; }} className="bshadow" rx="13" ry="5.5" opacity="0" />)}
      {sitters.map((c, i) => <g key={'s' + i} className="sitter" transform={`translate(${c.x - 3} ${c.y - 2}) rotate(${i ? 200 : -24})${i ? ' scale(1 -1)' : ''}`}><BeeShape s={1.5} /></g>)}
      {!still && start.map((_, i) => <path key={'t' + i} ref={(n) => { trailEls.current[i] = n; }} className="trail" />)}
      {!still && start.map((c, i) => <g key={'f' + i} ref={(n) => { beeEls.current[i] = n; }} transform={`translate(${c.x} ${c.y})`} className="flyer"><BeeShape s={beeSize} /></g>)}
    </svg>
  );
});
