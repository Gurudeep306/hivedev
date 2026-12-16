import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '../api';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/kit';
import { kb, SHAPES, seedOf, useClock, usePicture, type PicReq, type Shape } from './pictures';
import { chartOf, download, fileSafe, KIND_LABEL, plainLines, slidesOf, type Artifact, type ChartSpec, type Slide } from './artifacts';
import { Markdown, mdHtml } from './Markdown';
import { CanvasView } from './Canvas';
import { printHtml } from './print';
import '../styles/panel.css';

const KIND_ICON_P: Record<Artifact['kind'], 'slides' | 'doc' | 'chart' | 'image' | 'globe' | 'canvas'> = { slides: 'slides', doc: 'doc', chart: 'chart', image: 'image', html: 'globe', canvas: 'canvas' };
const W_KEY = 'hive.panelWidth';

/** Line-by-line differences between two versions (longest common subsequence; long texts are compared in full up to 1,500 lines). */
export function lineDiff(a: string, b: string): { t: ' ' | '+' | '-'; l: string }[] {
  const A = a.split('\n').slice(0, 1500), B = b.split('\n').slice(0, 1500);
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = A[i] === B[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const out: { t: ' ' | '+' | '-'; l: string }[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: ' ', l: A[i]! }); i++; j++; }
    else if (L[i + 1]![j]! >= L[i]![j + 1]!) out.push({ t: '-', l: A[i++]! });
    else out.push({ t: '+', l: B[j++]! });
  }
  while (i < n) out.push({ t: '-', l: A[i++]! });
  while (j < m) out.push({ t: '+', l: B[j++]! });
  return out;
}

/** The side panel: everything made in this chat as tabs, each with its versions, a compare view, full screen, a width you drag, and "ask to change". */
export function Panel({ versions, all, current, onPick, onClose, full, setFull, onSave, onAsk, busy }: {
  versions: Artifact[]; all: Artifact[]; current: Artifact; onPick: (a: Artifact) => void; onClose: () => void; full: boolean; setFull: (f: boolean) => void;
  onSave?: (a: Artifact, body: string) => Promise<void>; onAsk?: (text: string, kind: Artifact['kind']) => void; busy?: boolean;
}) {
  const save = onSave && current.messageId !== 'live' ? (body: string) => onSave(current, body) : undefined;
  const v = versions.findIndex((a) => a.key === current.key);
  const [cmp, setCmp] = useState(false);
  const [ask, setAsk] = useState('');
  const [sel, setSel] = useState('');
  const [useSel, setUseSel] = useState(true);
  const me = useRef<HTMLElement>(null);
  const tabs = useMemo(() => { const last = new Map<string, Artifact>(); for (const a of all) last.set(a.kind, a); return [...last.values()]; }, [all]);
  useEffect(() => { setCmp(false); setSel(''); }, [current.key]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement && !(e.target as HTMLElement).closest?.('dialog')) { if (full) setFull(false); else onClose(); } };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [full, setFull, onClose]);
  // Width: drag the edge (or use ← → on it); remembered on this device. Double-click goes back to the default.
  const grid = () => me.current?.closest<HTMLElement>('.chat');
  const setW = (w: number | null) => {
    const g = grid(); if (!g) return;
    if (w == null) { g.style.removeProperty('--ap-w'); localStorage.removeItem(W_KEY); return; }
    const max = g.clientWidth - 480, px = Math.round(Math.max(380, Math.min(max, w)));
    g.style.setProperty('--ap-w', `${px}px`); localStorage.setItem(W_KEY, String(px));
  };
  useEffect(() => { const w = Number(localStorage.getItem(W_KEY)); if (w) setW(w); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const width = () => me.current?.getBoundingClientRect().width ?? 0;
  const drag = (e: React.PointerEvent) => {
    const g = grid(); if (!g || full) return;
    e.preventDefault();
    const right = g.getBoundingClientRect().right;
    document.body.classList.add('ap-resizing');
    const mv = (ev: PointerEvent) => setW(right - ev.clientX);
    const upf = () => { document.body.classList.remove('ap-resizing'); removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf);
  };
  const grab = () => { const t = getSelection()?.toString().trim() ?? ''; setSel(t.length > 1 ? t.slice(0, 1500) : ''); if (t) setUseSel(true); };
  const prev = v > 0 ? versions[v - 1] : undefined;
  const send = () => {
    const t = ask.trim(); if (!t || !onAsk) return;
    const part = sel && useSel ? `\n\nChange only this part and keep everything else as it is:\n"""\n${sel}\n"""` : '';
    onAsk(`Change the ${KIND_LABEL[current.kind].toLowerCase()} “${current.title}” (version ${v + 1}): ${t}${part}\n\nReply with the whole updated ${KIND_LABEL[current.kind].toLowerCase()} in one \`\`\`${current.kind} block.`, current.kind);
    setAsk(''); setSel('');
  };
  return (
    <aside ref={me} className={`art-panel${full ? ' full' : ''}`} aria-label={`${KIND_LABEL[current.kind]}: ${current.title}`}>
      {!full && <div className="ap-grip" role="separator" aria-orientation="vertical" aria-label="Panel width" tabIndex={0} aria-valuemin={380} aria-valuenow={Math.round(width())}
        onPointerDown={drag} onDoubleClick={() => setW(null)} onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setW(width() + (e.key === 'ArrowLeft' ? 32 : -32)); } }} />}
      {tabs.length > 1 && (
        <nav className="ap-tabs" aria-label="Made in this chat">
          {tabs.map((a) => { const on = a.kind === current.kind; const n = all.filter((x) => x.kind === a.kind).length; return (
            <button key={a.kind} type="button" className={on ? 'on' : undefined} aria-current={on || undefined} onClick={() => !on && onPick(a)} title={a.title}>
              <Icon name={KIND_ICON_P[a.kind]} size={14} /><span>{KIND_LABEL[a.kind]}</span>{n > 1 && <small className="mono faint">{n}</small>}{!a.done && <i className="ap-tab-live" aria-label="being made" />}
            </button>); })}
        </nav>
      )}
      <header className="ap-head">
        <span className="ap-ico" aria-hidden="true"><Icon name={KIND_ICON_P[current.kind]} size={16} /></span>
        <div className="ap-title">
          <span className="ap-kind">{KIND_LABEL[current.kind]}{versions.length > 1 ? ` · version ${v + 1} of ${versions.length}` : ''}{!current.done ? ' · being made' : ''}</span>
          <b title={current.title}>{current.title}</b>
        </div>
        {versions.length > 1 && (
          <div className="ap-vers" role="group" aria-label="Versions">
            {versions.map((a, i) => <button key={a.key} className={i === v ? 'on' : undefined} aria-pressed={i === v} aria-label={`Version ${i + 1}`} onClick={() => onPick(a)}>v{i + 1}</button>)}
          </div>
        )}
        {prev && current.kind !== 'image' && current.done && <button className={`btn quiet sm ap-cmp${cmp ? ' on' : ''}`} aria-pressed={cmp} onClick={() => setCmp(!cmp)}>Changes</button>}
        <button className="btn quiet icon-only" aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => setFull(!full)}><Icon name={full ? 'shrink' : 'expand'} /></button>
        <button className="btn quiet icon-only" aria-label="Close panel" onClick={onClose}><Icon name="x" /></button>
      </header>
      {cmp && prev ? <DiffView a={prev} b={current} va={v} vb={v + 1} /> : <div className="ap-body" onMouseUp={grab} onKeyUp={(e) => e.shiftKey && grab()}>
        {current.kind === 'slides' && <SlidesView art={current} />}
        {current.kind === 'doc' && <DocView art={current} onSave={save} />}
        {current.kind === 'canvas' && <CanvasView art={current} onSave={save} />}
        {current.kind === 'chart' && <ChartView art={current} />}
        {current.kind === 'image' && <ImageView key={`${current.key}:${current.done}`} art={current} />}
        {current.kind === 'html' && <HtmlView art={current} onSave={save} />}
      </div>}
      {onAsk && current.done && (
        <form className="ap-ask" data-scout-avoid onSubmit={(e) => { e.preventDefault(); send(); }}>
          {sel && <button type="button" className={`ap-sel${useSel ? ' on' : ''}`} aria-pressed={useSel} onClick={() => setUseSel(!useSel)} title={sel}><Icon name={useSel ? 'check' : 'pointer'} size={12} />Only the selected part · {sel.length > 42 ? `“${sel.slice(0, 40)}…”` : `“${sel}”`}</button>}
          <div className="ap-ask-row">
            <Icon name="wand" size={16} />
            <label className="sr-only" htmlFor="ap-ask">Ask the AI to change this {KIND_LABEL[current.kind].toLowerCase()}</label>
            <input id="ap-ask" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={busy ? 'Wait for the answer to finish…' : sel && useSel ? 'How should the selected part change?' : `Ask to change this ${KIND_LABEL[current.kind].toLowerCase()}…`} disabled={busy} autoComplete="off" />
            <button type="submit" className="btn primary icon-only sm" aria-label="Ask for a new version" disabled={busy || !ask.trim()}><Icon name="send" size={14} /></button>
          </div>
          <small className="faint">Makes version {versions.length + 1} in the chat; this one stays.</small>
        </form>
      )}
    </aside>
  );
}

function DiffView({ a, b, va, vb }: { a: Artifact; b: Artifact; va: number; vb: number }) {
  const d = useMemo(() => lineDiff(a.body, b.body), [a.body, b.body]);
  const add = d.filter((x) => x.t === '+').length, del = d.filter((x) => x.t === '-').length;
  // Long runs of unchanged lines fold away, keeping 2 lines of context around each change.
  const near = (i: number) => d.slice(Math.max(0, i - 2), i + 3).some((x) => x.t !== ' ');
  const rows: ({ t: ' ' | '+' | '-'; l: string } | number)[] = [];
  let skip = 0;
  d.forEach((x, i) => { if (x.t === ' ' && !near(i)) { skip++; return; } if (skip) { rows.push(skip); skip = 0; } rows.push(x); });
  if (skip) rows.push(skip);
  return (
    <div className="ap-body diff-view">
      <p className="diff-sum"><b>Version {va} → version {vb}</b><span className="mono diff-add">+{add}</span><span className="mono diff-del">−{del}</span><span className="faint">lines</span></p>
      {add + del === 0 ? <p className="ap-empty">These two versions are the same.</p> : (
        <pre className="diff" tabIndex={0} aria-label="Changes between the versions">{rows.map((r, i) => typeof r === 'number'
          ? <span key={i} className="diff-fold">··· {r} unchanged line{r === 1 ? '' : 's'}</span>
          : <span key={i} className={r.t === '+' ? 'diff-add' : r.t === '-' ? 'diff-del' : undefined}><i aria-label={r.t === '+' ? 'added' : r.t === '-' ? 'removed' : undefined}>{r.t}</i>{r.l || ' '}</span>)}</pre>
      )}
    </div>
  );
}

function Writing({ what }: { what: string }) {
  return <div className="ap-writing" role="status"><Spinner />Scout is writing the {what}…</div>;
}

// ---------- Slides ----------
const THEMES = [['hive', 'Hive'], ['paper', 'Paper'], ['ink', 'Ink']] as const;
type Theme = (typeof THEMES)[number][0];

export function SlideCard({ s, i, theme }: { s: Slide; i: number; theme: Theme }) {
  return (
    <div className={`slide th-${theme} ly-${s.layout}${s.layout === 'title' ? ' title' : ''}`} data-artifact>
      <div className="slide-in">
        {s.layout === 'quote' ? <>
          <blockquote className="slide-q">{s.quote}</blockquote>
          {(s.by || s.title) && <p className="slide-by">{s.by ?? s.title}</p>}
        </> : s.layout === 'stat' ? <>
          {s.title && <h2>{s.title}</h2>}
          <b className="slide-stat">{s.stat}</b>
          {s.caption && <p className="slide-cap">{s.caption}</p>}
        </> : s.layout === 'columns' ? <>
          {s.title && <h2>{s.title}</h2>}
          <div className="slide-cols"><Markdown text={s.left ?? ''} className="slide-md" /><Markdown text={s.right ?? ''} className="slide-md" /></div>
        </> : <>
          {s.title && <h2>{s.title}</h2>}
          {s.body && <Markdown text={s.body} className="slide-md" />}
        </>}
      </div>
      <span className="slide-n" aria-hidden="true">{i + 1}</span>
    </div>
  );
}

function SlidesView({ art }: { art: Artifact }) {
  const slides = useMemo(() => slidesOf(art.body), [art.body]);
  const [at, setAt] = useState(0);
  const [theme, setTheme] = useState<Theme>('hive');
  const stage = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useState(false);
  const [clock, setClock] = useState(0);
  const cur = Math.min(at, Math.max(0, slides.length - 1));
  // The presenter's clock: starts when you present, stops when you leave full screen.
  useEffect(() => {
    if (!presenting) return;
    const t0 = Date.now(); setClock(0);
    const id = setInterval(() => setClock(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [presenting]);
  useEffect(() => { if (!art.done) setAt(Math.max(0, slides.length - 1)); }, [slides.length, art.done]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (presenting && e.key === ' ')) { e.preventDefault(); setAt((x) => Math.min(slides.length - 1, x + 1)); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setAt((x) => Math.max(0, x - 1)); }
    };
    const fs = () => setPresenting(!!document.fullscreenElement);
    addEventListener('keydown', k); document.addEventListener('fullscreenchange', fs);
    return () => { removeEventListener('keydown', k); document.removeEventListener('fullscreenchange', fs); };
  }, [slides.length, presenting]);

  const pptx = async () => {
    const { default: PptxGenJS } = await import('pptxgenjs');
    const p = new PptxGenJS();
    p.layout = 'LAYOUT_WIDE';
    const c = theme === 'paper' ? { bg: 'FBF8F1', fg: '1C1A16', acc: 'B7791F' } : theme === 'ink' ? { bg: '0E1116', fg: 'E8EDF3', acc: '7FB3D5' } : { bg: '15120D', fg: 'F3EBDD', acc: 'F2B33D' };
    const font = 'Helvetica';
    slides.forEach((s) => {
      const sl = p.addSlide();
      sl.background = { color: c.bg };
      const lines = plainLines(s.body);
      const head = (y = 0.5) => s.title && sl.addText(s.title, { x: 0.7, y, w: 11.9, h: 0.9, fontSize: 28, bold: true, color: c.fg, fontFace: font });
      const rule = (y = 1.42) => sl.addShape(p.ShapeType.rect, { x: 0.72, y, w: 0.9, h: 0.05, fill: { color: c.acc } });
      const list = (t: string[], x: number, w: number) => t.length && sl.addText(t.map((text) => ({ text, options: { bullet: true, breakLine: true } })), { x, y: 1.75, w, h: 5.2, fontSize: 18, color: c.fg, valign: 'top', paraSpaceAfter: 8, fontFace: font });
      if (s.layout === 'title') {
        sl.addText(s.title, { x: 0.8, y: 2.4, w: 11.7, h: 1.4, fontSize: 40, bold: true, color: c.fg, fontFace: font });
        if (lines.length) sl.addText(lines.join('\n'), { x: 0.8, y: 3.9, w: 11.7, h: 1.4, fontSize: 18, color: c.acc, fontFace: font });
      } else if (s.layout === 'section') {
        sl.addShape(p.ShapeType.rect, { x: 0.8, y: 3.0, w: 1.2, h: 0.06, fill: { color: c.acc } });
        sl.addText(s.title, { x: 0.8, y: 3.2, w: 11.7, h: 1.2, fontSize: 36, bold: true, color: c.fg, fontFace: font });
        if (lines.length) sl.addText(lines.join(' '), { x: 0.8, y: 4.4, w: 11.7, h: 0.8, fontSize: 18, color: c.acc, fontFace: font });
      } else if (s.layout === 'quote') {
        sl.addText(`“${s.quote ?? ''}”`, { x: 1.2, y: 1.6, w: 10.9, h: 3.4, fontSize: 30, italic: true, color: c.fg, fontFace: 'Georgia', valign: 'middle' });
        if (s.by || s.title) sl.addText(`— ${s.by ?? s.title}`, { x: 1.2, y: 5.1, w: 10.9, h: 0.6, fontSize: 16, color: c.acc, fontFace: font });
      } else if (s.layout === 'stat') {
        head(); rule();
        sl.addText(s.stat ?? '', { x: 0.7, y: 2.0, w: 11.9, h: 2.4, fontSize: 96, bold: true, color: c.acc, fontFace: font });
        if (s.caption) sl.addText(s.caption, { x: 0.7, y: 4.5, w: 11.9, h: 1.0, fontSize: 22, color: c.fg, fontFace: font });
      } else if (s.layout === 'columns') {
        head(); rule();
        list(plainLines(s.left ?? ''), 0.7, 5.8); list(plainLines(s.right ?? ''), 6.8, 5.8);
      } else { head(); rule(); list(lines, 0.7, 11.9); }
      if (s.notes) sl.addNotes(s.notes);
    });
    await p.writeFile({ fileName: `${fileSafe(art.title)}.pptx` });
  };
  const esc = (t = '') => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const pdf = () => printHtml(art.title, slides.map((s) => `<section class="s${s.layout === 'title' || s.layout === 'section' ? ' t' : ''}">${s.layout === 'quote' ? `<blockquote style="font:italic 24pt Georgia,serif">“${esc(s.quote)}”</blockquote><p>— ${esc(s.by ?? s.title)}</p>` : `<h2>${esc(s.title)}</h2>${s.layout === 'stat' ? `<p style="font-size:60pt;font-weight:700;margin:0">${esc(s.stat)}</p><p>${esc(s.caption)}</p>` : s.layout === 'columns' ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px"><div>${mdHtml(s.left ?? '')}</div><div>${mdHtml(s.right ?? '')}</div></div>` : mdHtml(s.body)}`}</section>`).join(''), true);
  const present = () => { setPresenting(true); void stage.current?.requestFullscreen?.().catch(() => setPresenting(false)); };

  if (!slides.length) return <Writing what="slides" />;
  if (!art.done) {
    return (
      <div className="slides-build">
        <Writing what={`slides (${slides.length} so far)`} />
        <div className="sb-grid">{slides.map((s, i) => <div key={i} className="sb-cell"><SlideCard s={s} i={i} theme={theme} /></div>)}</div>
      </div>
    );
  }
  return (
    <div className="slides-view">
      <div className="ap-tools">
        <div className="seg" role="group" aria-label="Theme">{THEMES.map(([id, label]) => <button key={id} className={theme === id ? 'on' : undefined} aria-pressed={theme === id} onClick={() => setTheme(id)}>{label}</button>)}</div>
        <span className="grow" />
        <button className="btn ghost sm" onClick={present}><Icon name="play" />Present</button>
        <button className="btn ghost sm" onClick={() => void pptx()}><Icon name="download" />PowerPoint</button>
        <button className="btn ghost sm" onClick={pdf}><Icon name="download" />PDF</button>
      </div>
      <div className={`sv-stage${presenting ? ' presenting' : ''}`} ref={stage} onClick={() => presenting && setAt((x) => Math.min(slides.length - 1, x + 1))}>
        <SlideCard s={slides[cur]!} i={cur} theme={theme} />
        {slides[cur]!.notes && !presenting && <p className="sv-notes"><b>Notes</b> {slides[cur]!.notes}</p>}
        {presenting && (
          <div className="sv-pres" aria-live="off">
            <span className="mono">{String(Math.floor(clock / 60)).padStart(2, '0')}:{String(clock % 60).padStart(2, '0')}</span>
            {slides[cur + 1] ? <span>Next: {slides[cur + 1]!.title || slides[cur + 1]!.quote || `Slide ${cur + 2}`}</span> : <span>Last slide</span>}
          </div>
        )}
        <div className="sv-nav">
          <button className="btn quiet icon-only" aria-label="Previous slide" disabled={cur === 0} onClick={(e) => { e.stopPropagation(); setAt(cur - 1); }}><Icon name="left" /></button>
          <span className="mono">{cur + 1} / {slides.length}</span>
          <button className="btn quiet icon-only" aria-label="Next slide" disabled={cur === slides.length - 1} onClick={(e) => { e.stopPropagation(); setAt(cur + 1); }}><Icon name="right" /></button>
        </div>
      </div>
      <div className="sv-strip" role="group" aria-label="All slides">
        {slides.map((s, i) => (
          <button key={i} className={`sv-thumb${i === cur ? ' on' : ''}`} aria-label={`Slide ${i + 1}: ${s.title}`} aria-current={i === cur || undefined} onClick={() => setAt(i)}>
            <span aria-hidden="true"><SlideCard s={s} i={i} theme={theme} /></span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Document ----------
/** Wraps the selection in the textarea with Markdown, or starts each selected line with a prefix. */
function mdWrap(el: HTMLTextAreaElement, set: (v: string) => void, kind: 'bold' | 'italic' | 'code' | 'h2' | 'list' | 'num' | 'quote' | 'link') {
  const { selectionStart: a, selectionEnd: b, value: v } = el;
  const sel = v.slice(a, b);
  let next: string, ca = a, cb = b;
  if (kind === 'bold' || kind === 'italic' || kind === 'code') {
    const m = kind === 'bold' ? '**' : kind === 'italic' ? '*' : '`';
    const inner = sel || (kind === 'bold' ? 'bold text' : kind === 'italic' ? 'italic text' : 'code');
    next = v.slice(0, a) + m + inner + m + v.slice(b); ca = a + m.length; cb = ca + inner.length;
  } else if (kind === 'link') {
    const inner = sel || 'link text';
    next = `${v.slice(0, a)}[${inner}](https://)${v.slice(b)}`; ca = a + inner.length + 3; cb = ca + 8;
  } else {
    const start = v.lastIndexOf('\n', a - 1) + 1;
    const block = v.slice(start, b);
    const pre = (i: number) => (kind === 'h2' ? '## ' : kind === 'list' ? '- ' : kind === 'num' ? `${i + 1}. ` : '> ');
    const done = block.split('\n').map((l, i) => pre(i) + l.replace(/^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/, '')).join('\n');
    next = v.slice(0, start) + done + v.slice(b); ca = start; cb = start + done.length;
  }
  set(next);
  requestAnimationFrame(() => { el.focus(); el.setSelectionRange(ca, cb); });
}
const MD_TOOLS = [['bold', 'B', 'Bold (Ctrl+B)'], ['italic', 'I', 'Italic (Ctrl+I)'], ['h2', 'H', 'Heading'], ['list', '•', 'Bulleted list'], ['num', '1.', 'Numbered list'], ['quote', '“', 'Quote'], ['code', '</>', 'Code'], ['link', '↗', 'Link (Ctrl+K)']] as const;

function DocView({ art, onSave }: { art: Artifact; onSave?: (body: string) => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(art.body);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setText(art.body), [art.body]);
  const dirty = text !== art.body;
  const word = async () => {
    setBusy(true);
    try {
      const [D, { toDocx }] = await Promise.all([import('docx'), import('./docx')]);
      download(`${fileSafe(art.title)}.docx`, await toDocx(D, art.title, text));
    } finally { setBusy(false); }
  };
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const kind = k === 'b' ? 'bold' : k === 'i' ? 'italic' : k === 'k' ? 'link' : k === 's' ? 'save' : null;
    if (!kind) return;
    e.preventDefault();
    if (kind === 'save') { if (dirty && onSave) void doSave(); return; }
    mdWrap(e.currentTarget, setText, kind);
  };
  const doSave = async () => { if (!onSave) return; setSaving(true); try { await onSave(text); } catch { /* the toast said why */ } finally { setSaving(false); } };
  const words = useMemo(() => (text.match(/[\p{L}\p{N}']+/gu) ?? []).length, [text]);
  return (
    <div className="doc-view">
      {art.done && (
        <div className="ap-tools">
          <div className="seg" role="group" aria-label="View"><button className={!edit ? 'on' : undefined} aria-pressed={!edit} onClick={() => setEdit(false)}>Read</button><button className={edit ? 'on' : undefined} aria-pressed={edit} onClick={() => setEdit(true)}>Edit</button></div>
          {dirty && <span className="faint cv-dirty">Unsaved changes</span>}
          <span className="grow" />
          {dirty && onSave && <button className="btn primary sm" disabled={saving} onClick={() => void doSave()}>{saving ? <Spinner /> : <Icon name="check" size={14} />}Save</button>}
          <button className="btn ghost sm" onClick={() => printHtml(art.title, mdHtml(text))}><Icon name="download" />PDF</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => void word()}>{busy ? <Spinner /> : <Icon name="download" />}Word</button>
          <button className="btn ghost sm" onClick={() => download(`${fileSafe(art.title)}.md`, text, 'text/markdown')}><Icon name="download" />Markdown</button>
        </div>
      )}
      {edit ? (
        <div className="doc-edit-wrap">
          <div className="doc-bar" role="toolbar" aria-label="Formatting">
            {MD_TOOLS.map(([k, label, tip]) => <button key={k} type="button" className={`doc-b b-${k}`} title={tip} aria-label={tip} onMouseDown={(e) => e.preventDefault()} onClick={() => ta.current && mdWrap(ta.current, setText, k)}>{label}</button>)}
            <span className="grow" />
            <span className="faint doc-count">{words.toLocaleString()} words</span>
          </div>
          <div className="doc-split">
            <textarea ref={ta} className="doc-edit" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} aria-label="Edit the document (Markdown)" spellCheck />
            <div className="doc-paper doc-live" aria-label="Preview"><Markdown text={text} className="md doc-md" /></div>
          </div>
        </div>
      ) : <div className="doc-paper" data-artifact><Markdown text={text} className="md doc-md" />{!art.done && <Writing what="document" />}</div>}
    </div>
  );
}

// ---------- Chart ----------
const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#999';
const fmt = (n: number) => Math.abs(n) >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e4 ? `${+(n / 1e3).toFixed(1)}k` : `${+n.toFixed(2)}`;

function ChartView({ art }: { art: Artifact }) {
  const spec = useMemo(() => chartOf(art.body), [art.body]);
  const [type, setType] = useState<ChartSpec['type'] | null>(null);
  const [table, setTable] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  if (!art.done && !spec) return <Writing what="chart" />;
  if (!spec) return <p className="ap-empty">This chart couldn’t be read. Ask Scout to make it again.</p>;
  const t = type ?? spec.type;
  const csv = () => download(`${fileSafe(spec.title)}.csv`, [['Label', ...spec.series.map((s) => s.name)], ...spec.labels.map((l, i) => [l, ...spec.series.map((s) => s.data[i] ?? '')])].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  const png = () => {
    const el = svg.current!; const w = el.viewBox.baseVal.width, h = el.viewBox.baseVal.height;
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const x = c.getContext('2d')!; x.fillStyle = cssVar('--panel'); x.fillRect(0, 0, c.width, c.height); x.scale(2, 2); x.drawImage(img, 0, 0); c.toBlob((b) => b && download(`${fileSafe(spec.title)}.png`, b)); };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(el))}`;
  };
  return (
    <div className="chart-view">
      <div className="ap-tools">
        <div className="seg" role="group" aria-label="Chart type">{(['bar', 'line', 'area', 'pie'] as const).map((k) => <button key={k} className={t === k ? 'on' : undefined} aria-pressed={t === k} onClick={() => setType(k)}>{k[0]!.toUpperCase() + k.slice(1)}</button>)}</div>
        <button className="btn quiet sm" aria-pressed={table} onClick={() => setTable(!table)}><Icon name={table ? 'chart' : 'cards'} size={14} />{table ? 'Chart' : 'Table'}</button>
        <span className="grow" />
        <button className="btn ghost sm" onClick={png}><Icon name="download" />PNG</button>
        <button className="btn ghost sm" disabled={table} onClick={() => svg.current && download(`${fileSafe(spec.title)}.svg`, new XMLSerializer().serializeToString(svg.current), 'image/svg+xml')}><Icon name="download" />SVG</button>
        <button className="btn ghost sm" onClick={csv}><Icon name="download" />CSV</button>
      </div>
      <div className="chart-card">
        <h3>{spec.title}</h3>
        {table ? (
          <div className="ap-scroll"><table className="tbl">
            <thead><tr><th>Label</th>{spec.series.map((s) => <th key={s.name} className="r">{s.name}{spec.unit ? ` (${spec.unit})` : ''}</th>)}</tr></thead>
            <tbody>{spec.labels.map((l, i) => <tr key={i}><td>{l}</td>{spec.series.map((s) => <td key={s.name} className="r">{(s.data[i] ?? 0).toLocaleString()}</td>)}</tr>)}</tbody>
          </table></div>
        ) : <Chart spec={{ ...spec, type: t }} svgRef={svg} />}
      </div>
    </div>
  );
}

export function Chart({ spec, svgRef, mini = false }: { spec: ChartSpec; svgRef?: React.Ref<SVGSVGElement>; mini?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const pal = useMemo(() => ['--honey', '--teal', '--sage', '--copper', '--text-2', '--red'].map(cssVar), []);
  const ink = useMemo(() => ({ text: cssVar('--text-2'), faint: cssVar('--text-3'), line: cssVar('--line') }), []);
  const W = 640, H = mini ? 200 : 360, L = 48, R = 16, T = 16, B = 44;
  const font = { fontFamily: 'Geist, system-ui, sans-serif', fontSize: 11 };
  const n = spec.labels.length;
  if (spec.type === 'pie') {
    const vals = spec.labels.map((_, i) => Math.max(0, spec.series[0]!.data[i] ?? 0));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    let a0 = -Math.PI / 2;
    const cx = 180, cy = H / 2, r = Math.min(140, H / 2 - 20);
    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label={`${spec.title}: pie chart`} xmlns="http://www.w3.org/2000/svg">
        {vals.map((v, i) => {
          const a1 = a0 + (v / sum) * Math.PI * 2; const big = a1 - a0 > Math.PI ? 1 : 0;
          const d = `M${cx},${cy} L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${big} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)} Z`;
          a0 = a1;
          return <path key={i} d={d} fill={pal[i % pal.length]} stroke={cssVar('--panel')} strokeWidth="2" opacity={hover === null || hover === i ? 1 : 0.45} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}><title>{`${spec.labels[i]}: ${fmt(v)}${spec.unit ? ` ${spec.unit}` : ''} (${Math.round((v / sum) * 100)}%)`}</title></path>;
        })}
        {spec.labels.slice(0, 12).map((l, i) => (
          <g key={i} transform={`translate(360 ${cy - Math.min(n, 12) * 11 + i * 22})`}>
            <rect width="10" height="10" rx="2" fill={pal[i % pal.length]} />
            <text x="16" y="9" fill={ink.text} {...font} fontSize={12}>{`${l} · ${Math.round((vals[i]! / sum) * 100)}%`}</text>
          </g>
        ))}
      </svg>
    );
  }
  const all = spec.series.flatMap((s) => s.data);
  const max = Math.max(0, ...all), min = Math.min(0, ...all);
  const span = max - min || 1;
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / span);
  const step = (W - L - R) / Math.max(1, n);
  const x = (i: number) => L + step * i + step / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + span * f);
  const every = Math.ceil(n / (mini ? 6 : 12));
  return (
    <div className="chart-wrap">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label={`${spec.title}: ${spec.type} chart of ${spec.series.map((s) => s.name).join(', ')}`} xmlns="http://www.w3.org/2000/svg" onMouseLeave={() => setHover(null)}>
        {ticks.map((v, i) => <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={ink.line} strokeDasharray={v === 0 ? undefined : '2 4'} /><text x={L - 8} y={y(v) + 4} textAnchor="end" fill={ink.faint} {...font}>{fmt(v)}</text></g>)}
        {spec.labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={H - B + 18} textAnchor="middle" fill={ink.faint} {...font}>{l.length > 12 ? `${l.slice(0, 11)}…` : l}</text>)}
        {hover !== null && <rect x={L + step * hover} y={T} width={step} height={H - T - B} fill={ink.line} opacity=".5" />}
        {spec.type === 'bar' && spec.series.map((s, si) => {
          const bw = Math.min(36, (step * 0.72) / spec.series.length);
          return s.data.map((v, i) => <rect key={`${si}-${i}`} x={x(i) - (bw * spec.series.length) / 2 + bw * si} y={Math.min(y(v), y(0))} width={bw - 2} height={Math.max(1, Math.abs(y(v) - y(0)))} rx="3" fill={pal[si % pal.length]} />);
        })}
        {(spec.type === 'line' || spec.type === 'area') && spec.series.map((s, si) => {
          const pts = s.data.map((v, i) => `${x(i)},${y(v)}`).join(' ');
          return (
            <g key={si}>
              {spec.type === 'area' && <polygon points={`${x(0)},${y(0)} ${pts} ${x(s.data.length - 1)},${y(0)}`} fill={pal[si % pal.length]} opacity=".18" />}
              <polyline points={pts} fill="none" stroke={pal[si % pal.length]} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
              {s.data.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 4.5 : 2.5} fill={pal[si % pal.length]} />)}
            </g>
          );
        })}
        {spec.labels.map((_, i) => <rect key={i} x={L + step * i} y={T} width={step} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />)}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }} role="status">
          <b>{spec.labels[hover]}</b>
          {spec.series.map((s, si) => <span key={si}><i style={{ background: pal[si % pal.length] }} />{s.name}: {fmt(s.data[hover] ?? 0)}{spec.unit ? ` ${spec.unit}` : ''}</span>)}
        </div>
      )}
      {spec.series.length > 1 && <div className="chart-legend">{spec.series.map((s, si) => <span key={si}><i style={{ background: pal[si % pal.length] }} />{s.name}</span>)}</div>}
    </div>
  );
}

// ---------- Picture ----------
type Ver = { seed: number; shape: Shape };
function ImageView({ art }: { art: Artifact }) {
  const [vers, setVers] = useState<Ver[]>(() => [{ seed: seedOf(art.body.trim()), shape: 'square' }]);
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const v = vers[at]!;
  const req = art.done ? { prompt: art.body, seed: v.seed, shape: v.shape } : null;
  const pic = usePicture(req);
  const now = useClock(!!pic && pic.state !== 'ok' && pic.state !== 'fail');
  if (!art.done) return <Writing what="picture" />;
  const add = (shape: Shape, seed = Math.floor(Math.random() * 1e6)) => { setVers((x) => [...x, { seed, shape }]); setAt(vers.length); };
  const st = pic?.state ?? 'queued';
  const { w, h } = SHAPES[v.shape];
  const paintS = pic?.sent ? ((pic.state === 'ok' ? pic.ms! : now - pic.sent) / 1000).toFixed(1) : null;
  const waitS = pic?.retryAt ? Math.max(0, Math.ceil((pic.retryAt - now) / 1000)) : 0;
  const steps: { k: string; label: string; detail?: string; state: 'done' | 'live' | 'next' | 'fail' }[] = [
    { k: 'prompt', label: 'Prompt written', detail: `${art.body.trim().split(/\s+/).length} words, by the AI that answered`, state: 'done' },
    ...((pic?.waits ?? 0) > 0 || st === 'wait' ? [{ k: 'wait', label: st === 'wait' ? `Waiting for a free slot · ${waitS} s` : 'Waited for a free slot', detail: st === 'wait' ? pic?.note : 'The free service makes one picture every ~45 s', state: st === 'wait' ? 'live' as const : 'done' as const }] : []),
    { k: 'paint', label: st === 'ok' ? `Painted in ${paintS} s` : st === 'paint' ? `Painting · ${paintS} s` : 'Painting', detail: `${w} × ${h} · seed ${v.seed}`, state: st === 'ok' ? 'done' : st === 'paint' ? 'live' : st === 'fail' ? 'fail' : 'next' },
    { k: 'got', label: st === 'ok' ? 'Received' : 'Receive', detail: st === 'ok' ? `${pic!.w ?? w} × ${pic!.h ?? h} px · ${kb(pic!.bytes)}` : st === 'fail' ? pic?.note : undefined, state: st === 'ok' ? 'done' : st === 'fail' ? 'fail' : 'next' },
  ];
  const save = () => pic?.blob && download(`${fileSafe(art.title)}${v.seed !== vers[0]!.seed ? `-${v.seed}` : ''}.jpg`, pic.blob);
  return (
    <div className="image-view">
      <div className="ap-tools">
        <div className="seg" role="group" aria-label="Shape">
          {(Object.keys(SHAPES) as Shape[]).map((k) => <button key={k} className={v.shape === k ? 'on' : undefined} aria-pressed={v.shape === k} onClick={() => { if (v.shape === k) return; const i = vers.findIndex((x) => x.shape === k && x.seed === v.seed); if (i >= 0) setAt(i); else add(k, v.seed); }}>{SHAPES[k].label}</button>)}
        </div>
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => add(v.shape)}><Icon name="refresh" />Another version</button>
        <button className="btn ghost sm" onClick={save} disabled={st !== 'ok'}><Icon name="download" />Download</button>
      </div>
      <figure className={`pic-stage ${v.shape} ${st}`} aria-busy={st !== 'ok' && st !== 'fail'}>
        {st === 'ok' && pic?.url
          ? <img key={pic.url} className="pic-img" src={pic.url} alt={art.body.slice(0, 200)} width={pic.w} height={pic.h} />
          : (
            <div className="pic-canvas" role="status">
              <span className="pic-grain" aria-hidden="true" />
              <span className="pic-status">
                {st === 'fail' ? <><Icon name="info" size={18} /><b>No picture this time</b><small>{pic?.note}</small><button className="btn ghost sm" onClick={() => add(v.shape, v.seed + 1)}><Icon name="refresh" />Try again</button></>
                  : st === 'wait' ? <><span className="pic-count mono">{waitS}<small>s</small></span><b>Waiting for a free slot</b><small>{pic?.note}</small></>
                  : st === 'paint' ? <><span className="pic-count mono">{paintS}<small>s</small></span><b>Painting {w} × {h}</b><small>Usually 10–30 s on the free service</small></>
                  : <><Spinner /><b>Getting ready…</b></>}
              </span>
            </div>
          )}
      </figure>
      <ol className="pic-steps" aria-label="How this picture is being made">
        {steps.map((s) => (
          <li key={s.k} className={s.state}>
            <span className="pic-dot" aria-hidden="true">{s.state === 'done' ? <Icon name="check" size={11} /> : s.state === 'fail' ? <Icon name="x" size={11} /> : null}</span>
            <span><b>{s.label}</b>{s.detail && <small>{s.detail}</small>}</span>
          </li>
        ))}
      </ol>
      <div className="pic-prompt">
        <div className="pic-prompt-h"><span className="ap-kind">Prompt</span><span className="grow" /><button className="btn quiet sm" onClick={() => void navigator.clipboard.writeText(art.body.trim()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : 'Copy'}</button></div>
        <p>{art.body.trim()}</p>
        <small className="faint">Made by Pollinations, a free picture service, straight from your browser. Hive keeps the picture here, so Download doesn’t ask again.</small>
      </div>
      {vers.length > 1 && (
        <div className="img-strip" role="group" aria-label="Versions of this picture">
          {vers.map((x, i) => <Thumb key={`${x.shape}${x.seed}`} req={{ prompt: art.body, seed: x.seed, shape: x.shape }} on={i === at} label={`Version ${i + 1}, ${SHAPES[x.shape].label.toLowerCase()}`} onClick={() => setAt(i)} />)}
        </div>
      )}
    </div>
  );
}

function Thumb({ req, on, label, onClick }: { req: PicReq; on: boolean; label: string; onClick: () => void }) {
  const p = usePicture(req, false);
  return (
    <button className={on ? 'on' : undefined} aria-label={label} aria-pressed={on} onClick={onClick}>
      {p?.state === 'ok' && p.url ? <img src={p.url} alt="" /> : <span className={`img-strip-wait${p?.state === 'fail' ? ' fail' : ''}`}>{p?.state === 'fail' ? <Icon name="x" size={14} /> : <Spinner />}</span>}
    </button>
  );
}

// ---------- Web page ----------
function HtmlView({ art, onSave }: { art: Artifact; onSave?: (body: string) => Promise<void> }) {
  const [src, setSrc] = useState<string | null>(null);
  const [code, setCode] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [width, setWidth] = useState<'desktop' | 'tablet' | 'phone'>('desktop');
  const [n, setN] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!art.done) return;
    let live = true;
    post<{ url: string }>('/api/previews', { html: art.body }).then((r) => live && setSrc(r.url), (e) => live && setErr(String(e.message ?? e)));
    return () => { live = false; };
  }, [art.done, art.body]);
  if (!art.done) return <div className="html-view"><Writing what="page" /><pre className="html-code live">{art.body.slice(-3000)}</pre></div>;
  return (
    <div className="html-view">
      <div className="ap-tools">
        <div className="seg" role="group" aria-label="View"><button className={!code ? 'on' : undefined} aria-pressed={!code} onClick={() => setCode(false)}>Preview</button><button className={code ? 'on' : undefined} aria-pressed={code} onClick={() => setCode(true)}>Code</button></div>
        {!code && <div className="seg" role="group" aria-label="Screen width">{(['desktop', 'tablet', 'phone'] as const).map((w) => <button key={w} className={width === w ? 'on' : undefined} aria-pressed={width === w} onClick={() => setWidth(w)}>{w[0]!.toUpperCase() + w.slice(1)}</button>)}</div>}
        <span className="grow" />
        {code && onSave && (draft == null ? <button className="btn ghost sm" onClick={() => setDraft(art.body)}><Icon name="edit" size={14} />Edit</button>
          : <><button className="btn quiet sm" onClick={() => setDraft(null)}>Cancel</button><button className="btn primary sm" disabled={saving || draft === art.body} onClick={() => { setSaving(true); onSave(draft).then(() => setDraft(null), () => {}).finally(() => setSaving(false)); }}>{saving ? <Spinner /> : <Icon name="check" size={14} />}Save</button></>)}
        {code ? <button className="btn ghost sm" onClick={() => void navigator.clipboard.writeText(art.body).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy'}</button>
          : <button className="btn ghost sm icon-only" aria-label="Reload the page" onClick={() => setN(n + 1)}><Icon name="refresh" /></button>}
        {src && <a className="btn ghost sm" href={src} target="_blank" rel="noopener"><Icon name="arrow" />Open in a tab</a>}
        <button className="btn ghost sm" onClick={() => download(`${fileSafe(art.title)}.html`, art.body, 'text/html')}><Icon name="download" />HTML</button>
      </div>
      {code && draft != null ? <textarea className="html-code html-edit" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} aria-label="Edit the page's HTML" autoFocus />
        : code ? <pre className="html-code html-lines" tabIndex={0} aria-label="Page code">{art.body.split('\n').map((l, i) => <span key={i}>{l || ' '}</span>)}</pre>
        : err ? <><p className="ap-empty">The live preview isn’t available here. Download the HTML to open it, or read the code.</p><pre className="html-code" tabIndex={0}>{art.body}</pre></>
        : src ? <div className={`html-stage w-${width}`}><iframe key={n} className="html-frame" src={src} title={art.title} sandbox="allow-scripts allow-modals" /></div> : <Writing what="preview" />}
    </div>
  );
}
