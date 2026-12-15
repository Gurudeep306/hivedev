import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { del, get, patch, post, type Me } from '../api';
import { KIND_ICON, KIND_LABEL, split, type Artifact, type Kind } from '../chat/artifacts';
import { chatsChanged } from '../chat/ChatList';
import { Markdown } from '../chat/Markdown';
import { BusyBees } from '../ui/Bees';
import { Icon, Mark } from '../ui/icons';
import { Dialog, useToast } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { resetText } from '../ui/limits';
import { CheckNote, RadarMeter, SwarmHive, useRadar, VoteCards, type Cand, type Check, type Task } from '../chat/Tricks';
const Panel = lazy(() => import('../chat/Panel').then((m) => ({ default: m.Panel })));

type Src = { title: string; url: string };
type Meta = { source?: string; model?: string; note?: string; error?: boolean; tool?: Kind; files?: string[]; web?: boolean; sources?: Src[]; searchNote?: string; memory?: string[]; mode?: 'all' | 'swarm'; candidates?: Cand[]; picked?: number; check?: Check; swarm?: Task[] } | null;
type Msg = { id: string; role: 'user' | 'assistant'; text: string; meta: Meta; at: number };
type Source = { id: string; name: string; model: string; free: boolean; house: boolean };
type Ev = { t: 'user'; message: Msg } | { t: 'source'; source: string; model: string; note?: string } | { t: 'delta'; d: string } | { t: 'searching' } | { t: 'waking'; source: string } | { t: 'sources'; hits: Src[]; via: string; note?: string } | { t: 'done'; message: Msg; chat: { id: string; title: string } } | { t: 'error'; message: string }
  | { t: 'cands'; list: { i: number; source: string; model: string }[] } | { t: 'cdelta'; i: number; d: string } | { t: 'cdone'; i: number; ok: boolean; text: string; note?: string }
  | { t: 'checking'; source: string } | { t: 'check'; check: Check | null } | { t: 'swarm'; tasks: Task[] }
  | { t: 'limit'; source: string; label: string; resetsAt: number | null; switchTo: { id: string; name: string }[] };
type Mode = 'all' | 'swarm';
const MODES: Record<Mode, { icon: string; label: string; hint: string }> = {
  all: { icon: 'cards', label: 'Ask every AI', hint: 'Each AI answers; you pick the best' },
  swarm: { icon: 'hex', label: 'Swarm', hint: 'Bees split a big job and write it together' },
};
const TURN: { id: Kind; label: string }[] = [{ id: 'slides', label: 'Slides' }, { id: 'doc', label: 'A document' }, { id: 'chart', label: 'A chart' }, { id: 'html', label: 'A web page' }, { id: 'image', label: 'A picture' }, { id: 'canvas', label: 'A mind map' }];

const TOOLS: { id: Kind; icon: string; label: string; ask: string }[] = [
  { id: 'slides', icon: 'slides', label: 'Slides', ask: 'Make slides about ' },
  { id: 'doc', icon: 'doc', label: 'Document', ask: 'Write a document: ' },
  { id: 'chart', icon: 'chart', label: 'Chart', ask: 'Make a chart of ' },
  { id: 'image', icon: 'image', label: 'Picture', ask: 'Make a picture of ' },
  { id: 'html', icon: 'globe', label: 'Web page', ask: 'Build a web page for ' },
  { id: 'canvas', icon: 'canvas', label: 'Mind map or plan', ask: 'Map out ' },
];
const fileSize = (t: string) => { const b = new Blob([t]).size; return b < 1024 ? `${b} B` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`; };
const FOLLOW: Record<Kind, string[]> = {
  slides: ['Make it shorter', 'Add a slide with a summary table', 'Make the tone more formal'],
  doc: ['Make it more concise', 'Add a short summary at the top', 'Turn this into slides'],
  chart: ['Show it as a line chart', 'Add another series to compare', 'Explain what the chart shows'],
  image: ['Make it more realistic', 'Try a watercolour style', 'Make it a wide banner'],
  html: ['Add a dark mode', 'Make it work better on phones', 'Add a little animation'],
  canvas: ['Go one level deeper', 'Turn this into a plan with steps', 'Turn this into slides'],
};
const TEXT_FILE = /\.(txt|md|csv|tsv|json|js|jsx|ts|tsx|py|java|c|cpp|cs|go|rs|rb|php|html|css|xml|ya?ml|sql|sh|log|ini|toml)$/i;

export function Chat() {
  const me = useOutletContext<Me>();
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [live, setLive] = useState<{ text: string; source?: string; model?: string; notes: string[]; searching?: boolean; waking?: string; sources?: Src[]; searchNote?: string; cands?: Cand[]; checking?: string; check?: Check | null; swarm?: Task[] } | null>(null);
  const [limit, setLimit] = useState<Extract<Ev, { t: 'limit' }> | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [answered, setAnswered] = useState(0);
  const radar = useRadar(answered);
  const [web, setWeb] = useState(() => localStorage.getItem('hive.chat.web') === '1');
  const [shared, setShared] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const [tool, setTool] = useState<Kind | null>(null);
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [source, setSource] = useState(() => localStorage.getItem('hive.chat.source') ?? 'auto');
  const [plus, setPlus] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [listening, setListening] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const justMade = useRef<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  useCrumb(title ?? undefined);

  useEffect(() => { get<{ sources: Source[] }>('/api/chat/sources').then((r) => setSources(r.sources), () => undefined); }, []);
  useEffect(() => { localStorage.setItem('hive.chat.source', source); }, [source]);
  useEffect(() => { localStorage.setItem('hive.chat.web', web ? '1' : '0'); }, [web]);
  useEffect(() => {
    setOpen(null); setFull(false);
    if (!id) { setMsgs([]); setTitle(null); setShared(null); setLoading(false); setTimeout(() => box.current?.focus(), 0); return; }
    if (justMade.current === id) return; // we just made it and are already streaming into it
    setLoading(true);
    get<{ chat: { title: string; shareUrl: string | null }; messages: Msg[] }>(`/api/chats/${id}`).then((r) => {
      setMsgs(r.messages); setTitle(r.chat.title); setShared(r.chat.shareUrl);
      // Opened from the Library: show that thing. On a wide screen, otherwise the last thing made here.
      const want = params.get('open');
      if (want) { setOpen(want); setParams({}, { replace: true }); return; }
      if (matchMedia('(min-width: 1101px)').matches) {
        const last = r.messages.flatMap((m) => (m.role === 'assistant' ? split(m.text, m.id) : [])).filter((s) => s.type === 'art').at(-1);
        if (last?.type === 'art') setOpen(last.art.key);
      }
    }, () => { toast({ kind: 'fail', title: 'That chat doesn’t exist' }); nav('/'); }).finally(() => setLoading(false));
  }, [id, nav, toast]);
  useEffect(() => () => stop.current?.abort(), []);

  // Everything Scout made in this chat, oldest first; the live answer's too.
  const arts = useMemo(() => {
    const all: Artifact[] = [];
    for (const m of msgs) if (m.role === 'assistant') for (const s of split(m.text, m.id)) if (s.type === 'art') all.push(s.art);
    if (live) for (const s of split(live.text, 'live')) if (s.type === 'art') all.push(s.art);
    return all;
  }, [msgs, live]);
  const current = arts.find((a) => a.key === open) ?? null;
  const versions = current ? arts.filter((a) => a.kind === current.kind) : [];
  // A new thing being made opens the panel by itself.
  const liveArt = live ? arts.find((a) => a.messageId === 'live') : undefined;
  useEffect(() => { if (liveArt) setOpen(liveArt.key); }, [liveArt?.key]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs, live?.text]);

  const send = useCallback(async (opts: { text?: string; tool?: Kind | null; retry?: boolean; mode?: Mode | null; source?: string } = {}) => {
    const body = (opts.text ?? text).trim();
    const t = opts.tool !== undefined ? opts.tool : tool;
    const md = opts.mode !== undefined ? opts.mode : opts.retry ? null : mode;
    if (!opts.retry && !body && !files.length) return;
    if (live) return;
    let chatId = id;
    if (!chatId) {
      try {
        const r = await post<{ chat: { id: string } }>('/api/chats');
        chatId = r.chat.id; justMade.current = chatId;
        nav(`/c/${chatId}`, { replace: true });
      } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); return; }
    }
    if (import.meta.env.VITE_DEMO === '1') { toast({ kind: 'need', title: 'This is a demo with sample data', body: 'Install Hive to chat for real.' }); return; }
    if (!opts.retry) { setText(''); setTool(null); setFiles([]); setMode(null); }
    stick.current = true;
    setLimit(null);
    setLive({ text: '', notes: [] });
    const ctl = new AbortController(); stop.current = ctl;
    try {
      const res = await fetch(`/api/chats/${chatId}/send`, {
        method: 'POST', credentials: 'same-origin', signal: ctl.signal,
        headers: { 'x-hive': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ text: body, source: opts.source ?? source, web: opts.retry ? undefined : web || undefined, tool: t ?? undefined, files: opts.retry ? undefined : files, retry: opts.retry || undefined, mode: md ?? undefined }),
      });
      if (!res.ok || !res.body) { const j = await res.json().catch(() => ({})); throw new Error(j.message ?? 'Couldn’t send. Try again.'); }
      if (opts.retry) setMsgs((m) => (m.at(-1)?.role === 'assistant' ? m.slice(0, -1) : m));
      const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n'); buf = lines.pop() ?? '';
        for (const l of lines) {
          if (!l.trim()) continue;
          const e = JSON.parse(l) as Ev;
          if (e.t === 'user') setMsgs((m) => [...m, e.message]);
          else if (e.t === 'searching') setLive((x) => (x ? { ...x, searching: true } : x));
          else if (e.t === 'waking') setLive((x) => (x ? { ...x, waking: e.source } : x));
          else if (e.t === 'sources') setLive((x) => (x ? { ...x, searching: false, sources: e.hits, searchNote: e.note } : x));
          else if (e.t === 'source') setLive((x) => ({ ...x, text: '', notes: e.note ? [...(x?.notes ?? []), e.note] : x?.notes ?? [], source: e.source, model: e.model, waking: undefined }));
          else if (e.t === 'delta') setLive((x) => (x ? { ...x, text: x.text + e.d } : x));
          else if (e.t === 'cands') setLive((x) => (x ? { ...x, cands: e.list.map((c) => ({ source: c.source, model: c.model, text: '', ok: false })) } : x));
          else if (e.t === 'cdelta') setLive((x) => (x?.cands ? { ...x, cands: x.cands.map((c, i) => (i === e.i ? { ...c, text: c.text + e.d } : c)) } : x));
          else if (e.t === 'cdone') setLive((x) => (x?.cands ? { ...x, cands: x.cands.map((c, i) => (i === e.i ? { ...c, text: e.ok ? e.text : '', ok: e.ok, done: true, note: e.note } : c)) } : x));
          else if (e.t === 'checking') setLive((x) => (x ? { ...x, checking: e.source } : x));
          else if (e.t === 'check') setLive((x) => (x ? { ...x, check: e.check } : x));
          else if (e.t === 'swarm') setLive((x) => (x ? { ...x, swarm: e.tasks } : x));
          else if (e.t === 'done') {
            setMsgs((m) => [...m, e.message]); setTitle(e.chat.title); chatsChanged();
            const made = split(e.message.text, e.message.id).find((s) => s.type === 'art');
            if (made && made.type === 'art') setOpen(made.art.key);
          } else if (e.t === 'limit') setLimit(e);
          else if (e.t === 'error') setMsgs((m) => [...m, { id: `err-${Date.now()}`, role: 'assistant', text: e.message, meta: { error: true }, at: Date.now() }]);
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast({ kind: 'fail', title: (e as Error).message });
      // Stopped: the server keeps what arrived so far.
      else setTimeout(() => get<{ messages: Msg[] }>(`/api/chats/${chatId}`).then((r) => setMsgs(r.messages), () => undefined), 400);
    } finally {
      setLive(null); stop.current = null; justMade.current = null; chatsChanged(); setAnswered((n) => n + 1);
      setTimeout(() => box.current?.focus(), 0);
    }
  }, [text, tool, files, live, id, nav, source, toast, web, mode]);

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const out: { name: string; text: string }[] = [];
    for (const f of [...list].slice(0, 5)) {
      if (!TEXT_FILE.test(f.name) && !f.type.startsWith('text/')) { toast({ kind: 'need', title: `${f.name} can’t be read yet`, body: 'Text, Markdown, CSV, JSON and code files work today. PDFs and pictures arrive soon.' }); continue; }
      if (f.size > 400_000) { toast({ kind: 'need', title: `${f.name} is too big`, body: 'Up to 400 KB per file for now.' }); continue; }
      out.push({ name: f.name, text: await f.text() });
    }
    setFiles((x) => [...x, ...out].slice(0, 5));
  };

  const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  const rec = useRef<any>(null);
  const mic = () => {
    if (listening) { rec.current?.stop(); return; }
    const r = new SR(); rec.current = r;
    r.lang = navigator.language || 'en-IN'; r.interimResults = true; r.continuous = false;
    const base = text ? `${text} ` : '';
    r.onresult = (e: any) => setText(base + [...e.results].map((x: any) => x[0].transcript).join(''));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true); r.start();
  };

  const [drag, setDrag] = useState(false);
  const [away, setAway] = useState(false);
  const pick = sources.find((s) => s.id === source);
  const empty = !id && !msgs.length && !live;
  const first = me.user.displayName.split(/\s+/)[0];
  const hour = new Date().getHours();

  const composer = (
    <form className={`composer${empty ? ' big' : ''}${files.length ? ' has-files' : ''}`} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {(tool || mode || files.length > 0) && (
        <div className="cp-chips">
          {tool && <span className="cp-chip honey"><Icon name={TOOLS.find((x) => x.id === tool)!.icon} size={14} />{KIND_LABEL[tool]}<button type="button" aria-label={`Remove ${KIND_LABEL[tool]}`} onClick={() => setTool(null)}><Icon name="x" size={12} /></button></span>}
          {mode && <span className="cp-chip honey" title={MODES[mode].hint}><Icon name={MODES[mode].icon} size={14} />{MODES[mode].label}<button type="button" aria-label={`Remove ${MODES[mode].label}`} onClick={() => setMode(null)}><Icon name="x" size={12} /></button></span>}
          {files.map((f, i) => (
            <span key={i} className="cp-file">
              <span className="cp-ext">{(f.name.split('.').pop() ?? 'txt').slice(0, 4)}</span>
              <span className="cp-fmeta"><b title={f.name}>{f.name}</b><small>{fileSize(f.text)} · {f.text.split('\n').length} lines</small></span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><Icon name="x" size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <label className="sr-only" htmlFor="chat-box">Message Scout</label>
      <textarea id="chat-box" ref={box} rows={1} value={text} placeholder={tool ? `${TOOLS.find((x) => x.id === tool)!.ask}…` : empty ? 'Ask anything…' : 'Reply…'}
        onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 260)}px`; }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          // Backspace in an empty box takes back the last thing added.
          else if (e.key === 'Backspace' && !text && !e.currentTarget.selectionStart) { if (files.length) setFiles((x) => x.slice(0, -1)); else if (mode) setMode(null); else if (tool) setTool(null); }
        }}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addFiles(e.clipboardData.files); } }} />
      <div className="cp-row">
        <div className="cp-plus">
          <button type="button" className="btn quiet icon-only" aria-label="Add a file or make something" aria-expanded={plus} onClick={() => setPlus((x) => !x)}><Icon name="plus" size={18} /></button>
          {plus && (
            <>
              <div className="cp-scrim" onClick={() => setPlus(false)} aria-hidden="true" />
              <div className="cp-menu" role="menu">
                <button role="menuitem" type="button" onClick={() => { setPlus(false); fileIn.current?.click(); }}><Icon name="clip" />Add a file<small>Text, CSV, code</small></button>
                <div className="cp-sep" />
                {TOOLS.map((t) => <button key={t.id} role="menuitem" type="button" onClick={() => { setTool(t.id); setPlus(false); box.current?.focus(); }}><Icon name={t.icon} />{t.label}</button>)}
                <div className="cp-sep" />
                {(Object.keys(MODES) as Mode[]).map((k) => <button key={k} role="menuitem" type="button" title={MODES[k].hint} onClick={() => { setMode(k); setPlus(false); box.current?.focus(); }}><Icon name={MODES[k].icon} />{MODES[k].label}</button>)}
              </div>
            </>
          )}
          <input ref={fileIn} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        </div>
        <label className="cp-model">
          <span className="sr-only">Which AI answers</span>
          <select value={sources.some((s) => s.id === source) ? source : 'auto'} onChange={(e) => setSource(e.target.value)}>
            <option value="auto">Auto</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}{s.free ? '' : ' (paid)'}</option>)}
          </select>
          <Icon name="down" size={14} />
        </label>
        <RadarMeter radar={radar} source={source} />
        <button type="button" className={`cp-toggle${web ? ' on' : ''}`} aria-pressed={web} onClick={() => setWeb((x) => !x)} title="Search the web and show sources"><Icon name="globe" size={16} /><span>Search</span></button>
        <span className="grow" />
        {SR && <button type="button" className={`btn quiet icon-only${listening ? ' rec' : ''}`} aria-label={listening ? 'Stop listening' : 'Speak your message'} aria-pressed={listening} onClick={mic}><Icon name="mic" size={18} /></button>}
        {live
          ? <button type="button" className="btn primary icon-only cp-send" aria-label="Stop the answer" onClick={() => stop.current?.abort()}><Icon name="stop" size={16} /></button>
          : <button type="submit" className="btn primary icon-only cp-send" aria-label="Send" disabled={!text.trim() && !files.length}><Icon name="send" size={18} /></button>}
      </div>
    </form>
  );

  return (
    <div className={`chat${current ? ' with-panel' : ''}${full ? ' panel-full' : ''}`}>
      <div className="chat-main" onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragOver={(e) => { if (drag) e.preventDefault(); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); }}>
        {drag && <div className="drop-zone" aria-hidden="true"><span><Icon name="clip" size={22} /><b>Drop to add</b><small>Text, Markdown, CSV, JSON or code · up to 5 files</small></span></div>}
        {empty ? (
          <div className="chat-empty">
            <div className="ce-mark" aria-hidden="true"><Mark size={30} /></div>
            <h1>{hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {first}.</h1>
            {composer}
            {sources.length > 0 && sources.every((s) => s.house) && <p className="ce-note">A free AI answers for now. <Link to="/keyring">Connect your own AIs</Link> for better answers.</p>}
          </div>
        ) : (
          <>
            <div className="chat-scroll" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100; if (away !== !stick.current) setAway(!stick.current); }}>
              <h1 className="sr-only">{title ?? 'Chat'}</h1>
              {id && msgs.length > 0 && (
                <div className="chat-top">
                  <button className="btn ghost sm" onClick={() => setSharing(true)}><Icon name={shared ? 'globe' : 'share'} size={14} />{shared ? 'Shared' : 'Share'}</button>
                </div>
              )}
              <div className="chat-log" aria-live="polite" aria-busy={!!live}>
                {loading && <div className="cl-loading" aria-label="Loading the chat"><i /><i /><i /></div>}
                {msgs.map((m, i) => <Message key={m.id} m={m} last={i === msgs.length - 1 && !live} open={open} onOpen={setOpen} onRetry={(s) => { if (s) setSource(s); void send({ retry: true, source: s || undefined }); }} onFollow={(t, k) => void send({ text: t, tool: k ?? null, mode: null })} sources={sources} onPicked={(nm) => setMsgs((all) => all.map((x) => (x.id === nm.id ? nm : x)))} chatId={id} />)}
                {live && (
                  <div className="msg bot">
                    {live.sources && <Sources list={live.sources} />}
                    {live.searchNote && <p className="msg-note">{live.searchNote}</p>}
                    {live.swarm && <SwarmHive tasks={live.swarm} />}
                    {live.cands && <VoteCards cands={live.cands} live />}
                    {live.text ? <Body text={live.text} id="live" open={open} onOpen={setOpen} streaming sources={live.sources} /> : null}
                    {(live.checking || live.check) && <CheckNote check={live.check} checking={live.checking} />}
                    <div className="working" role="status">
                      <BusyBees size={20} />
                      <span>{live.searching ? 'Searching the web…' : live.waking && !live.text ? 'Waking your cloud box… (up to 2 minutes)' : live.cands ? `Asking ${live.cands.length} AIs at once…` : live.swarm && !live.text ? `A swarm of ${live.swarm.length} bees is on it…` : live.checking && !live.check ? 'Getting a second opinion…' : !live.text ? 'Scout is thinking…' : liveArt && !liveArt.done ? `Making ${KIND_LABEL[liveArt.kind].toLowerCase()}…` : 'Writing…'}</span>
                      {live.source && <span className="faint">· {live.source}</span>}
                    </div>
                    {live.notes.length > 0 && <p className="msg-note">{live.notes.at(-1)}, so trying the next one.</p>}
                  </div>
                )}
                {limit && !live && (
                  <div className="limit-note" role="status">
                    <span className="ln-ico"><Icon name="fuel" size={16} /></span>
                    <div className="ln-body">
                      <b>{limit.source} has used its {limit.label.toLowerCase()}</b>
                      <span>{limit.resetsAt ? `It resets ${resetText(limit.resetsAt)}. ` : ''}Your message is kept. Ask another AI now, or wait.</span>
                      {limit.switchTo.length > 0 && (
                        <div className="ln-acts">
                          {limit.switchTo.map((x, k) => <button key={x.id} type="button" className={`btn sm ${k === 0 ? 'primary' : 'ghost'}`} onClick={() => { setSource(x.id); void send({ retry: true, source: x.id }); }}>Ask {x.name}</button>)}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="chat-foot">{away && <button type="button" className="jump" onClick={() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}><Icon name="down" size={14} />Jump to latest</button>}{composer}<p className="cf-hint">{pick ? `${pick.name} answers.` : 'Auto picks a free AI first.'} Check important facts.</p></div>
          </>
        )}
      </div>
      <Dialog open={sharing} title="Share this chat" onClose={() => setSharing(false)} footer={shared
        ? <><button className="btn ghost" onClick={async () => { await del(`/api/chats/${id}/share`); setShared(null); setSharing(false); toast({ kind: 'done', title: 'Link turned off' }); }}>Stop sharing</button><button className="btn primary" onClick={() => { void navigator.clipboard.writeText(location.origin + shared); toast({ kind: 'done', title: 'Link copied' }); }}><Icon name="copy" />Copy link</button></>
        : <><button className="btn ghost" onClick={() => setSharing(false)}>Cancel</button><button className="btn primary" onClick={async () => { const r = await post<{ chat: { shareUrl: string } }>(`/api/chats/${id}/share`); setShared(r.chat.shareUrl); void navigator.clipboard.writeText(location.origin + r.chat.shareUrl).catch(() => undefined); toast({ kind: 'done', title: 'Link made and copied' }); }}>Make a link</button></>}>
        {shared
          ? <><p>Anyone with this link can read the chat and see what Scout made. Files you added stay private.</p><input className="input" readOnly value={location.origin + shared} onFocus={(e) => e.target.select()} aria-label="Share link" /></>
          : <p>Make a read-only link to this chat. Anyone with it can read the chat and see what Scout made, until you stop sharing. Files you added stay private.</p>}
      </Dialog>
      {current && <Suspense fallback={<aside className="art-panel" aria-busy="true" />}><Panel versions={versions} current={current} onPick={(a) => setOpen(a.key)} onClose={() => { setOpen(null); setFull(false); }} full={full} setFull={setFull}
        onSave={async (a, body) => { try { const r = await patch<{ message: Msg }>(`/api/chats/${id}/messages/${a.messageId}/artifact`, { index: a.index, body }); setMsgs((all) => all.map((x) => (x.id === r.message.id ? r.message : x))); toast({ kind: 'done', title: 'Saved' }); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); throw e; } }} /></Suspense>}
    </div>
  );
}

/** Hides <remember> lines and turns [1] into a link to that source. */
export const tidy = (md: string, sources?: Src[]) => {
  let t = md.replace(/<remember>[\s\S]*?(<\/remember>|$)/gi, '');
  if (sources?.length) t = t.replace(/\[(\d{1,2})\](?!\()/g, (m, n) => { const s = sources[Number(n) - 1]; return s ? `[[${n}]](${s.url})` : m; });
  return t;
};
export function Sources({ list }: { list: Src[] }) {
  return (
    <ol className="cites" aria-label="Sources">
      {list.map((s, i) => { let host = s.url; try { host = new URL(s.url).hostname.replace(/^www\./, ''); } catch { /* keep it */ } return (
        <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}><span className="src-n">{i + 1}</span><span className="src-t">{s.title}</span><span className="src-h">{host}</span></a></li>
      ); })}
    </ol>
  );
}

export function Body({ text, id, open, onOpen, streaming, sources }: { text: string; id: string; open: string | null; onOpen: (k: string) => void; streaming?: boolean; sources?: Src[] }) {
  const segs = useMemo(() => split(tidy(text, sources), id), [text, id, sources]);
  return (
    <>
      {segs.map((s, i) => s.type === 'md'
        ? (s.text.trim() ? <Markdown key={i} text={s.text} /> : null)
        : (
          <button key={i} className={`art-chip${open === s.art.key ? ' on' : ''}`} onClick={() => onOpen(s.art.key)} aria-label={`Open ${KIND_LABEL[s.art.kind]}: ${s.art.title}`}>
            <span className="ac-ico"><Icon name={KIND_ICON[s.art.kind]} size={18} /></span>
            <span className="ac-txt"><b>{s.art.title}</b><small>{KIND_LABEL[s.art.kind]}{!s.art.done && streaming ? ' · being made…' : s.art.kind === 'slides' ? ` · ${s.art.body.split(/^\s*---\s*$/m).filter((x) => x.trim()).length} slides` : ''}</small></span>
            <span className="ac-open">{open === s.art.key ? 'Open' : 'View'}</span>
          </button>
        ))}
    </>
  );
}

function Message({ m, last, open, onOpen, onRetry, onFollow, sources, onPicked, chatId }: { m: Msg; last: boolean; open: string | null; onOpen: (k: string) => void; onRetry: (source?: string) => void; onFollow: (t: string, k?: Kind) => void; sources: Source[]; onPicked: (m: Msg) => void; chatId?: string }) {
  const [copied, setCopied] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [turning, setTurning] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const toast = useToast();
  if (m.role === 'user') {
    const shown = m.text.replace(/\n\n<file name="[^"]*">[\s\S]*?<\/file>/g, '');
    return (
      <div className="msg you">
        {(m.meta?.files?.length ?? 0) > 0 && <div className="msg-files">{m.meta!.files!.map((f) => <span key={f} className="cp-chip"><Icon name="doc" size={14} />{f}</span>)}</div>}
        {m.meta?.tool && <span className="msg-tool"><Icon name={KIND_ICON[m.meta.tool]} size={12} />{KIND_LABEL[m.meta.tool]}</span>}
        <div className="bubble">{shown}</div>
      </div>
    );
  }
  const made = split(m.text, m.id).find((s) => s.type === 'art');
  return (
    <div className={`msg bot${m.meta?.error ? ' err' : ''}`}>
      {m.meta?.note && <p className="msg-note">{m.meta.note}</p>}
      {m.meta?.sources && <Sources list={m.meta.sources} />}
      {m.meta?.searchNote && <p className="msg-note">{m.meta.searchNote}</p>}
      {m.meta?.candidates && m.meta.picked == null ? (
        <>
          <p className="vote-ask">{m.meta.candidates.filter((c) => c.ok).length} AIs answered. Pick the best one; the chat goes on from it.</p>
          <VoteCards cands={m.meta.candidates} onPick={async (i) => { try { const r = await post<{ message: Msg }>(`/api/chats/${chatId}/messages/${m.id}/pick`, { index: i }); onPicked(r.message); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); } }} />
        </>
      ) : <Body text={m.text} id={m.id} open={open} onOpen={onOpen} sources={m.meta?.sources} />}
      {m.meta?.candidates && m.meta.picked != null && (
        <div className="trick-more">
          <button className="btn quiet sm" aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}><Icon name="cards" size={14} />Picked from {m.meta.candidates.length} answers<Icon name="down" size={12} /></button>
          {showAll && <VoteCards cands={m.meta.candidates} picked={m.meta.picked} />}
        </div>
      )}
      {m.meta?.swarm && (
        <div className="trick-more">
          <button className="btn quiet sm" aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}><Icon name="hex" size={14} />Written by a swarm of {m.meta.swarm.length} bees<Icon name="down" size={12} /></button>
          {showAll && <SwarmHive tasks={m.meta.swarm} done />}
        </div>
      )}
      {m.meta?.check && <CheckNote check={m.meta.check} />}
      {m.meta?.memory && <Link className="mem-note" to="/settings/memory"><Icon name="check" size={12} />Memory updated: {m.meta.memory.join('; ')}</Link>}
      {!m.id.startsWith('err-') && (
        <div className="msg-acts">
          <button className="btn quiet sm" onClick={() => { void navigator.clipboard.writeText(m.text); setCopied(true); setTimeout(() => setCopied(false), 1400); }} aria-label="Copy answer"><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : ''}</button>
          {last && <button className="btn quiet sm" onClick={() => onRetry()} aria-label="Try again"><Icon name="refresh" size={14} /></button>}
          {last && sources.length > 1 && (
            <span className="msg-switch">
              <button className="btn quiet sm" aria-expanded={switching} onClick={() => setSwitching((x) => !x)}>Ask another AI<Icon name="down" size={12} /></button>
              {switching && <span className="cp-menu up" role="menu">{sources.map((s) => <button key={s.id} role="menuitem" onClick={() => { setSwitching(false); onRetry(s.id); }}>{s.name}</button>)}</span>}
            </span>
          )}
          {!m.meta?.error && !(m.meta?.candidates && m.meta.picked == null) && (
            <span className="msg-switch">
              <button className="btn quiet sm" aria-expanded={turning} onClick={() => setTurning((x) => !x)}><Icon name="wand" size={14} />Turn into<Icon name="down" size={12} /></button>
              {turning && <span className="cp-menu up end" role="menu">{TURN.filter((k) => k.id !== made?.art.kind || made?.type !== 'art').map((k) => <button key={k.id} role="menuitem" onClick={() => { setTurning(false); onFollow(`Turn ${made?.type === 'art' ? `the ${KIND_LABEL[made.art.kind].toLowerCase()} “${made.art.title}”` : 'your answer above'} into ${k.label.toLowerCase()}.`, k.id); }}>{k.label}</button>)}</span>}
            </span>
          )}
          {m.meta?.source && !(m.meta.candidates && m.meta.picked == null) && <span className="msg-by" title={m.meta.model}>{m.meta.source}</span>}
        </div>
      )}
      {last && made?.type === 'art' && !m.meta?.error && (
        <div className="follow">{FOLLOW[made.art.kind].map((f) => <button key={f} className="ce-start sm" onClick={() => onFollow(f)}>{f}</button>)}</div>
      )}
    </div>
  );
}
