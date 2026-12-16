import { useId } from 'react';

/**
 * Scout, the queen bee, seen from above like a jeweller's emblem: symmetric, head up, wings open.
 * A queen is long: a tapered amber abdomen with dark bands, a round furry thorax, big dark eyes, elbowed antennae.
 * Four veined, see-through wings sit over the body. Groups CSS can move: .q-ant (antennae), .q-wing.l / .q-wing.r
 * (each pair turns on its hinge), .q-bee (the whole bee). Every gradient id is unique per drawing.
 */
const FUR = Array.from({ length: 72 }, (_, i) => {
  const a = (i / 72) * Math.PI * 2 + ((i * 29) % 11) / 60, r0 = 3.6 + ((i * 37) % 9) / 10, r1 = 5 + ((i * 53) % 9) / 12, t = ((i * 17) % 7 - 3) / 40;
  return `M${(Math.cos(a) * r0).toFixed(2)} ${(-6.6 + Math.sin(a) * r0).toFixed(2)}L${(Math.cos(a + t) * r1).toFixed(2)} ${(-6.6 + Math.sin(a + t) * r1).toFixed(2)}`;
}).join('');

function Side({ id, dir }: { id: (n: string) => string; dir: 'l' | 'r' }) {
  return (
    <g transform={dir === 'l' ? 'scale(-1 1)' : undefined}>
      <g className={`q-wing ${dir}`}>
        {/* forewing: long, up and out */}
        <path d="M3.2 -8.8 C7.6 -13.6 14.8 -17.6 19.6 -16.2 C21.8 -15.2 20.6 -11.6 16 -9.2 C11.6 -7.2 6.6 -6.7 3.2 -7.4 Z" fill={`url(#${id('wing')})`} stroke={`url(#${id('edge')})`} strokeWidth=".32" />
        <path d="M3.6 -8.4 C8.6 -11.6 14.2 -13.8 18.6 -14.2 M4.4 -7.6 C9 -8.8 13.2 -9.8 16.6 -10.6 M11 -12.4 L11.8 -8.8 M15 -13.8 L15.4 -10.2" fill="none" stroke="#a88a5e" strokeOpacity=".42" strokeWidth=".26" />
        {/* hindwing: smaller, out and back */}
        <path d="M3.6 -6.2 C8.2 -6.8 13.6 -5.2 15.6 -2.6 C16.4 -1.2 14.8 -.1 11.8 -.6 C8.4 -1.3 5.4 -3.2 3.6 -5 Z" fill={`url(#${id('wing')})`} fillOpacity=".85" stroke={`url(#${id('edge')})`} strokeWidth=".28" />
        <path d="M4 -5.6 C8 -5 11.6 -3.6 14 -2" fill="none" stroke="#a88a5e" strokeOpacity=".35" strokeWidth=".24" />
      </g>
    </g>
  );
}

function Legs() {
  return (
    <g fill="none" stroke="#2a1a0c" strokeWidth=".55" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.4 -8.6 L6 -11.2 L6.8 -14 L7.8 -14.8" />
      <path d="M4.6 -5.8 L8.4 -5.4 L10.2 -2.6 L11.2 -2.2" />
      <path d="M3.8 -3.4 L7 1 L7.8 5.6 L8.8 6.6" />
      <path d="M7.1 1.8 L7.7 4.8" stroke="#b07a2a" strokeWidth=".95" strokeOpacity=".7" />
    </g>
  );
}

export function Queen({ size = 44, title }: { size?: number; title?: string }) {
  const u = useId().replace(/:/g, '');
  const id = (n: string) => `${n}-${u}`;
  return (
    <svg className="queen" width={size} height={size * 50 / 48} viewBox="-24 -25 48 50" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title} focusable="false">
      <defs>
        <linearGradient id={id('abd')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7a4510" /><stop offset=".3" stopColor="#d8952a" /><stop offset=".48" stopColor="#f4c968" /><stop offset=".7" stopColor="#d18a22" /><stop offset="1" stopColor="#6a3a0c" />
        </linearGradient>
        <linearGradient id={id('tail')} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".55" stopColor="#1e1006" stopOpacity="0" /><stop offset="1" stopColor="#1e1006" stopOpacity=".7" />
        </linearGradient>
        <radialGradient id={id('thx')} cx=".42" cy=".36" r=".72">
          <stop offset="0" stopColor="#c9924a" /><stop offset=".55" stopColor="#6f4317" /><stop offset="1" stopColor="#2b1808" />
        </radialGradient>
        <radialGradient id={id('head')} cx=".5" cy=".35" r=".8">
          <stop offset="0" stopColor="#4d3118" /><stop offset="1" stopColor="#140b04" />
        </radialGradient>
        <radialGradient id={id('eye')} cx=".4" cy=".3" r=".9">
          <stop offset="0" stopColor="#857869" /><stop offset=".28" stopColor="#2b2119" /><stop offset="1" stopColor="#070504" />
        </radialGradient>
        <linearGradient id={id('wing')} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#fff8ea" stopOpacity=".5" /><stop offset=".5" stopColor="#f3ecdf" stopOpacity=".24" /><stop offset="1" stopColor="#e8eef4" stopOpacity=".14" />
        </linearGradient>
        <linearGradient id={id('edge')} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#d9b97f" stopOpacity=".7" /><stop offset="1" stopColor="#cdd8e2" stopOpacity=".35" />
        </linearGradient>
        <filter id={id('soft')} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".22" /></filter>
        <clipPath id={id('clip')}><path d="M0 -1.6 C4.2 -1.4 5.3 3.2 5 8.6 C4.7 13.8 3 19 0 23.4 C-3 19 -4.7 13.8 -5 8.6 C-5.3 3.2 -4.2 -1.4 0 -1.6 Z" /></clipPath>
      </defs>
      <g className="q-bee">
        <Legs /><g transform="scale(-1 1)"><Legs /></g>
        {/* abdomen: long, banded, darker towards the tip */}
        <path d="M0 -1.6 C4.2 -1.4 5.3 3.2 5 8.6 C4.7 13.8 3 19 0 23.4 C-3 19 -4.7 13.8 -5 8.6 C-5.3 3.2 -4.2 -1.4 0 -1.6 Z" fill={`url(#${id('abd')})`} />
        <g clipPath={`url(#${id('clip')})`}>
          <g fill="#2a1607" opacity=".86">
            <path d="M-7 3 Q0 4.9 7 3 L7 4.5 Q0 6.4 -7 4.5 Z" />
            <path d="M-7 7.6 Q0 9.5 7 7.6 L7 9.3 Q0 11.2 -7 9.3 Z" />
            <path d="M-7 12.2 Q0 14.1 7 12.2 L7 14.1 Q0 16 -7 14.1 Z" />
            <path d="M-7 16.6 Q0 18.4 7 16.6 L7 18.8 Q0 20.6 -7 18.8 Z" />
            <path d="M-7 20.6 Q0 22.2 7 20.6 L7 25 L-7 25 Z" />
          </g>
          <rect x="-7" y="-2" width="14" height="27" fill={`url(#${id('tail')})`} />
          <path d="M-1.6 .4 C-2.3 6 -2.1 12.4 -.9 18" fill="none" stroke="#fff4d8" strokeOpacity=".28" strokeWidth="1.1" strokeLinecap="round" filter={`url(#${id('soft')})`} />
        </g>
        {/* thorax: round, with a ring of fur */}
        <circle cx="0" cy="-6.6" r="4.9" fill={`url(#${id('thx')})`} />
        <path d={FUR} stroke="#d9a861" strokeOpacity=".5" strokeWidth=".34" strokeLinecap="round" filter={`url(#${id('soft')})`} />
        <path d="M-2.6 -9.6 C-1 -10.6 1 -10.6 2.6 -9.6" fill="none" stroke="#fff0cf" strokeOpacity=".38" strokeWidth=".6" strokeLinecap="round" />
        {/* head, eyes, antennae */}
        <g className="q-ant" fill="none" stroke="#1d1108" strokeWidth=".5" strokeLinecap="round" strokeLinejoin="round">
          <path className="a-l" d="M-1.1 -15.6 L-1.9 -19.6 L-5.4 -22.4" />
          <path className="a-r" d="M1.1 -15.6 L1.9 -19.6 L5.4 -22.4" />
        </g>
        <ellipse cx="0" cy="-13.2" rx="4" ry="3.3" fill={`url(#${id('head')})`} />
        <ellipse cx="-3.1" cy="-13.4" rx="1.55" ry="2.5" transform="rotate(14 -3.1 -13.4)" fill={`url(#${id('eye')})`} />
        <ellipse cx="3.1" cy="-13.4" rx="1.55" ry="2.5" transform="rotate(-14 3.1 -13.4)" fill={`url(#${id('eye')})`} />
        <circle cx="-3.4" cy="-14.5" r=".42" fill="#fff" fillOpacity=".6" /><circle cx="2.8" cy="-14.5" r=".42" fill="#fff" fillOpacity=".6" />
        {/* wings over the body, as seen from above */}
        <Side id={id} dir="r" /><Side id={id} dir="l" />
      </g>
    </svg>
  );
}
