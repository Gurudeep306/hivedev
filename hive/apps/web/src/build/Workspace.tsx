// The Builder workspace: file tree | project chat | preview, code, map and timeline.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { del, get, message, patch, post, put } from '../api';
import { Markdown } from '../chat/Markdown';
import { useCrumb } from '../ui/crumb';
import { Icon } from '../ui/icons';
import { Dialog, HexLoad, Spinner, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import { KIND_LABEL, type BuildBrief } from '../pages/Builder';
import { graphOf, isTest, kindOf, testedFiles, zip, type Files } from './lib';
import { ArchMap, By, CodeView, Preview, Timeline, type BFile, type Cp, type Marks, type Ref, type Task } from './Panes';
import '../styles/builder.css';

type BMsg = { id: string; taskId: string | null; role: 'user' | 'assistant'; text: string; meta: { refs?: Ref[]; pic?: string; source?: string; model?: string; byKey?: string; checkpointId?: string; changed?: string[]; error?: boolean } | null; at: number };
type Live = { askId: string; text: string; source?: string; model?: string; byKey?: string; at: number };
type Data = { build: BuildBrief & { installationId: number | null; defaultBranch: string | null }; files: BFile[]; marks: Marks; task: Task | null; tasks: Task[]; checkpoints: Cp[]; messages: BMsg[]; live: Live | null };
type Right = 'preview' | 'code' | 'map' | 'timeline';
type Pic = { name: string; mime: string; data: string; url: string };

export function BuildPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [qs] = useSearchParams();
  // ?view=code|map|timeline and ?file=path open a pane straight away (links from the Inbox and Scout).
  const [right, setRight] = useState<Right>(() => (['code', 'map', 'timeline'].includes(qs.get('view') ?? '') ? qs.get('view') as Right : 'preview'));
  const [pane, setPane] = useState<'files' | 'chat' | 'right'>(qs.get('view') ? 'right' : 'chat');
  const [open, setOpen] = useState<string | null>(qs.get('file'));
  const [focusCp, setFocusCp] = useState<string | null>(null);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [draft, setDraft] = useState('');
  const [settings, setSettings] = useState(false);
  const [acting, setActing] = useState('');
  useCrumb(d?.build.name);

  const load = useCallback(() => get<Data>(`/api/builds/${id}`).then((r) => { setD(r); setErr(''); }, (e) => setErr(message(e))), [id]);
  useEffect(() => { setD(null); void load(); }, [load]);
  // While the AI writes, watch it; afterwards, one last look picks up the files it wrote.
  useEffect(() => {
    if (!d?.live) return;
    const t = setInterval(() => void load(), 900);
    return () => clearInterval(t);
  }, [d?.live, load]);

  const files: Files = useMemo(() => Object.fromEntries((d?.files ?? []).map((f) => [f.path, f.content])), [d?.files]);
  const tested = useMemo(() => testedFiles(files, graphOf(files).edges), [files]);
  const version = d?.checkpoints[0]?.id ?? '';
  const addRef = useCallback((r: Ref) => { setRefs((x) => [...x.filter((y) => !(y.kind === r.kind && y.path === r.path && y.text === r.text)), r].slice(-8)); setPane('chat'); }, []);
  const openFile = (p: string) => { setOpen(p); setRight('code'); setPane('right'); };

  if (err) return <div className="bd-ws"><div className="bd-empty"><Icon name="info" size={22} /><b>Couldn’t open this project</b><p className="faint">{err}</p><Link className="btn ghost" to="/make">All projects</Link></div></div>;
  if (!d) return <div className="bd-ws"><HexLoad label="Opening the project…" /></div>;

  const busy = !!d.live;
  const act = async (what: string, fn: () => Promise<unknown>, done?: string) => {
    setActing(what);
    try { await fn(); if (done) toast({ kind: 'done', title: done }); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setActing(''); void load(); }
  };
  const save = async (path: string, text: string) => { await act('save', () => put(`/api/builds/${id}/files`, { files: { [path]: text } }), `Saved ${path}`); };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip(files, d.build.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'project'));
    a.download = `${d.build.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'project'}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const markOf = (p: string) => (d.marks.added.includes(p) ? 'A' : d.marks.changed.includes(p) ? 'M' : undefined);

  return (
    <div className="bd-ws">
      <header className="bd-head">
        <div className="bd-title">
          <h1>{d.build.name}</h1>
          <span className="chip">{KIND_LABEL[d.build.kind]}</span>
          {d.build.repo && <span className="chip mono"><Icon name="github" size={12} />{d.build.repo}</span>}
        </div>
        <div className="seg bd-phone-tabs" role="tablist" aria-label="Show">
          {([['files', 'Files'], ['chat', 'Chat'], ['right', right === 'preview' ? 'Preview' : right === 'code' ? 'Code' : right === 'map' ? 'Map' : 'Timeline']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={pane === k} className={pane === k ? 'on' : undefined} onClick={() => setPane(k)}>{l}</button>)}
        </div>
        <div className="bd-head-r">
          <button className="btn ghost sm" onClick={download} aria-label="Download the project as a zip"><Icon name="download" size={14} /><span className="bd-hide-s">Download</span></button>
          <button className="btn ghost sm icon-only" aria-label="Project settings" onClick={() => setSettings(true)}><Icon name="gear" /></button>
        </div>
      </header>

      <div className={`bd-panes show-${pane}`}>
        <aside className="bd-pane bd-files" aria-label="Files">
          <FileTree files={d.files} marks={d.marks} tested={tested} open={open} onOpen={openFile} />
        </aside>

        <section className="bd-pane bd-chat" aria-label="Project chat">
          <TaskBar d={d} acting={acting} busy={busy}
            onKeep={() => void act('keep', () => post(`/api/builds/${id}/keep`), 'Kept: merged into main')}
            onDrop={() => { if (confirm('Drop this task? The project goes back to how it was before it started.')) void act('drop', () => post(`/api/builds/${id}/drop`), 'Dropped: back to where the task started'); }}
            onPr={() => void act('pr', async () => { const r = await post<{ url: string }>(`/api/builds/${id}/pr`); window.open(r.url, '_blank', 'noopener'); }, d.task?.prUrl ? 'Pull request updated' : 'Pull request opened')}
            onLink={() => setSettings(true)} />
          <Messages d={d} onOpen={openFile} onCp={(cp) => { setFocusCp(cp); setRight('timeline'); setPane('right'); }} />
          <Composer id={id} files={Object.keys(files)} refs={refs} setRefs={setRefs} draft={draft} setDraft={setDraft} busy={busy} onSent={() => void load()} />
        </section>

        <section className="bd-pane bd-right" aria-label="Preview, code, map and timeline">
          <div className="bd-tabs" role="tablist" aria-label="View">
            {([['preview', 'globe', 'Preview'], ['code', 'build', 'Code'], ['map', 'layers', 'Map'], ['timeline', 'branch', 'Timeline']] as const).map(([k, ic, l]) => (
              <button key={k} role="tab" aria-selected={right === k} className={right === k ? 'on' : undefined} onClick={() => setRight(k)}><Icon name={ic} size={14} />{l}{k === 'timeline' && <span className="count">{d.checkpoints.length}</span>}</button>
            ))}
            {busy && <span className="bd-writing"><Logo of={[d.live!.byKey, d.live!.model]} size={18} working />Writing…</span>}
          </div>
          <div className="bd-right-body">
            {right === 'preview' && <Preview id={id} files={files} version={version} kind={d.build.kind} onPick={addRef} onFix={(x) => { setDraft(`Fix this error in the preview: ${x}`); setPane('chat'); }} />}
            {right === 'code' && <CodeView file={d.files.find((f) => f.path === open)} tested={!!open && tested.has(open)} mark={open ? markOf(open) : undefined} onSave={save} onAsk={addRef} readOnly={busy} />}
            {right === 'map' && <ArchMap files={files} marks={d.marks} onOpen={openFile} />}
            {right === 'timeline' && <Timeline id={id} cps={d.checkpoints} tasks={d.tasks} focus={focusCp} busy={busy || !!acting} onRestore={async (c) => { if (confirm(`Go back to “${c.message}”? This adds a new checkpoint, so you can undo it.`)) await act('restore', () => post(`/api/builds/${id}/restore`, { checkpointId: c.id }), 'Went back'); }} />}
          </div>
        </section>
      </div>
      {settings && <Settings d={d} onClose={() => setSettings(false)} onSaved={() => void load()} />}
    </div>
  );
}

// ---------- File tree ----------
type TreeNode = { name: string; path: string; dir: boolean; kids: TreeNode[]; file?: BFile };
function treeOf(files: BFile[]) {
  const root: TreeNode = { name: '', path: '', dir: true, kids: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let at = root;
    parts.forEach((p, i) => {
      const path = parts.slice(0, i + 1).join('/');
      let k = at.kids.find((x) => x.name === p && x.dir === (i < parts.length - 1));
      if (!k) { k = { name: p, path, dir: i < parts.length - 1, kids: [], file: i === parts.length - 1 ? f : undefined }; at.kids.push(k); }
      at = k;
    });
  }
  const sort = (n: TreeNode) => { n.kids.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)); n.kids.forEach(sort); };
  sort(root);
  return root;
}
const GLYPH: Record<string, string> = { page: 'globe', script: 'build', style: 'palette', test: 'check', server: 'plug', python: 'chart', data: 'cards', doc: 'doc', asset: 'image' };

function FileTree({ files, marks, tested, open, onOpen }: { files: BFile[]; marks: Marks; tested: Set<string>; open: string | null; onOpen: (p: string) => void }) {
  const [q, setQ] = useState('');
  const [shut, setShut] = useState<Set<string>>(new Set());
  const query = q.trim().toLowerCase();
  const hits = useMemo(() => (query ? files.map((f) => ({ f, name: f.path.toLowerCase().includes(query), n: f.content.toLowerCase().split(query).length - 1 })).filter((x) => x.name || x.n) : []), [files, query]);
  const tree = useMemo(() => treeOf(files), [files]);
  const changed = marks.added.length + marks.changed.length + marks.removed.length;
  const row = (f: BFile, label: string, depth: number, extra?: string) => {
    const m = marks.added.includes(f.path) ? 'A' : marks.changed.includes(f.path) ? 'M' : null;
    return (
      <li key={f.path}>
        <button className={`bd-file${open === f.path ? ' on' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => onOpen(f.path)} aria-current={open === f.path ? 'true' : undefined} title={f.path}>
          <Icon name={GLYPH[kindOf(f.path)] ?? 'doc'} size={13} />
          <span className="bd-file-n">{label}</span>
          {extra && <span className="faint bd-file-x">{extra}</span>}
          {tested.has(f.path) && <span className="bd-tick-s" title="Has a test"><Icon name="check" size={11} /><span className="sr-only">has a test</span></span>}
          {m && <span className={`bd-mark m-${m}`} title={m === 'A' ? 'Added in this task' : 'Changed in this task'}>{m}</span>}
          <By by={f.by} byKey={f.byKey} size={14} />
        </button>
      </li>
    );
  };
  const walk = (n: TreeNode, depth: number): React.ReactNode[] => n.kids.flatMap((k) => k.dir ? [
    <li key={`d:${k.path}`}><button className="bd-dir" style={{ paddingLeft: 10 + depth * 14 }} aria-expanded={!shut.has(k.path)} onClick={() => setShut((s) => { const x = new Set(s); if (x.has(k.path)) x.delete(k.path); else x.add(k.path); return x; })}><Icon name={shut.has(k.path) ? 'right' : 'down'} size={12} /><Icon name="folder" size={13} />{k.name}</button></li>,
    ...(shut.has(k.path) ? [] : walk(k, depth + 1)),
  ] : [row(k.file!, k.name, depth)]);
  return (
    <>
      <div className="bd-files-h">
        <label className="bd-search"><Icon name="search" size={14} /><input placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search files and their contents" /></label>
        <div className="faint bd-files-sum">{files.length} files{changed > 0 && <> · <span className="bd-hl-t">{changed} changed</span></>}{tested.size > 0 && <> · {tested.size} tested</>}</div>
      </div>
      <ul className="bd-tree" aria-label="Project files">
        {query ? (hits.length ? hits.map((h) => row(h.f, h.f.path, 0, h.n ? `${h.n} match${h.n === 1 ? '' : 'es'}` : undefined)) : <li className="faint bd-none">Nothing matches “{q}”.</li>) : walk(tree, 0)}
        {!query && marks.removed.map((p) => <li key={`rm:${p}`}><span className="bd-file gone" style={{ paddingLeft: 10 }}><Icon name="trash" size={13} /><span className="bd-file-n">{p}</span><span className="bd-mark m-D" title="Removed in this task">D</span></span></li>)}
      </ul>
      {files.some((f) => isTest(f.path)) && <p className="faint bd-legend-s"><Icon name="check" size={11} /> has a test · <b className="bd-mark m-A">A</b> added · <b className="bd-mark m-M">M</b> changed</p>}
    </>
  );
}

// ---------- Task bar ----------
function TaskBar({ d, acting, busy, onKeep, onDrop, onPr, onLink }: { d: Data; acting: string; busy: boolean; onKeep: () => void; onDrop: () => void; onPr: () => void; onLink: () => void }) {
  const t = d.task;
  if (!t) return <div className="bd-task idle"><Icon name="branch" size={14} /><span>On <b className="mono">main</b>. Your next ask starts a task on its own branch.</span></div>;
  const n = d.marks.added.length + d.marks.changed.length + d.marks.removed.length;
  return (
    <div className="bd-task">
      <div className="bd-task-l">
        <Icon name="branch" size={14} />
        <span className="bd-task-t"><b title={t.title}>{t.title}</b><span className="mono faint">{t.branch} · {n} file{n === 1 ? '' : 's'} changed</span></span>
      </div>
      <div className="bd-task-r">
        {d.build.repo
          ? <button className="btn ghost sm" disabled={busy || !!acting || !n} onClick={onPr}>{acting === 'pr' ? <Spinner /> : <Icon name="github" size={14} />}{t.prUrl ? 'Update PR' : 'Open PR'}</button>
          : <button className="btn quiet sm" onClick={onLink} title="Link a GitHub repository to open pull requests"><Icon name="github" size={14} />Link</button>}
        <button className="btn quiet sm" disabled={busy || !!acting} onClick={onDrop}>Drop</button>
        <button className="btn primary sm" disabled={busy || !!acting} onClick={onKeep}>{acting === 'keep' ? <Spinner /> : <Icon name="check" size={14} />}Keep</button>
      </div>
    </div>
  );
}

// ---------- Messages ----------
/** The part of a live answer that's words, plus the files being written so far. */
function liveParts(text: string) {
  const at = text.search(/^=== (FILE|DELETE): /m);
  const say = (at < 0 ? text : text.slice(0, at)).trim();
  const files = [...text.matchAll(/^=== (?:FILE|DELETE): (.+?) ===$/gm)].map((m) => m[1]!);
  return { say, files };
}

function Messages({ d, onOpen, onCp }: { d: Data; onOpen: (p: string) => void; onCp: (cp: string) => void }) {
  const end = useRef<HTMLDivElement>(null);
  const live = d.live ? liveParts(d.live.text) : null;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [d.messages.length, d.live?.text.length]);
  const task = new Map(d.tasks.map((t) => [t.id, t]));
  let last: string | null | undefined;
  return (
    <div className="bd-msgs" role="log" aria-live="polite" aria-label="Messages">
      {d.messages.length === 0 && !d.live && (
        <div className="bd-hello">
          <b>What should we change?</b>
          <p className="faint">Type <span className="mono">@</span> to point at a file, use <b>Pick</b> in the preview to point at a part of the page, select code to ask about it, or drop in a screenshot.</p>
        </div>
      )}
      {d.messages.map((m) => {
        const head = m.taskId && m.taskId !== last ? task.get(m.taskId) : undefined;
        last = m.taskId;
        return (
          <div key={m.id}>
            {head && <div className="bd-msg-task"><Icon name="branch" size={12} /><span className="mono">{head.branch}</span><span className="faint">{head.state === 'open' ? 'open' : head.state}</span></div>}
            {m.role === 'user' ? (
              <div className="bd-msg you">
                {(m.meta?.refs?.length || m.meta?.pic) && <div className="bd-refs">{m.meta?.refs?.map((r, i) => <RefChip key={i} r={r} />)}{m.meta?.pic && <span className="bd-ref"><Icon name="image" size={12} />{m.meta.pic}</span>}</div>}
                <div className="bd-bubble">{m.text}</div>
              </div>
            ) : (
              <div className={`bd-msg ai${m.meta?.error ? ' err' : ''}`}>
                <div className="bd-msg-by">{m.meta?.byKey ? <Logo of={[m.meta.byKey, m.meta.model]} size={18} /> : <Icon name="info" size={14} />}<span>{m.meta?.model ?? 'Hive'}</span></div>
                <Markdown text={m.text} />
                {m.meta?.changed && m.meta.changed.length > 0 && (
                  <div className="bd-changed">
                    {m.meta.changed.map((p) => <button key={p} className="bd-ref file" onClick={() => onOpen(p)} disabled={!d.files.some((f) => f.path === p)}><Icon name="doc" size={12} />{p}</button>)}
                    {m.meta.checkpointId && <button className="btn quiet sm" onClick={() => onCp(m.meta!.checkpointId!)}><Icon name="branch" size={12} />See changes</button>}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {live && (
        <div className="bd-msg ai live">
          <div className="bd-msg-by"><Logo of={[d.live!.byKey, d.live!.model]} size={18} working /><span>{d.live!.model ?? 'Starting'}</span></div>
          {live.say ? <Markdown text={live.say} /> : <p className="faint bd-thinking">Reading the project…</p>}
          {live.files.length > 0 && <div className="bd-changed">{live.files.map((p, i) => <span key={p} className="bd-ref file">{i === live.files.length - 1 ? <Spinner /> : <Icon name="check" size={12} />}{p}</span>)}</div>}
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function RefChip({ r, onRemove }: { r: Ref; onRemove?: () => void }) {
  const label = r.kind === 'file' ? `@${r.path}` : r.kind === 'code' ? `${r.path} ${r.lines?.[0]}–${r.lines?.[1]}` : r.path ?? 'element';
  return (
    <span className={`bd-ref k-${r.kind}`} title={r.kind === 'file' ? r.path : r.text.slice(0, 300)}>
      <Icon name={r.kind === 'file' ? 'doc' : r.kind === 'code' ? 'build' : 'pointer'} size={12} />
      <span className="bd-ref-t">{label}</span>
      {onRemove && <button className="bd-ref-x" aria-label={`Remove ${label}`} onClick={onRemove}><Icon name="x" size={11} /></button>}
    </span>
  );
}

// ---------- Composer ----------
function Composer({ id, files, refs, setRefs, draft, setDraft, busy, onSent }: { id: string; files: string[]; refs: Ref[]; setRefs: (f: (r: Ref[]) => Ref[]) => void; draft: string; setDraft: (s: string) => void; busy: boolean; onSent: () => void }) {
  const toast = useToast();
  const ta = useRef<HTMLTextAreaElement>(null);
  const picIn = useRef<HTMLInputElement>(null);
  const [pic, setPic] = useState<Pic | null>(null);
  const [mention, setMention] = useState<{ q: string; at: number; i: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [drag, setDrag] = useState(false);
  const matches = mention ? files.filter((p) => p.toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6) : [];

  const takePic = (f: File | undefined | null) => {
    if (!f || !/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { if (f) toast({ kind: 'fail', title: 'Use a PNG, JPEG, WebP or GIF picture.' }); return; }
    if (f.size > 3_000_000) { toast({ kind: 'fail', title: 'That picture is over 3 MB.' }); return; }
    const r = new FileReader();
    r.onload = () => { const url = String(r.result); setPic({ name: f.name || 'screenshot.png', mime: f.type, data: url.split(',')[1]!, url }); };
    r.readAsDataURL(f);
  };
  const onType = (v: string, caret: number) => {
    setDraft(v);
    const m = /(^|\s)@([\w./-]*)$/.exec(v.slice(0, caret));
    setMention(m ? { q: m[2]!, at: caret - m[2]!.length - 1, i: 0 } : null);
  };
  const choose = (p: string) => {
    if (!mention) return;
    const end = mention.at + 1 + mention.q.length;
    const v = `${draft.slice(0, mention.at)}@${p} ${draft.slice(end)}`;
    setDraft(v); setMention(null);
    setRefs((r) => (r.some((x) => x.kind === 'file' && x.path === p) ? r : [...r, { kind: 'file', path: p, text: '' }]));
    requestAnimationFrame(() => { const t = ta.current; if (t) { t.focus(); t.selectionStart = t.selectionEnd = mention.at + p.length + 2; } });
  };
  const send = async () => {
    const text = draft.trim();
    if (!text || busy || sending) return;
    setSending(true);
    // Files you @mentioned in the text count even if you typed the whole name.
    const named = files.filter((p) => new RegExp(`(^|\\s)@${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(text) && !refs.some((r) => r.kind === 'file' && r.path === p)).map((p) => ({ kind: 'file' as const, path: p, text: '' }));
    try {
      await post(`/api/builds/${id}/ask`, { text, refs: [...refs, ...named], pic: pic ? { name: pic.name, mime: pic.mime, data: pic.data } : undefined });
      setDraft(''); setRefs(() => []); setPic(null);
      onSent();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setSending(false); }
  };

  return (
    <div className={`bd-composer${drag ? ' drag' : ''}`}
      onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); takePic(e.dataTransfer.files[0]); }}>
      {(refs.length > 0 || pic) && (
        <div className="bd-refs">
          {refs.map((r, i) => <RefChip key={i} r={r} onRemove={() => setRefs((x) => x.filter((_, j) => j !== i))} />)}
          {pic && <span className="bd-ref pic"><img src={pic.url} alt="" /><span className="bd-ref-t">{pic.name}</span><button className="bd-ref-x" aria-label="Remove the picture" onClick={() => setPic(null)}><Icon name="x" size={11} /></button></span>}
        </div>
      )}
      {mention && matches.length > 0 && (
        <ul className="bd-mention" role="listbox" aria-label="Files">
          {matches.map((p, i) => <li key={p} role="option" aria-selected={i === mention.i}><button className={i === mention.i ? 'on' : undefined} onMouseDown={(e) => { e.preventDefault(); choose(p); }}><Icon name="doc" size={12} />{p}</button></li>)}
        </ul>
      )}
      <div className="bd-box">
        <textarea ref={ta} rows={2} value={draft} placeholder={busy ? 'Writing… you can type your next ask' : 'Ask for a change. @ to mention a file.'} aria-label="Ask for a change"
          onChange={(e) => onType(e.target.value, e.target.selectionStart)}
          onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); takePic(f); } }}
          onKeyDown={(e) => {
            if (mention && matches.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMention({ ...mention, i: (mention.i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length }); return; }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(matches[mention.i]!); return; }
              if (e.key === 'Escape') { setMention(null); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
          }} />
        <div className="bd-box-r">
          <button className="btn quiet sm icon-only" aria-label="Add a screenshot" title="Add a screenshot (or paste or drop one)" onClick={() => picIn.current?.click()}><Icon name="image" /></button>
          <input ref={picIn} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { takePic(e.target.files?.[0]); e.target.value = ''; }} />
          {busy ? <button className="btn ghost sm" onClick={() => void post(`/api/builds/${id}/stop`).then(onSent)}><Icon name="stop" size={14} />Stop</button>
            : <button className="btn primary sm icon-only" aria-label="Send" disabled={!draft.trim() || sending} onClick={() => void send()}>{sending ? <Spinner /> : <Icon name="send" size={14} />}</button>}
        </div>
      </div>
    </div>
  );
}

// ---------- Settings ----------
type Repo = { installationId: number; fullName: string; private: boolean };
function Settings({ d, onClose, onSaved }: { d: Data; onClose: () => void; onSaved: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [name, setName] = useState(d.build.name);
  const [repos, setRepos] = useState<{ connected: boolean; repos: Repo[] } | null>(null);
  const [repo, setRepo] = useState(d.build.repo ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void get<{ connected: boolean; repos: Repo[] }>('/api/github/repos').then(setRepos, () => setRepos({ connected: false, repos: [] })); }, []);
  const save = async () => {
    setBusy(true);
    try {
      const r = repos?.repos.find((x) => x.fullName === repo);
      await patch(`/api/builds/${d.build.id}`, { name: name.trim() || undefined, ...(repo !== (d.build.repo ?? '') ? (repo ? { repo, installationId: r?.installationId } : { repo: null }) : {}) });
      toast({ kind: 'done', title: 'Saved' }); onSaved(); onClose();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); setBusy(false); }
  };
  const remove = async () => {
    if (!confirm(`Delete “${d.build.name}” and all its checkpoints? Nothing on GitHub is changed.`)) return;
    try { await del(`/api/builds/${d.build.id}`); toast({ kind: 'done', title: 'Project deleted' }); nav('/make'); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <Dialog open title="Project settings" onClose={onClose} footer={<>
      <button className="btn quiet danger" onClick={() => void remove()}><Icon name="trash" />Delete project</button>
      <span className="grow" />
      <button className="btn quiet" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : null}Save</button>
    </>}>
      <label className="bd-field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
      <label className="bd-field"><span>GitHub repository</span>
        {!repos ? <HexLoad label="Looking for repositories…" rows={1} /> : !repos.connected ? <small className="faint">The Hive GitHub App isn’t connected yet. An owner connects it in <Link to="/admin#github">Admin panel → GitHub</Link>.</small> : (
          <select className="input" value={repo} onChange={(e) => setRepo(e.target.value)}><option value="">Not linked</option>{repos.repos.map((r) => <option key={r.fullName} value={r.fullName}>{r.fullName}{r.private ? ' (private)' : ''}</option>)}</select>
        )}
        <small className="faint">When it’s linked, each task can open its own pull request on its branch.</small>
      </label>
    </Dialog>
  );
}
