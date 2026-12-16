// The Builder's right-hand panes: live preview, code, architecture map and timeline.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { get, message, post } from '../api';
import { Icon } from '../ui/icons';
import { HexLoad, Spinner, When, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import { diffLines, graphOf, highlight, hunks, kindOf, testedFiles, type Files, type GNode } from './lib';

export type BFile = { path: string; content: string; by: string; byKey: string | null; updatedAt: number };
export type Task = { id: string; title: string; branch: string; state: 'open' | 'kept' | 'dropped'; baseId: string | null; prUrl: string | null; createdAt: number; closedAt: number | null };
export type Cp = { id: string; taskId: string | null; message: string; by: string; byKey: string | null; stat: { added: string[]; changed: string[]; removed: string[] }; at: number };
export type Ref = { kind: 'file' | 'element' | 'code'; path?: string; text: string; lines?: [number, number] };
export type Marks = { added: string[]; changed: string[]; removed: string[] };

/** Who wrote something: your initials, or the AI's logo. */
export function By({ by, byKey, size = 16 }: { by: string; byKey: string | null; size?: number }) {
  if (by === 'you') return <span className="bd-you" role="img" style={{ width: size, height: size }} title="You" aria-label="You">Y</span>;
  if (by === 'template' || by === 'github') return <span className="bd-you" role="img" style={{ width: size, height: size }} title={by === 'github' ? 'From GitHub' : 'From the template'} aria-label={by === 'github' ? 'From GitHub' : 'From the template'}><Icon name={by === 'github' ? 'github' : 'hex'} size={Math.round(size * 0.62)} /></span>;
  return <Logo of={[byKey, by]} size={size} label={by} />;
}

// ---------- Live preview ----------
export function Preview({ id, files, version, kind, onPick, onFix }: { id: string; files: Files; version: string; kind: string; onPick: (r: Ref) => void; onFix: (err: string) => void }) {
  const [state, setState] = useState<{ url: string | null; page?: string; pages: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [page, setPage] = useState<string | undefined>();
  const [width, setWidth] = useState<'desktop' | 'tablet' | 'phone'>('desktop');
  const [pick, setPick] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [n, setN] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let live = true;
    setErrors([]); setPick(false);
    post<{ url: string | null; page?: string; pages: string[] }>(`/api/builds/${id}/preview`, { page }).then((r) => live && (setState(r), setErr('')), (e) => live && setErr(message(e)));
    return () => { live = false; };
  }, [id, version, page, n]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data || e.data.hive !== 1) return;
      const d = e.data as { picked?: { selector: string; html: string; text: string }; nav?: string; error?: string };
      if (d.picked) { setPick(false); onPick({ kind: 'element', path: d.picked.selector, text: d.picked.html }); }
      if (d.nav && state?.pages.includes(d.nav)) setPage(d.nav);
      if (d.error) setErrors((x) => (x.includes(d.error!) ? x : [...x, d.error!].slice(-3)));
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [onPick, state]);
  const togglePick = () => { const v = !pick; setPick(v); frame.current?.contentWindow?.postMessage({ hive: 1, pick: v }, '*'); };
  const server = Object.keys(files).find((p) => kindOf(p) === 'server');

  if (err) return <div className="bd-empty"><Icon name="globe" size={22} /><b>The live preview isn’t available here</b><p className="faint">{err}</p></div>;
  if (!state) return <HexLoad label="Opening the preview…" rows={2} />;
  if (!state.url) return <RunsElsewhere files={files} kind={kind} />;
  return (
    <div className="bd-preview">
      <div className="bd-tools">
        {state.pages.length > 1 && <select className="bd-page" aria-label="Page" value={state.page} onChange={(e) => setPage(e.target.value)}>{state.pages.map((p) => <option key={p}>{p}</option>)}</select>}
        <div className="seg" role="group" aria-label="Screen width">{(['desktop', 'tablet', 'phone'] as const).map((w) => <button key={w} className={width === w ? 'on' : undefined} aria-pressed={width === w} onClick={() => setWidth(w)}>{w[0]!.toUpperCase() + w.slice(1)}</button>)}</div>
        <span className="grow" />
        <button className={`btn sm ${pick ? 'primary' : 'ghost'}`} aria-pressed={pick} onClick={togglePick} title="Click a part of the page to ask about it"><Icon name="pointer" size={14} />{pick ? 'Click something' : 'Pick'}</button>
        <button className="btn ghost sm icon-only" aria-label="Reload the preview" onClick={() => setN(n + 1)}><Icon name="refresh" /></button>
        <a className="btn ghost sm icon-only" href={state.url} target="_blank" rel="noopener" aria-label="Open in a new tab"><Icon name="expand" /></a>
      </div>
      {server && <p className="bd-note"><Icon name="info" size={14} />The preview runs without <span className="mono">{server}</span>, so data stays in memory. For real accounts and data, run it on your computer (Bridge) or in your free cloud box.</p>}
      {errors.length > 0 && (
        <div className="bd-errs" role="status">
          {errors.map((x) => <div key={x} className="bd-err"><Icon name="info" size={14} /><span className="mono">{x}</span><button className="btn ghost sm" onClick={() => onFix(x)}>Ask to fix</button></div>)}
        </div>
      )}
      <div className={`html-stage bd-stage w-${width}`}>
        <iframe ref={frame} key={state.url} className="html-frame" src={state.url} title="Live preview" sandbox="allow-scripts allow-modals allow-forms" />
      </div>
    </div>
  );
}

function RunsElsewhere({ files, kind }: { files: Files; kind: string }) {
  const py = Object.keys(files).filter((p) => p.endsWith('.py'));
  const main = py.find((p) => /(^|\/)(main|app|run)\.py$/.test(p)) ?? py[0];
  const node = Object.keys(files).find((p) => kindOf(p) === 'server');
  const cmds = [main && `python ${main}`, py.some((p) => /test_|_test\.py/.test(p)) && 'python -m pytest', node && `node ${node}`].filter(Boolean) as string[];
  return (
    <div className="bd-empty bd-run">
      <Icon name={kind === 'python' ? 'chart' : 'plug'} size={22} />
      <b>{cmds.length ? 'This one runs on a computer' : 'Nothing to preview yet'}</b>
      <p className="faint">{cmds.length ? 'There’s no web page to show here. Run it on your own computer through Bridge, or in your free cloud box:' : 'Ask for a web page in the chat and it shows here as it’s written.'}</p>
      {cmds.length > 0 && <pre className="bd-cmds mono">{cmds.join('\n')}</pre>}
      {cmds.length > 0 && <div className="row"><Link className="btn ghost sm" to="/bridges"><Icon name="plug" />Bridge</Link><Link className="btn ghost sm" to="/keyring"><Icon name="cloud" />Cloud box</Link></div>}
    </div>
  );
}

// ---------- Code ----------
export function CodeView({ file, tested, mark, onSave, onAsk, readOnly }: { file: BFile | undefined; tested: boolean; mark?: string; onSave: (path: string, text: string) => Promise<void>; onAsk: (r: Ref) => void; readOnly: boolean }) {
  const [text, setText] = useState(file?.content ?? '');
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [saving, setSaving] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null), pre = useRef<HTMLPreElement>(null), gut = useRef<HTMLDivElement>(null);
  useEffect(() => { setText(file?.content ?? ''); setSel(null); }, [file?.path, file?.content]);
  const html = useMemo(() => (file ? highlight(text, file.path) : ''), [text, file]);
  if (!file) return <div className="bd-empty"><Icon name="doc" size={22} /><b>Pick a file</b><p className="faint">Choose a file on the left, or a box on the map.</p></div>;
  const dirty = text !== file.content;
  const lines = text.split('\n').length;
  const save = async () => { if (!dirty || readOnly) return; setSaving(true); try { await onSave(file.path, text); } finally { setSaving(false); } };
  const lineOf = (i: number) => text.slice(0, i).split('\n').length;
  const onSel = () => {
    const t = ta.current!;
    setSel(t.selectionEnd > t.selectionStart ? [t.selectionStart, t.selectionEnd] : null);
  };
  const ask = () => {
    if (!sel) return;
    onAsk({ kind: 'code', path: file.path, text: text.slice(sel[0], sel[1]).slice(0, 3000), lines: [lineOf(sel[0]), lineOf(sel[1])] });
  };
  const sync = () => { const t = ta.current!; pre.current!.scrollTop = t.scrollTop; pre.current!.scrollLeft = t.scrollLeft; gut.current!.scrollTop = t.scrollTop; };
  return (
    <div className="bd-code">
      <div className="bd-tools">
        <span className="bd-path mono" title={file.path}>{file.path}</span>
        {mark && <span className={`bd-mark m-${mark}`} title={mark === 'A' ? 'Added in this task' : 'Changed in this task'}>{mark}</span>}
        {tested && <span className="bd-tick" title="Has a test"><Icon name="check" size={12} />Tested</span>}
        <span className="bd-by-l faint"><By by={file.by} byKey={file.byKey} size={14} />{file.by === 'you' ? 'Edited by you' : file.by === 'template' ? 'From the template' : file.by === 'github' ? 'From GitHub' : `Written by ${file.by}`}</span>
        <span className="grow" />
        {sel ? <button className="btn ghost sm" onClick={ask}><Icon name="chat" size={14} />Ask about lines {lineOf(sel[0])}–{lineOf(sel[1])}</button> : !dirty && <span className="faint bd-hint">Select lines to ask about them</span>}
        {dirty && <button className="btn quiet sm" onClick={() => setText(file.content)}>Undo</button>}
        {dirty && !readOnly && <button className="btn primary sm" disabled={saving} onClick={() => void save()}>{saving ? <Spinner /> : <Icon name="check" size={14} />}Save</button>}
      </div>
      <div className="bd-ed">
        <div className="bd-gut mono" ref={gut} aria-hidden="true">{Array.from({ length: lines }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
        <div className="bd-ed-in">
          <pre className="bd-hl mono" ref={pre} aria-hidden="true" dangerouslySetInnerHTML={{ __html: `${html}\n` }} />
          <textarea ref={ta} className="bd-ta mono" value={text} spellCheck={false} readOnly={readOnly} aria-label={`Code of ${file.path}`}
            onChange={(e) => setText(e.target.value)} onScroll={sync} onSelect={onSel} onMouseUp={onSel} onKeyUp={onSel}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void save(); }
              if (e.key === 'Tab' && !e.shiftKey && !readOnly) {
                e.preventDefault();
                const t = e.currentTarget, a = t.selectionStart;
                setText(text.slice(0, a) + '  ' + text.slice(t.selectionEnd));
                requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 2; });
              }
            }} />
        </div>
      </div>
    </div>
  );
}

// ---------- Architecture map ----------
const NW = 184, NH = 50, GX = 66, GY = 14, PAD = 20;
const KIND_TXT: Record<string, string> = { page: 'Page', script: 'Script', style: 'Styles', test: 'Test', server: 'Server', python: 'Python', data: 'Data', doc: 'Doc', asset: 'File' };
export function ArchMap({ files, marks, onOpen }: { files: Files; marks: Marks; onOpen: (path: string) => void }) {
  const { nodes, edges } = useMemo(() => graphOf(files), [files]);
  const tested = useMemo(() => testedFiles(files, edges), [files, edges]);
  const [hot, setHot] = useState<string | null>(null);
  if (!nodes.length) return <div className="bd-empty"><Icon name="layers" size={22} /><b>No map yet</b><p className="faint">Once there are files, their links show here.</p></div>;
  const pos = new Map(nodes.map((n) => [n.id, { x: PAD + n.col * (NW + GX), y: PAD + n.row * (NH + GY) }]));
  const w = PAD * 2 + (Math.max(...nodes.map((n) => n.col)) + 1) * (NW + GX) - GX;
  const h = PAD * 2 + Math.max(...nodes.map((n) => n.row + 1)) * (NH + GY) - GY;
  const near = (n: GNode) => !hot || n.id === hot || edges.some((e) => (e.from === hot && e.to === n.id) || (e.to === hot && e.from === n.id));
  const mark = (p: string) => (marks.added.includes(p) ? 'A' : marks.changed.includes(p) ? 'M' : '');
  return (
    <div className="bd-map">
      <div className="bd-tools">
        <span className="faint">{nodes.length} files · {edges.length} links, drawn from the code</span>
        <span className="grow" />
        <span className="bd-legend"><i className="lg-load" />loads<i className="lg-imp" />imports<i className="lg-call" />calls</span>
      </div>
      <div className="bd-map-scroll" tabIndex={0} role="region" aria-label="Architecture map">
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="group" aria-label="How the files connect">
          <defs><marker id="bd-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" /></marker></defs>
          {edges.map((e) => {
            const a = pos.get(e.from)!, b = pos.get(e.to)!;
            const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2;
            const back = x2 <= x1;
            const d = back ? `M${a.x + NW / 2} ${a.y + NH} C ${a.x + NW / 2} ${a.y + NH + 40}, ${b.x + NW / 2} ${b.y + NH + 40}, ${b.x + NW / 2} ${b.y + NH}` : `M${x1} ${y1} C ${x1 + GX / 2} ${y1}, ${x2 - GX / 2} ${y2}, ${x2 - 2} ${y2}`;
            const on = hot && (e.from === hot || e.to === hot);
            return <path key={`${e.from}>${e.to}`} d={d} className={`bd-edge e-${e.how}${on ? ' on' : ''}${hot && !on ? ' dim' : ''}`} markerEnd="url(#bd-arrow)" />;
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id)!, m = mark(n.id);
            return (
              <g key={n.id} className={`bd-node k-${n.kind}${hot === n.id ? ' on' : ''}${near(n) ? '' : ' dim'}`} transform={`translate(${p.x} ${p.y})`} tabIndex={0} role="button" aria-label={`${n.id}, ${KIND_TXT[n.kind]}. Open it`}
                onMouseEnter={() => setHot(n.id)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(n.id)} onBlur={() => setHot(null)}
                onClick={() => onOpen(n.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(n.id); } }}>
                <rect width={NW} height={NH} rx={10} />
                <text x={12} y={19} className="bd-n-kind">{KIND_TXT[n.kind]}{n.dir ? ` · ${n.dir}` : ''}</text>
                <text x={12} y={37} className="bd-n-name">{n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}</text>
                {tested.has(n.id) && <g transform={`translate(${NW - (m ? 40 : 22)} 10)`} className="bd-n-tick"><circle cx={6} cy={6} r={7} /><path d="M3 6.2 5.2 8.4 9.2 4" /></g>}
                {m && <text x={NW - 14} y={20} className="bd-n-mark" textAnchor="middle">{m}</text>}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ---------- Timeline ----------
export function Timeline({ id, cps, tasks, focus, busy, onRestore }: { id: string; cps: Cp[]; tasks: Task[]; focus: string | null; busy: boolean; onRestore: (cp: Cp) => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(focus);
  useEffect(() => { if (focus) setOpen(focus); }, [focus]);
  const task = new Map(tasks.map((t) => [t.id, t]));
  let lastTask: string | null | undefined;
  return (
    <div className="bd-time">
      <ol className="bd-cps">
        {cps.map((c, i) => {
          const head = c.taskId !== lastTask && c.taskId ? task.get(c.taskId) : undefined;
          lastTask = c.taskId;
          const n = c.stat.added.length + c.stat.changed.length + c.stat.removed.length;
          return (
            <li key={c.id} className={`bd-cp${c.taskId ? ' in-task' : ''}`}>
              {head && (
                <div className="bd-task-h">
                  <Icon name="branch" size={14} /><b>{head.title}</b><span className="mono faint">{head.branch}</span>
                  <span className={`chip${head.state === 'open' ? ' ok' : ''}`}>{head.state === 'open' ? 'Open' : head.state === 'kept' ? 'Kept' : 'Dropped'}</span>
                  {head.prUrl && <a className="bd-pr" href={head.prUrl} target="_blank" rel="noopener"><Icon name="github" size={12} />Pull request</a>}
                </div>
              )}
              <div className="bd-cp-row">
                <span className="bd-cp-dot" aria-hidden="true" />
                <By by={c.by} byKey={c.byKey} size={20} />
                <div className="bd-cp-main">
                  <span className="bd-cp-msg">{c.message}</span>
                  <span className="faint bd-cp-meta"><When ms={c.at} />{!['you', 'template', 'github'].includes(c.by) && ` · ${c.by}`}{n > 0 && <> · {c.stat.added.length > 0 && <span className="bd-plus">+{c.stat.added.length}</span>} {c.stat.changed.length > 0 && <span>~{c.stat.changed.length}</span>} {c.stat.removed.length > 0 && <span className="bd-minus">−{c.stat.removed.length}</span>}</>}</span>
                </div>
                {n > 0 && <button className="btn quiet sm" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? 'Hide' : 'Changes'}</button>}
                {i > 0 && <button className="btn quiet sm" disabled={busy} onClick={() => void onRestore(c)} title="Make the project look like this again (a new checkpoint, so you can undo it)">Go back here</button>}
              </div>
              {open === c.id && <CpDiff id={id} cid={c.id} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function CpDiff({ id, cid }: { id: string; cid: string }) {
  const [d, setD] = useState<{ files: { path: string; before: string | null; after: string | null }[] } | null>(null);
  const toast = useToast();
  useEffect(() => { void get<typeof d>(`/api/builds/${id}/checkpoints/${cid}`).then(setD, (e) => toast({ kind: 'fail', title: message(e) })); }, [id, cid, toast]);
  if (!d) return <div className="bd-diff"><Spinner /></div>;
  return (
    <div className="bd-diff">
      {d.files.map((f) => {
        const rows = hunks(diffLines(f.before, f.after)).slice(0, 400);
        return (
          <details key={f.path} open={d.files.length <= 3}>
            <summary><span className="mono">{f.path}</span><span className="faint">{f.before === null ? 'added' : f.after === null ? 'removed' : 'changed'}</span></summary>
            <div className="bd-diff-tbl mono" role="table" aria-label={`Changes in ${f.path}`}>
              {rows.map((r, i) => 'gap' in r
                ? <div key={i} className="bd-dl gap" role="row"><span role="cell">⋯ {r.gap} unchanged line{r.gap === 1 ? '' : 's'}</span></div>
                : <div key={i} className={`bd-dl t${r.t === '+' ? 'a' : r.t === '-' ? 'd' : 'c'}`} role="row"><span className="bd-ln" role="cell">{r.a ?? ''}</span><span className="bd-ln" role="cell">{r.b ?? ''}</span><span role="cell"><b aria-hidden="true">{r.t}</b>{r.s || ' '}</span></div>)}
            </div>
          </details>
        );
      })}
    </div>
  );
}
