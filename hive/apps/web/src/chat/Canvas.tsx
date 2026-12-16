import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKE } from 'react';
import { Icon } from '../ui/icons';
import { Spinner } from '../ui/kit';
import { CANVAS_LABEL, canvasJson, canvasOf, download, fileSafe, imageUrl, newId, type Artifact, type Canvas, type MindNode } from './artifacts';

/* The canvas in the side panel: a mind map, a plan board, a mood board or a comparison. You can change it
   directly; "Save" keeps your changes in the chat as part of the answer. */

export function CanvasView({ art, onSave }: { art: Artifact; onSave?: (body: string) => Promise<void> }) {
  const read = useMemo(() => canvasOf(art.body), [art.body]);
  const [c, setC] = useState<Canvas | null>(read);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setC(read); setDirty(false); }, [read]);
  if (!art.done && !c) return <div className="ap-writing" role="status"><Spinner />Scout is drawing the canvas…</div>;
  if (!c) return <p className="ap-empty">This canvas couldn’t be read. Ask Scout to make it again.</p>;
  const change = (next: Canvas) => { setC(next); setDirty(true); };
  const save = async () => { if (!onSave) return; setSaving(true); try { await onSave(canvasJson(c)); setDirty(false); } catch { /* the toast said why */ } finally { setSaving(false); } };
  return (
    <div className={`canvas-view cv-${c.type}`}>
      <div className="ap-tools">
        <span className="chip">{CANVAS_LABEL[c.type]}</span>
        {dirty && <span className="faint cv-dirty">Unsaved changes</span>}
        <span className="grow" />
        {dirty && onSave && art.done && <button className="btn primary sm" onClick={() => void save()} disabled={saving}>{saving ? <Spinner /> : <Icon name="check" size={14} />}Save</button>}
        {dirty && <button className="btn ghost sm" onClick={() => { setC(read); setDirty(false); }}>Undo changes</button>}
        <Exports c={c} />
      </div>
      {c.type === 'mindmap' && <MindMap c={c} onChange={change} />}
      {c.type === 'plan' && <PlanBoard c={c} onChange={change} />}
      {c.type === 'board' && <MoodBoard c={c} onChange={change} />}
      {c.type === 'compare' && <Compare c={c} onChange={change} />}
    </div>
  );
}

// ---------- exports ----------
function outline(n: MindNode, d = 0): string { return `${'  '.repeat(d)}- ${n.text}\n${n.children.map((x) => outline(x, d + 1)).join('')}`; }
const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
function asMarkdown(c: Canvas): string {
  if (c.type === 'mindmap') return `# ${c.title}\n\n${outline(c.root)}`;
  if (c.type === 'plan') return `# ${c.title}\n\n${c.columns.map((col) => `## ${col.name}\n${col.cards.map((k) => `- [${/done/i.test(col.name) ? 'x' : ' '}] ${k.text}${k.note ? ` (${k.note})` : ''}`).join('\n')}`).join('\n\n')}\n`;
  if (c.type === 'board') return `# ${c.title}\n\n${c.items.map((x) => ('image' in x ? `- Picture: ${x.image}` : 'color' in x ? `- Colour ${x.color}${x.name ? ` (${x.name})` : ''}` : 'word' in x ? `- **${x.word}**` : `- ${x.note}`)).join('\n')}\n`;
  return `# ${c.title}\n\n| | ${c.options.join(' | ')} |\n|---|${c.options.map(() => '---').join('|')}|\n${c.rows.map((r) => `| ${r.label} | ${r.values.map((v, i) => (r.best === i ? `**${v}**` : v)).join(' | ')} |`).join('\n')}\n${c.verdict ? `\n${c.verdict}\n` : ''}`;
}
function Exports({ c }: { c: Canvas }) {
  const name = fileSafe(c.title);
  return (
    <>
      {c.type === 'mindmap' && <button className="btn ghost sm" onClick={() => void exportPng(name)}><Icon name="download" />PNG</button>}
      {c.type === 'compare' && <button className="btn ghost sm" onClick={() => download(`${name}.csv`, [['', ...c.options], ...c.rows.map((r) => [r.label, ...r.values])].map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv')}><Icon name="download" />CSV</button>}
      <button className="btn ghost sm" onClick={() => download(`${name}.md`, asMarkdown(c), 'text/markdown')}><Icon name="download" />Markdown</button>
    </>
  );
}
/** The mind map as a PNG, with the theme's colours written into it. */
async function exportPng(name: string) {
  const svg = document.querySelector<SVGSVGElement>('.mm-svg');
  if (!svg) return;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const src = svg.querySelectorAll<SVGElement>('*'), dst = copy.querySelectorAll<SVGElement>('*');
  src.forEach((el, i) => { const cs = getComputedStyle(el); const d = dst[i]!; for (const p of ['fill', 'stroke', 'stroke-width', 'font-size', 'font-weight', 'font-family', 'opacity']) d.setAttribute(p, cs.getPropertyValue(p)); });
  const { width, height } = svg.viewBox.baseVal;
  copy.setAttribute('width', String(width)); copy.setAttribute('height', String(height));
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#111';
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await img.decode();
  const k = 2, cv = document.createElement('canvas');
  cv.width = width * k; cv.height = height * k;
  const g = cv.getContext('2d')!; g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height); g.scale(k, k); g.drawImage(img, 0, 0);
  cv.toBlob((b) => b && download(`${name}.png`, b, 'image/png'), 'image/png');
}

// ---------- mind map ----------
const NW = 176, GX = 64, GY = 14, LINE = 16, CH = 22;
function wrap(t: string, max = CH, lines = 3): string[] {
  const out: string[] = []; let cur = '';
  for (const w of t.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
    if (out.length === lines) break;
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.join(' ').length < t.length) out[out.length - 1] = out[out.length - 1]!.replace(/.{0,1}$/, '…');
  return out;
}
type Laid = { n: MindNode; x: number; y: number; h: number; lines: string[]; depth: number; parent?: Laid; hidden: number };
function layout(root: MindNode, folded: Set<string>): { nodes: Laid[]; w: number; h: number } {
  const nodes: Laid[] = [];
  const size = (n: MindNode, d: number) => { const lines = wrap(n.text, d === 0 ? 18 : CH); return { lines, h: 16 + lines.length * LINE }; };
  const span = (n: MindNode, d: number): number => {
    const own = size(n, d).h;
    const kids = folded.has(n.id) ? [] : n.children;
    return Math.max(own, kids.reduce((s, k) => s + span(k, d + 1), 0) + Math.max(0, kids.length - 1) * GY);
  };
  const place = (n: MindNode, d: number, top: number, parent?: Laid) => {
    const { lines, h } = size(n, d), total = span(n, d);
    const me: Laid = { n, x: d * (NW + GX), y: top + total / 2 - h / 2, h, lines, depth: d, parent, hidden: folded.has(n.id) ? count(n) - 1 : 0 };
    nodes.push(me);
    if (folded.has(n.id)) return;
    const kidsTotal = n.children.reduce((s, k) => s + span(k, d + 1), 0) + Math.max(0, n.children.length - 1) * GY;
    let y = top + (total - kidsTotal) / 2;
    for (const k of n.children) { place(k, d + 1, y, me); y += span(k, d + 1) + GY; }
  };
  place(root, 0, 0);
  return { nodes, w: Math.max(...nodes.map((x) => x.x)) + NW, h: span(root, 0) };
}
const count = (n: MindNode): number => 1 + n.children.reduce((s, k) => s + count(k), 0);
function mapNode(root: MindNode, id: string, f: (n: MindNode) => MindNode | null): MindNode {
  const go = (n: MindNode): MindNode | null => (n.id === id ? f(n) : { ...n, children: n.children.map(go).filter((x): x is MindNode => !!x) });
  return go(root) ?? root;
}
function parentOf(root: MindNode, id: string): MindNode | null {
  for (const k of root.children) { if (k.id === id) return root; const p = parentOf(k, id); if (p) return p; }
  return null;
}

function MindMap({ c, onChange }: { c: Extract<Canvas, { type: 'mindmap' }>; onChange: (c: Canvas) => void }) {
  const [sel, setSel] = useState<string>(c.root.id);
  const [editing, setEditing] = useState<string | null>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const { nodes, w, h } = useMemo(() => layout(c.root, folded), [c.root, folded]);
  const pad = 24, W = w + pad * 2, H = h + pad * 2;
  const set = (root: MindNode) => onChange({ ...c, root });
  const add = (child: boolean) => {
    const n: MindNode = { id: newId(), text: 'New idea', children: [] };
    if (child || sel === c.root.id) set(mapNode(c.root, sel, (x) => ({ ...x, children: [...x.children, n] })));
    else { const p = parentOf(c.root, sel)!; set(mapNode(c.root, p.id, (x) => { const i = x.children.findIndex((k) => k.id === sel); const kids = [...x.children]; kids.splice(i + 1, 0, n); return { ...x, children: kids }; })); }
    setFolded((f) => { const g = new Set(f); g.delete(sel); return g; });
    setSel(n.id); setEditing(n.id);
  };
  const remove = () => { if (sel === c.root.id) return; const p = parentOf(c.root, sel); set(mapNode(c.root, sel, () => null)); setSel(p?.id ?? c.root.id); };
  const rename = (id: string, text: string) => { set(mapNode(c.root, id, (x) => ({ ...x, text: text.trim() || x.text }))); setEditing(null); };
  const key = (e: RKE) => {
    if (editing) return;
    if (e.key === 'Tab') { e.preventDefault(); add(true); } else if (e.key === 'Enter') { e.preventDefault(); add(false); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); } else if (e.key === 'F2') { e.preventDefault(); setEditing(sel); }
  };
  const fit = () => { const el = box.current; if (el) setZoom(Math.max(0.4, Math.min(1.4, (el.clientWidth - 8) / W))); };
  useEffect(fit, [W]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = nodes.find((x) => x.n.id === editing);
  const selected = nodes.find((x) => x.n.id === sel);
  return (
    <>
      <div className="cv-bar" role="toolbar" aria-label="Mind map">
        <button className="btn ghost sm" onClick={() => add(true)} title="Tab"><Icon name="plus" size={14} />Branch</button>
        <button className="btn ghost sm" onClick={() => add(false)} disabled={sel === c.root.id} title="Enter">Sibling</button>
        <button className="btn ghost sm" onClick={() => setEditing(sel)} title="F2"><Icon name="edit" size={14} />Rename</button>
        <button className="btn ghost sm" onClick={remove} disabled={sel === c.root.id} title="Delete"><Icon name="trash" size={14} />Remove</button>
        <span className="grow" />
        <button className="btn quiet icon-only sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, z - 0.15))}>−</button>
        <button className="btn quiet sm" onClick={fit}>Fit</button>
        <button className="btn quiet icon-only sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.15))}><Icon name="plus" size={14} /></button>
      </div>
      <div className="mm-box" ref={box} tabIndex={0} onKeyDown={key} aria-label={`Mind map: ${c.title}. Tab adds a branch, Enter a sibling, F2 renames, Delete removes.`}>
        <div className="mm-stage" style={{ width: W * zoom, height: H * zoom }}>
          <svg className="mm-svg" viewBox={`0 0 ${W} ${H}`} width={W * zoom} height={H * zoom} role="tree" aria-label={c.title}>
            <g transform={`translate(${pad} ${pad})`}>
              {nodes.filter((x) => x.parent).map((x) => { const p = x.parent!, x1 = p.x + NW, y1 = p.y + p.h / 2, x2 = x.x, y2 = x.y + x.h / 2, m = (x1 + x2) / 2; return <path key={`l${x.n.id}`} className={`mm-link d${Math.min(x.depth, 3)}`} d={`M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`} />; })}
              {nodes.map((x) => (
                <g key={x.n.id} className={`mm-node d${Math.min(x.depth, 3)}${x.n.id === sel ? ' sel' : ''}`} transform={`translate(${x.x} ${x.y})`} role="treeitem" aria-selected={x.n.id === sel} aria-label={x.n.text}
                  onClick={() => { setSel(x.n.id); box.current?.focus(); }} onDoubleClick={() => setEditing(x.n.id)}>
                  <rect width={NW} height={x.h} rx={x.depth === 0 ? 12 : 9} />
                  <text x={12} y={8 + LINE - 3}>{x.lines.map((l, i) => <tspan key={i} x={12} dy={i ? LINE : 0}>{l}</tspan>)}</text>
                  {x.n.children.length > 0 && x.depth > 0 && (
                    <g className="mm-fold" transform={`translate(${NW} ${x.h / 2})`} onClick={(e) => { e.stopPropagation(); setFolded((f) => { const g = new Set(f); if (g.has(x.n.id)) g.delete(x.n.id); else g.add(x.n.id); return g; }); }}>
                      <circle r="9" /><text textAnchor="middle" y="4">{x.hidden ? x.hidden : '−'}</text>
                    </g>
                  )}
                </g>
              ))}
            </g>
          </svg>
          {edit && (
            <input className="mm-edit" autoFocus defaultValue={edit.n.text} aria-label="Rename" onFocus={(e) => e.target.select()}
              style={{ left: (edit.x + pad) * zoom, top: (edit.y + pad) * zoom, width: NW * zoom, height: Math.max(34, edit.h * zoom) }}
              onBlur={(e) => rename(edit.n.id, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') rename(edit.n.id, e.currentTarget.value); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
          )}
        </div>
      </div>
      <p className="cv-hint faint">{selected ? `Selected: ${selected.n.text}. ` : ''}Double-click to rename. Tab adds a branch, Enter a sibling.</p>
    </>
  );
}

// ---------- plan board ----------
function PlanBoard({ c, onChange }: { c: Extract<Canvas, { type: 'plan' }>; onChange: (c: Canvas) => void }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const cols = c.columns;
  const move = (id: string, to: number, before?: string) => {
    const card = cols.flatMap((x) => x.cards).find((k) => k.id === id);
    if (!card) return;
    const next = cols.map((x) => ({ ...x, cards: x.cards.filter((k) => k.id !== id) }));
    const dest = next[to]!.cards, i = before ? dest.findIndex((k) => k.id === before) : -1;
    if (i >= 0) dest.splice(i, 0, card); else dest.push(card);
    onChange({ ...c, columns: next });
  };
  const setCard = (id: string, text: string) => { onChange({ ...c, columns: cols.map((x) => ({ ...x, cards: text.trim() ? x.cards.map((k) => (k.id === id ? { ...k, text: text.trim() } : k)) : x.cards.filter((k) => k.id !== id) })) }); setEditing(null); };
  const addCard = (ci: number) => { const id = newId(); onChange({ ...c, columns: cols.map((x, i) => (i === ci ? { ...x, cards: [...x.cards, { id, text: 'New card' }] } : x)) }); setEditing(id); };
  const total = cols.reduce((n, x) => n + x.cards.length, 0), done = cols.filter((x) => /done|finished|complete/i.test(x.name)).reduce((n, x) => n + x.cards.length, 0);
  return (
    <>
      {total > 0 && <div className="plan-progress"><div className="meter" role="meter" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ width: `${(done / total) * 100}%` }} /></div><small className="faint">{done} of {total} done</small></div>}
      <div className="plan-cols">
        {cols.map((col, ci) => (
          <section key={ci} className={`plan-col${over === ci ? ' over' : ''}`} aria-label={col.name}
            onDragOver={(e) => { e.preventDefault(); setOver(ci); }} onDragLeave={() => setOver((o) => (o === ci ? null : o))}
            onDrop={(e) => { e.preventDefault(); if (drag) move(drag, ci); setDrag(null); setOver(null); }}>
            <header><b>{col.name}</b><span className="faint">{col.cards.length}</span></header>
            <ul>
              {col.cards.map((k) => (
                <li key={k.id} className={`plan-card${drag === k.id ? ' dragging' : ''}`} draggable={editing !== k.id}
                  onDragStart={(e) => { setDrag(k.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k.id); }} onDragEnd={() => { setDrag(null); setOver(null); }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (drag && drag !== k.id) move(drag, ci, k.id); setDrag(null); setOver(null); }}>
                  {editing === k.id
                    ? <textarea autoFocus defaultValue={k.text} aria-label="Card text" onFocus={(e) => e.target.select()} onBlur={(e) => setCard(k.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setCard(k.id, e.currentTarget.value); } if (e.key === 'Escape') setEditing(null); }} />
                    : <button className="pc-text" onClick={() => setEditing(k.id)} aria-label={`Edit: ${k.text}`}>{k.text}{k.note && <small>{k.note}</small>}</button>}
                  <span className="pc-move">
                    {ci > 0 && <button aria-label={`Move to ${cols[ci - 1]!.name}`} onClick={() => move(k.id, ci - 1)}><Icon name="left" size={14} /></button>}
                    {ci < cols.length - 1 && <button aria-label={`Move to ${cols[ci + 1]!.name}`} onClick={() => move(k.id, ci + 1)}><Icon name="right" size={14} /></button>}
                  </span>
                </li>
              ))}
            </ul>
            <button className="btn quiet sm plan-add" onClick={() => addCard(ci)}><Icon name="plus" size={14} />Add card</button>
          </section>
        ))}
      </div>
    </>
  );
}

// ---------- mood board ----------
const seedOf = (s: string) => Math.abs([...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7)) % 100000;
function MoodBoard({ c, onChange }: { c: Extract<Canvas, { type: 'board' }>; onChange: (c: Canvas) => void }) {
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const add = () => {
    const t = note.trim(); if (!t) return;
    const item = /^#[0-9a-f]{3,8}$/i.test(t) ? { id: newId(), color: t } : t.toLowerCase().startsWith('picture:') ? { id: newId(), image: t.slice(8).trim() } : { id: newId(), note: t };
    onChange({ ...c, items: [...c.items, item] }); setNote('');
  };
  return (
    <>
      <div className="board">
        {c.items.map((x) => (
          <figure key={x.id} className={`bd-item ${'image' in x ? 'img' : 'color' in x ? 'col' : 'word' in x ? 'word' : 'note'}`}>
            {'image' in x && <BoardPicture prompt={x.image} />}
            {'color' in x && <button className="bd-swatch" style={{ background: x.color }} onClick={() => { void navigator.clipboard.writeText(x.color); setCopied(x.id); setTimeout(() => setCopied(null), 1200); }} aria-label={`Copy ${x.color}`} />}
            {'color' in x && <figcaption><b>{x.name ?? 'Colour'}</b><span className="mono">{copied === x.id ? 'Copied' : x.color}</span></figcaption>}
            {'word' in x && <span className="bd-word">{x.word}</span>}
            {'note' in x && <p>{x.note}</p>}
            <button className="bd-x" aria-label="Remove" onClick={() => onChange({ ...c, items: c.items.filter((y) => y.id !== x.id) })}><Icon name="x" size={12} /></button>
          </figure>
        ))}
      </div>
      <form className="bd-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note, a colour like #E8B04B, or “picture: …”" aria-label="Add to the board" />
        <button className="btn ghost sm" disabled={!note.trim()}>Add</button>
      </form>
    </>
  );
}

/** A picture on the board starts as its description: the free picture service allows only a few pictures a minute,
    so each one is made when you ask for it. */
function BoardPicture({ prompt }: { prompt: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'fail'>('idle');
  return (
    <div className={`bd-pic s-${state}`}>
      {state !== 'idle' && state !== 'fail' && <img src={imageUrl(prompt, seedOf(prompt), 512)} alt={prompt} onLoad={() => setState('done')} onError={() => setState('fail')} />}
      {state !== 'done' && (
        <div className="bd-pic-cap">
          <Icon name="image" size={16} />
          <p>{prompt}</p>
          {state === 'loading' ? <span className="faint"><Spinner /> Making it…</span>
            : <button className="btn ghost sm" onClick={() => setState('loading')}>{state === 'fail' ? 'The free picture service is busy. Try again' : 'Make picture'}</button>}
        </div>
      )}
    </div>
  );
}

// ---------- comparison ----------
function Compare({ c, onChange }: { c: Extract<Canvas, { type: 'compare' }>; onChange: (c: Canvas) => void }) {
  const wins = c.options.map((_, i) => c.rows.filter((r) => r.best === i).length);
  const top = Math.max(...wins);
  return (
    <div className="cmp">
      <div className="cmp-scroll">
        <table className="cmp-tbl">
          <thead><tr><th><span className="sr-only">What</span></th>{c.options.map((o, i) => <th key={i} scope="col">{o}{top > 0 && wins[i] === top && <span className="chip ok">Wins {wins[i]}</span>}</th>)}</tr></thead>
          <tbody>
            {c.rows.map((r, ri) => (
              <tr key={ri}>
                <th scope="row">{r.label}</th>
                {r.values.map((v, i) => (
                  <td key={i} className={r.best === i ? 'best' : undefined}>
                    <button onClick={() => onChange({ ...c, rows: c.rows.map((x, xi) => (xi === ri ? { ...x, best: x.best === i ? undefined : i } : x)) })} aria-pressed={r.best === i} title={r.best === i ? 'Marked better. Click to clear' : 'Mark as better'}>{v || '—'}</button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.verdict && <p className="cmp-verdict"><b>Verdict.</b> {c.verdict}</p>}
      <p className="cv-hint faint">Click a cell to mark the better option for that row.</p>
    </div>
  );
}
