import { BeeShape } from './Bees';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, St } from './icons';

// ── Toasts ──
type Toast = { id: number; kind: 'done' | 'need' | 'fail' | 'live'; title: string; body?: string };
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-3), { ...t, id }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast k-${t.kind}`}>{t.kind === 'done' && <svg className="toast-bee" viewBox="-12 -12 24 24" aria-hidden="true"><BeeShape s={1} /></svg>}<St kind={t.kind} /><div><b>{t.title}</b>{t.body && <small>{t.body}</small>}</div>
            <button className="btn quiet sm icon-only" aria-label="Dismiss" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}><Icon name="x" /></button></div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ── Dialog (native <dialog>: focus trap, Esc and inert background for free) ──
export function Dialog({ open, title, onClose, children, footer, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} className={`dialog modal${wide ? ' wide' : ''}`} onClose={onClose} aria-labelledby="dlg-title">
      <div className="dlg-h"><b id="dlg-title">{title}</b><button className="btn quiet icon-only" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
      <div className="dlg-b">{children}</div>
      {footer && <div className="dlg-f">{footer}</div>}
    </dialog>
  );
}

// ── Form bits ──
export function Field({ label, error, hint, children, id }: { label: string; error?: string; hint?: string; id: string; children: ReactNode }) {
  return (
    <div className="fld">
      <label className="l" htmlFor={id}>{label}</label>
      {children}
      {error ? <small className="err" id={`${id}-err`}><St kind="fail" />{error}</small> : hint ? <small className="faint">{hint}</small> : null}
    </div>
  );
}
export function Banner({ kind, title, children, action }: { kind: 'warn' | 'info'; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className={`banner ${kind}`}>{kind === 'warn' ? <St kind="warn" /> : <Icon name="info" />}<div><b>{title}</b>{children && <p>{children}</p>}</div>{action}</div>;
}
export function Spinner() { return <span className="spin" aria-hidden="true" />; }
/** Loading placeholder: quiet skeleton rows shaped like the content that is coming, with the label for screen readers. */
export function HexLoad({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="skel" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row" style={{ ['--d' as string]: `${i * 90}ms` }}>
          <i className="skel-dot" /><i className="skel-bar" style={{ width: `${[58, 72, 44, 64][i % 4]}%` }} /><i className="skel-bar short" />
        </div>
      ))}
    </div>
  );
}
export function CopyBox({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copybox">
      <code>{value}</code>
      <button className="btn ghost sm" onClick={() => { void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} aria-label={`Copy ${label}`}>
        <Icon name={done ? 'check' : 'copy'} />{done ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
export const ago = (ms: number | null | undefined) => {
  if (!ms) return '—';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
/** A relative time ("5 min ago") with the exact date and time on hover, as a real <time>. */
export function When({ ms }: { ms: number | null | undefined }) {
  if (!ms) return <>—</>;
  const d = new Date(ms);
  return <time dateTime={d.toISOString()} title={d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}>{ago(ms)}</time>;
}
export const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="ctl switch-ctl" disabled={disabled} onClick={() => onChange(!on)}>
      <span className={`switch${on ? ' on' : ''}`} aria-hidden="true" />{label}
    </button>
  );
}

/** A number that counts up to its value once, quickly. Plain text for reduced motion and screen readers. */
export function CountUp({ value, ms = 700 }: { value: number; ms?: number }) {
  const [n, setN] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0));
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || value === 0) { setN(value); return; }
    let raf = 0; const t0 = performance.now();
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / ms); setN(Math.round(value * (1 - (1 - p) ** 3))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span className="count-up" aria-label={String(value)}>{n}</span>;
}

/** The part of the screen an element can show in: the window, cut down by every box around it that scrolls or hides overflow. */
export function clipBox(el: Element) {
  let box = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
  let scroller: HTMLElement | null = null;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/(hidden|clip|auto|scroll)/.test(s.overflowX + s.overflowY)) {
      const r = p.getBoundingClientRect();
      box = { top: Math.max(box.top, r.top), left: Math.max(box.left, r.left), bottom: Math.min(box.bottom, r.bottom), right: Math.min(box.right, r.right) };
      if (!scroller && /(auto|scroll)/.test(s.overflowY)) scroller = p;
    }
  }
  return { box, scroller };
}

/**
 * A small menu that opens from a button: Escape or a click outside closes it, and it always shows in full.
 * It opens upward where there's room, else downward; if it still doesn't fit, its scrolling box moves to show it;
 * and it shifts sideways rather than run off an edge. Put `ref` on the wrapper around the button and the menu.
 */
export function useMenu<T extends HTMLElement = HTMLElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); ref.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); } };
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    addEventListener('keydown', key, true); addEventListener('pointerdown', down, true);
    return () => { removeEventListener('keydown', key, true); removeEventListener('pointerdown', down, true); };
  }, [open]);
  useLayoutEffect(() => {
    const m = open ? ref.current?.querySelector<HTMLElement>('[role=menu], .tp-menu') : null;
    if (!m) return;
    m.classList.remove('flip-down', 'flip-up'); m.style.translate = '';
    const { box, scroller } = clipBox(m);
    let r = m.getBoundingClientRect();
    const host = ref.current!.getBoundingClientRect();
    const below = box.bottom - host.bottom, above = host.top - box.top;
    if (r.top < box.top && below > above) { m.classList.add('flip-down'); r = m.getBoundingClientRect(); }
    else if (r.bottom > box.bottom && above > below) { m.classList.add('flip-up'); r = m.getBoundingClientRect(); }
    if (r.right > box.right - 8) m.style.translate = `${box.right - 8 - r.right}px 0`;
    else if (r.left < box.left + 8) m.style.translate = `${box.left + 8 - r.left}px 0`;
    if (scroller && (r.bottom > box.bottom || r.top < box.top)) scroller.scrollBy({ top: r.bottom > box.bottom ? r.bottom - box.bottom + 12 : r.top - box.top - 12 });
  }, [open]);
  return { open, setOpen, ref, toggle: () => setOpen((x) => !x) };
}
