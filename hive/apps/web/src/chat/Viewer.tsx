import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import { picFrom, type PicFile } from './files';
import '../styles/panel.css';

export type Pic = { src: string; name: string };
type Box = { x: number; y: number; w: number; h: number }; // fractions of the picture, 0–1

/**
 * Pictures, full screen: zoom (wheel, double-click, + and −), drag to move, ← → between pictures, download.
 * "Ask about a part": drag a box and that part, cut out at full size, is added to your message.
 */
export default function Viewer({ list, at, onClose, onAsk }: { list: Pic[]; at: number; onClose: () => void; onAsk?: (p: PicFile) => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [i, setI] = useState(at);
  const [z, setZ] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [pick, setPick] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number; fx?: number; fy?: number } | null>(null);
  const p = list[i]!;
  const reset = () => { setZ(1); setPan({ x: 0, y: 0 }); setBox(null); };

  useEffect(() => { dlg.current?.showModal(); }, []);
  useEffect(() => { reset(); setNat(null); }, [i]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && i < list.length - 1) setI(i + 1);
      else if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
      else if (e.key === '+' || e.key === '=') setZ((v) => Math.min(8, v * 1.25));
      else if (e.key === '-') setZ((v) => Math.max(1, v / 1.25));
      else if (e.key === '0') reset();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [i, list.length]);

  const frac = (e: React.PointerEvent) => {
    const r = img.current!.getBoundingClientRect();
    return { fx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), fy: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, ...(pick ? frac(e) : {}) };
    if (pick) setBox(null);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (pick && d.fx != null && d.fy != null) {
      const { fx, fy } = frac(e);
      setBox({ x: Math.min(fx, d.fx), y: Math.min(fy, d.fy), w: Math.abs(fx - d.fx), h: Math.abs(fy - d.fy) });
    } else if (z > 1) setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
  };
  const up = () => { drag.current = null; setBox((b) => (b && (b.w < 0.02 || b.h < 0.02) ? null : b)); };
  const wheel = (e: React.WheelEvent) => { if (pick) return; setZ((v) => { const n = Math.min(8, Math.max(1, v * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); if (n === 1) setPan({ x: 0, y: 0 }); return n; }); };

  const ask = async () => {
    if (!box || !nat || !onAsk) return;
    setBusy(true);
    try {
      const sx = Math.round(box.x * nat.w), sy = Math.round(box.y * nat.h);
      const sw = Math.max(1, Math.round(box.w * nat.w)), sh = Math.max(1, Math.round(box.h * nat.h));
      const scale = Math.min(1, 1600 / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      const x = c.getContext('2d')!;
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img.current!, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('cut'))), 'image/jpeg', 0.9));
      onAsk(await picFrom(blob, 'image/jpeg', `Part of ${p.name}`, c.width, c.height));
      dlg.current?.close();
    } finally { setBusy(false); }
  };

  return (
    <dialog ref={dlg} className="viewer" onClose={onClose} aria-label={`Picture: ${p.name}`}>
      <div className="vw-top">
        <span className="vw-name"><b>{p.name}</b>{nat && <small className="mono">{nat.w} × {nat.h}{list.length > 1 ? ` · ${i + 1} of ${list.length}` : ''}</small>}</span>
        <div className="vw-tools" role="toolbar" aria-label="Picture tools">
          <button type="button" className="vw-btn" aria-label="Zoom out" disabled={z <= 1 || pick} onClick={() => { const n = Math.max(1, z / 1.25); setZ(n); if (n === 1) setPan({ x: 0, y: 0 }); }}><span aria-hidden="true">−</span></button>
          <button type="button" className="vw-btn vw-z mono" aria-label="Fit to screen" onClick={reset}>{Math.round(z * 100)}%</button>
          <button type="button" className="vw-btn" aria-label="Zoom in" disabled={z >= 8 || pick} onClick={() => setZ(Math.min(8, z * 1.25))}><span aria-hidden="true">+</span></button>
          {onAsk && <button type="button" className={`vw-btn vw-ask${pick ? ' on' : ''}`} aria-pressed={pick} onClick={() => { setPick(!pick); reset(); }}><Icon name="pointer" size={14} />Ask about a part</button>}
          <a className="vw-btn" href={p.src} download={p.name} aria-label="Download"><Icon name="download" size={16} /></a>
          <button type="button" className="vw-btn" aria-label="Close" autoFocus onClick={() => dlg.current?.close()}><Icon name="x" size={16} /></button>
        </div>
      </div>
      <div className={`vw-stage${pick ? ' picking' : z > 1 ? ' zoomed' : ''}`} onWheel={wheel} onDoubleClick={() => { if (!pick) { if (z > 1) reset(); else setZ(2.5); } }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={(e) => { if (e.target === e.currentTarget && !pick && z === 1) dlg.current?.close(); }}>
        <div className="vw-pic" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${z})` }}>
          <img ref={img} src={p.src} alt={p.name} draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          {box && <span className="vw-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
            {nat && <small className="mono">{Math.round(box.w * nat.w)} × {Math.round(box.h * nat.h)}</small>}
          </span>}
        </div>
        {list.length > 1 && i > 0 && <button type="button" className="vw-nav l" aria-label="Previous picture" onClick={() => setI(i - 1)}><Icon name="left" size={18} /></button>}
        {list.length > 1 && i < list.length - 1 && <button type="button" className="vw-nav r" aria-label="Next picture" onClick={() => setI(i + 1)}><Icon name="right" size={18} /></button>}
      </div>
      {pick && (
        <div className="vw-foot" role="status">
          {box ? <><span>That part is cut out at full size and added to your message.</span><button type="button" className="btn primary" disabled={busy} onClick={() => void ask()}>Ask about this part</button></>
            : <span>Drag a box around the part you want to ask about.</span>}
        </div>
      )}
    </dialog>
  );
}
