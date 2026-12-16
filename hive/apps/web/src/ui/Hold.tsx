import { useEffect, useRef, useState } from 'react';

/** Hold-to-confirm: press and hold (mouse, touch, Enter or Space) for `ms`. Letting go early cancels. */
export function HoldButton({ label, holding = 'Keep holding…', ms = 1200, onConfirm, disabled, danger }: { label: string; holding?: string; ms?: number; onConfirm: () => void; disabled?: boolean; danger?: boolean }) {
  const [p, setP] = useState(0);
  const start = useRef<number | null>(null);
  const raf = useRef(0);
  const stop = () => { start.current = null; cancelAnimationFrame(raf.current); setP(0); };
  const tick = () => {
    if (start.current == null) return;
    const v = Math.min(1, (performance.now() - start.current) / ms);
    setP(v);
    if (v >= 1) { stop(); onConfirm(); return; }
    raf.current = requestAnimationFrame(tick);
  };
  const begin = () => { if (disabled || start.current != null) return; start.current = performance.now(); raf.current = requestAnimationFrame(tick); };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button
      type="button" className={`btn primary lg hold${danger ? ' danger' : ''}`} disabled={disabled}
      style={{ '--hold': p } as React.CSSProperties}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); begin(); }} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); begin(); } }} onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') stop(); }}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={`${label} (press and hold)`}
    >
      <span>{p > 0 ? holding : label}</span>
    </button>
  );
}
