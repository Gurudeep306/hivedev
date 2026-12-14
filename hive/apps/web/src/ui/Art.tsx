import { memo } from 'react';
import { Icon, Mark } from './icons';

const hexPts = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

/** The sign-in honeycomb: a band of honey cells that shrink like a halftone as they leave it. Deterministic. */
export const HoneyField = memo(function Field() {
  const W = 760, H = 900, r = 21, w = Math.sqrt(3) * r, rh = 1.5 * r;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const cells: React.ReactElement[] = [];
  for (let row = -1; row * rh < H + r; row++) for (let col = -1; col * w < W + w; col++) {
    const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh;
    const cy = 60 + (W - x) * 0.6 + Math.sin(x / 120) * 46, d = Math.abs(y - cy), v = Math.exp(-(d * d) / (2 * 58 * 58));
    const k = v * Math.min(1, (y / H) * 4) * Math.min(1, ((H - y) / H) * 2.4) * (0.9 + rnd() * 0.2);
    cells.push(<polygon key={`${row}:${col}`} points={hexPts(x, y, r - 2)} className="cell" />);
    if (k > 0.2) cells.push(<polygon key={`${row}:${col}f`} points={hexPts(x, y, (r - 2) * Math.min(1, (k - 0.16) * 1.3))} className="cell f" />);
  }
  return <svg className="field" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">{cells}</svg>;
});

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="signin">
      <div className="art">
        <HoneyField />
        <div className="brand"><Mark size={26} />Hive</div>
        <div className="claim">
          <h2>Every AI you pay for, <span>working as one hive.</span></h2>
          <p><span><Icon name="lock" />Private by default</span><span><Icon name="github" />Open source</span><span><Icon name="fuel" />Plans first, ₹0 extra</span></p>
        </div>
      </div>
      <div className="form-side">
        {children}
        <div className="form-foot"><span>{location.host}</span><span>AGPL-3.0</span></div>
      </div>
    </main>
  );
}
