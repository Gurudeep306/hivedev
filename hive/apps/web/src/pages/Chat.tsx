import { createPortal } from 'react-dom';
import { Thinking, type Step } from '../chat/Thinking';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { del, get, patch, post, type Me } from '../api';
import { kb, seedOf, useClock, usePicture } from '../chat/pictures';
import { KIND_ICON, KIND_LABEL, split, TOOL_ICON, TOOL_LABEL, type Artifact, type Kind, type Segment, type Tool } from '../chat/artifacts';
// Reading aids (select words → ask, the chat map) load with the first chat that has messages.
const SelectAsk = lazy(() => import('../chat/Reading').then((m) => ({ default: m.SelectAsk })));
const ChatMap = lazy(() => import('../chat/Reading').then((m) => ({ default: m.ChatMap })));
const Play = lazy(() => import('../chat/Play'));
const isArt = (x: Segment): x is Extract<Segment, { type: 'art' }> => x.type === 'art';
import { chatsChanged } from '../chat/ChatList';
import { Markdown, StreamMarkdown } from '../chat/Markdown';
import { useSmooth } from '../chat/stream';
import { BusyBees } from '../ui/Bees';
import { Icon, Mark } from '../ui/icons';
import { Dialog, useMenu, useToast } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { resetText } from '../ui/limits';
import { Logo } from '../ui/Logo';
import { ACCEPT, readFile, type PicFile, type TextFile } from '../chat/files';
import type { Pic } from '../chat/Viewer';
import { ModelPicker } from '../chat/Models';
import { exportChat, ShareDialog, type ShareState } from '../chat/Share';
import { Starters, type Start } from '../chat/Starters';
import { CheckNote, SwarmHive, VoteCards, type Cand, type Check, type Task } from '../chat/Tricks';
const Panel = lazy(() => import('../chat/Panel').then((m) => ({ default: m.Panel })));
const TeamPanel = lazy(() => import('../chat/TeamPanel'));
const TeamPick = lazy(() => import('../chat/TeamPick'));
const Viewer = lazy(() => import('../chat/Viewer'));
import type { Member } from '../chat/TeamPick';
/** Big, many-part jobs: Team up is offered first (the same test the server uses). */
const isBig = (t: string) => /\b(full|complete|detailed|comprehensive|in-depth|in depth|thorough|entire|whole)\b/i.test(t) && /\b(report|plan|guide|course|curriculum|research|analysis|handbook|itinerary|syllabus|proposal|ebook|book|study plan|business plan)\b/i.test(t);

type Src = { title: string; url: string; quote?: string };
type Link1 = { url: string; ok: boolean; kind: 'page' | 'video'; title?: string; note?: string };
type Progress = { topic: string; step: number; of: number };
type Meta = { research?: Depth; thinking?: { text: string; ms: number }; steps?: Step[]; source?: string; model?: string; note?: string; error?: boolean; tool?: Tool; files?: string[]; images?: { id: string; name: string }[]; blind?: boolean; links?: Link1[]; study?: boolean; progress?: Progress; web?: boolean; sources?: Src[]; searchNote?: string; memory?: string[]; mode?: 'all' | 'swarm' | 'teamup'; teamup?: string; candidates?: Cand[]; picked?: number; check?: Check; swarm?: Task[] } | null;
type Msg = { id: string; role: 'user' | 'assistant'; text: string; meta: Meta; at: number };
type Source = { id: string; name: string; model: string; free: boolean; house: boolean };
type Ev = { t: 'user'; message: Msg } | { t: 'source'; source: string; model: string; note?: string } | { t: 'delta'; d: string } | { t: 'searching' } | { t: 'waking'; source: string } | { t: 'sources'; hits: Src[]; via: string; note?: string } | { t: 'done'; message: Msg; chat: { id: string; title: string } } | { t: 'error'; message: string }
  | { t: 'cands'; list: { i: number; source: string; model: string }[] } | { t: 'cdelta'; i: number; d: string } | { t: 'cdone'; i: number; ok: boolean; text: string; note?: string }
  | { t: 'checking'; source: string } | { t: 'check'; check: Check | null } | { t: 'swarm'; tasks: Task[] }
  | { t: 'limit'; source: string; label: string; resetsAt: number | null; switchTo: { id: string; name: string }[] }
  | { t: 'reading'; urls: string[] } | { t: 'read'; items: Link1[] }
  | { t: 'think'; d: string } | { t: 'step'; step: Step };
type Depth = 'quick' | 'standard' | 'deep';
/** How deep the web search goes. The numbers are what the server really does (research.ts). */
export const DEPTH: Record<Depth, { label: string; hint: string; chip: string }> = {
  quick: { label: 'Quick', hint: '1 search, reads up to 2 pages', chip: 'Web search' },
  standard: { label: 'Standard', hint: '3 planned searches, reads up to 4 pages', chip: 'Research' },
  deep: { label: 'Deep', hint: '5 searches, reads up to 10 pages, writes a report', chip: 'Deep research' },
};
type Mode = 'all';
const MODES: Record<Mode, { icon: string; label: string; hint: string }> = {
  all: { icon: 'cards', label: 'Ask every AI', hint: 'Each AI answers; you pick the best' },
};
const TURN: { id: Tool; label: string }[] = [{ id: 'quiz', label: 'A quiz' }, { id: 'cards', label: 'Flashcards' }, { id: 'slides', label: 'Slides' }, { id: 'doc', label: 'A document' }, { id: 'chart', label: 'A chart' }, { id: 'html', label: 'A web page' }, { id: 'image', label: 'A picture' }, { id: 'canvas', label: 'A mind map' }];

const TOOLS: { id: Tool; icon: string; label: string; ask: string }[] = [
  { id: 'slides', icon: 'slides', label: 'Slides', ask: 'Make slides about ' },
  { id: 'doc', icon: 'doc', label: 'Document', ask: 'Write a document: ' },
  { id: 'chart', icon: 'chart', label: 'Chart', ask: 'Make a chart of ' },
  { id: 'image', icon: 'image', label: 'Picture', ask: 'Make a picture of ' },
  { id: 'html', icon: 'globe', label: 'Web page', ask: 'Build a web page for ' },
  { id: 'canvas', icon: 'canvas', label: 'Mind map or plan', ask: 'Map out ' },
  { id: 'quiz', icon: 'check', label: 'Quiz me', ask: 'Quiz me on ' },
  { id: 'cards', icon: 'cards', label: 'Flashcards', ask: 'Make flashcards on ' },
];
const FOLLOW: Record<Kind, string[]> = {
  slides: ['Make it shorter', 'Add a slide with a summary table', 'Make the tone more formal'],
  doc: ['Make it more concise', 'Add a short summary at the top', 'Turn this into slides'],
  chart: ['Show it as a line chart', 'Add another series to compare', 'Explain what the chart shows'],
  image: ['Make it more realistic', 'Try a watercolour style', 'Make it a wide banner'],
  html: ['Add a dark mode', 'Make it work better on phones', 'Add a little animation'],
  canvas: ['Go one level deeper', 'Turn this into a plan with steps', 'Turn this into slides'],
};
// Study mode: quick replies under the tutor's last answer.
const STUDY_REPLIES = ['Give me a hint', 'Explain it another way', 'I get it, next step', 'Quiz me on this', 'Summarise what I’ve learnt so far'];

export function Chat() {
  const me = useOutletContext<Me>();
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [live, setLive] = useState<{ think?: string; thinkAt?: number; steps?: Step[]; text: string; source?: string; model?: string; notes: string[]; searching?: boolean; reading?: number; links?: Link1[]; waking?: string; sources?: Src[]; searchNote?: string; cands?: Cand[]; checking?: string; check?: Check | null; swarm?: Task[] } | null>(null);
  const [limit, setLimit] = useState<Extract<Ev, { t: 'limit' }> | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [answered, setAnswered] = useState(0);
  const [web, setWeb] = useState(() => localStorage.getItem('hive.chat.web') === '1');
  const [depth, setDepth] = useState<Depth>(() => (['quick', 'standard', 'deep'].includes(localStorage.getItem('hive.chat.depth') ?? '') ? localStorage.getItem('hive.chat.depth') as Depth : 'standard'));
  const tm = useMenu<HTMLSpanElement>();
  const [crew, setCrew] = useState<Member[]>(() => { try { const x = JSON.parse(localStorage.getItem('hive.team.members') ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; } });
  const dm = useMenu<HTMLSpanElement>(); const [depthOpen, setDepthOpen] = [dm.open, dm.setOpen];
  const [share, setShare] = useState<ShareState>({ url: null, expiresAt: null, locked: false }); const shared = share.url;
  const [sharing, setSharing] = useState(false);
  const ex = useMenu<HTMLSpanElement>();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  // Words picked from an answer (Ask about this): shown above the box and sent as a quote before your message.
  const [quote, setQuote] = useState<string | null>(null);
  // "/" at the start of the box lists the skills you installed (skills and plugins); picking one types its name.
  const [skills, setSkills] = useState<{ name: string; description: string; from: string }[] | null>(null);
  const [slashAt, setSlashAt] = useState(0);
  const slashQ = /^\/([a-z0-9-]*)$/i.exec(text)?.[1]?.toLowerCase();
  const slash = slashQ === undefined || !skills ? [] : skills.filter((k) => k.name.includes(slashQ)).slice(0, 8);
  useEffect(() => { if (slashQ !== undefined && !skills) get<{ skills: NonNullable<typeof skills> }>('/api/chat/skills').then((r) => setSkills(r.skills), () => setSkills([])); }, [slashQ, skills]);
  useEffect(() => setSlashAt(0), [slashQ]);
  const pickSkill = (name: string) => { setText(`/${name} `); box.current?.focus(); };
  const [tool, setTool] = useState<Tool | null>(null);
  const [files, setFiles] = useState<TextFile[]>([]);
  const [pics, setPics] = useState<PicFile[]>([]);
  const [reading, setReading] = useState(0);
  const [page, setPage] = useState<[number, number] | null>(null);
  const [study, setStudy] = useState(() => new URLSearchParams(location.search).get('study') === '1');
  const [viewing, setViewing] = useState<{ list: Pic[]; at: number; ask?: boolean } | null>(null);
  const [team, setTeam] = useState(false);
  const [teamId, setTeamId] = useState<string | null>(() => new URLSearchParams(location.search).get('team'));
  const [suggest, setSuggest] = useState<string | null>(null);
  useEffect(() => { setTeamId(new URLSearchParams(location.search).get('team')); setSuggest(null); }, [id]);
  const [sources, setSources] = useState<Source[]>([]);
  const [source, setSource] = useState(() => localStorage.getItem('hive.chat.source') ?? 'auto');
  const pm = useMenu<HTMLDivElement>(); const [plus, setPlus] = [pm.open, pm.setOpen];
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
  // Settings → Chat & AI: a new chat starts with your default AI and web search choice; the send key applies everywhere.
  const [sendKey, setSendKey] = useState<'enter' | 'ctrl'>('enter');
  useEffect(() => {
    get<{ source: string; web: boolean; send: 'enter' | 'ctrl' }>('/api/chat/prefs').then((p) => { setSendKey(p.send); if (!id) { if (!picked.current) setSource(p.source); setWeb(p.web); } }, () => undefined);
  }, [id]);
  // A model clicked in the side bar (/?ai=…) starts the new chat with it.
  const picked = useRef(false);
  const autoSend = useRef<string | null>(null);
  useEffect(() => {
    // “Try it” on the Models page also brings the question (?q=…), ready to send.
    const ai = params.get('ai'), q = params.get('q');
    if (!ai && !q) return;
    if (ai) { picked.current = true; setSource(ai); }
    if (q) setText(q.slice(0, 4000));
    // Scout made this chat after your OK (?send=1): it asks for you.
    if (q && params.get('send') === '1') autoSend.current = q.slice(0, 4000);
    const p = new URLSearchParams(params); p.delete('ai'); p.delete('q'); p.delete('send'); setParams(p, { replace: true });
  }, [params, setParams]);
  useEffect(() => { localStorage.setItem('hive.chat.source', source); }, [source]);
  useEffect(() => { localStorage.setItem('hive.chat.web', web ? '1' : '0'); }, [web]);
  useEffect(() => { localStorage.setItem('hive.chat.depth', depth); }, [depth]);
  useEffect(() => { localStorage.setItem('hive.team.members', JSON.stringify(crew)); }, [crew]);
  useEffect(() => {
    setOpen(null); setFull(false);
    if (!id) { setMsgs([]); setTitle(null); setShare({ url: null, expiresAt: null, locked: false }); setLoading(false); setStudy(params.get('study') === '1'); setTimeout(() => box.current?.focus(), 0); return; }
    if (justMade.current === id) return; // we just made it and are already streaming into it
    setLoading(true);
    get<{ chat: { title: string; shareUrl: string | null; shareExpiresAt: number | null; shareLocked: boolean }; messages: Msg[] }>(`/api/chats/${id}`).then((r) => {
      setMsgs(r.messages); setTitle(r.chat.title); setShare({ url: r.chat.shareUrl, expiresAt: r.chat.shareExpiresAt, locked: r.chat.shareLocked });
      setStudy(!!r.messages.filter((m) => m.role === 'user').at(-1)?.meta?.study);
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
  useEffect(() => {
    if (!autoSend.current || loading || !id || msgs.length) return;
    const t = autoSend.current; autoSend.current = null;
    void send({ text: t });
  }, [loading, id, msgs.length]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Branches: other versions of the chat from some point on (edits, answers asked for again).
  type Branch = { id: string; anchor: string; first: { role: 'user' | 'assistant'; at: number; text: string } | null; count: number; at: number };
  const [branches, setBranches] = useState<Branch[]>([]);
  const [tree, setTree] = useState(false);
  useEffect(() => {
    if (!id || live) { if (!id) setBranches([]); return; }
    get<{ branches: Branch[] }>(`/api/chats/${id}/branches`).then((r) => setBranches(r.branches), () => setBranches([]));
  }, [id, live, msgs.length]);
  const verOf = (i: number): { i: number; n: number; prev?: string; next?: string } | undefined => {
    const m = msgs[i]!, anchor = msgs[i - 1]?.id ?? '';
    const alts = branches.filter((b) => b.anchor === anchor && b.first?.role === m.role);
    if (!alts.length) return undefined;
    const all = [...alts.map((b) => ({ at: b.first!.at, bid: b.id as string | undefined })), { at: m.at, bid: undefined }].sort((a, b) => a.at - b.at);
    const k = all.findIndex((x) => !x.bid);
    return { i: k + 1, n: all.length, prev: all[k - 1]?.bid, next: all[k + 1]?.bid };
  };
  const switchTo = async (bid: string) => {
    if (!id) return;
    try { const r = await post<{ messages: Msg[]; branches: Branch[] }>(`/api/chats/${id}/branches/${bid}/switch`); setMsgs(r.messages); setBranches(r.branches); setOpen(null); }
    catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  };
  const editAt = async (mid: string, t: string) => {
    if (!id || live) return;
    try { const r = await post<{ messages: Msg[]; branches: Branch[] }>(`/api/chats/${id}/messages/${mid}/fork`); setMsgs(r.messages); setBranches(r.branches); void send({ text: t, tool: null, mode: null }); }
    catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  };
  const reloadChat = useCallback(() => { if (id) void get<{ messages: Msg[] }>(`/api/chats/${id}`).then((r) => { setMsgs(r.messages); chatsChanged(); }, () => undefined); }, [id]);
  const startTeam = useCallback(async (body: string, how: 'all' | 'step') => {
    setSuggest(null);
    let chatId = id;
    try {
      const fresh = !chatId;
      if (!chatId) { const r = await post<{ chat: { id: string } }>('/api/chats'); chatId = r.chat.id; justMade.current = chatId; }
      const r = await post<{ teamup: { id: string } }>('/api/teamups', { chatId, text: body, how, team: crew.length ? crew.map(({ id, role, focus }) => ({ id, role, focus: focus?.trim() || undefined })) : undefined });
      if (fresh) nav(`/c/${chatId}?team=${r.teamup.id}`, { replace: true });
      setText(''); setTeam(false); setTeamId(r.teamup.id); setOpen(null);
      const c = await get<{ messages: Msg[]; chat: { title: string } }>(`/api/chats/${chatId}`);
      setMsgs(c.messages); setTitle(c.chat.title); chatsChanged();
    } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  }, [id, nav, toast, crew]);

  const send = useCallback(async (opts: { text?: string; tool?: Tool | null; retry?: boolean; mode?: Mode | null; source?: string; plain?: boolean } = {}) => {
    if (reading) { toast({ kind: 'need', title: 'Still reading your files', body: 'Send again in a moment.' }); return; }
    const typed = (opts.text ?? text).trim();
    const q = !opts.retry && opts.text === undefined && typed ? quote : null;
    const body = q ? `> ${q.replace(/\n/g, '\n> ')}\n\n${typed}` : typed;
    const t = opts.tool !== undefined ? opts.tool : tool;
    const md = opts.mode !== undefined ? opts.mode : opts.retry ? null : mode;
    if (!opts.retry && !body && !files.length && !pics.length) return;
    if (live) return;
    if (import.meta.env.VITE_DEMO !== '1' && !opts.retry && body && !files.length && !pics.length && !t && !md && !study) {
      if (team) { void startTeam(body, 'all'); return; }
      if (!opts.plain && opts.text === undefined && isBig(body)) { setSuggest(body); return; }
    }
    setSuggest(null);
    let chatId = id;
    if (!chatId) {
      try {
        const r = await post<{ chat: { id: string } }>('/api/chats');
        chatId = r.chat.id; justMade.current = chatId;
        nav(`/c/${chatId}`, { replace: true });
      } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); return; }
    }
    if (import.meta.env.VITE_DEMO === '1') { toast({ kind: 'need', title: 'This is a demo with sample data', body: 'Install Hive to chat for real.' }); return; }
    if (!opts.retry) { setText(''); setQuote(null); setTool(null); setFiles([]); setPics((x) => { x.forEach((p) => URL.revokeObjectURL(p.url)); return []; }); setMode(null); }
    stick.current = true;
    setLimit(null);
    setLive({ text: '', notes: [] });
    const ctl = new AbortController(); stop.current = ctl;
    try {
      const res = await fetch(`/api/chats/${chatId}/send`, {
        method: 'POST', credentials: 'same-origin', signal: ctl.signal,
        headers: { 'x-hive': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ text: body, source: opts.source ?? source, web: opts.retry ? undefined : web || undefined, research: opts.retry || !web ? undefined : depth, tool: t ?? undefined, files: opts.retry || !files.some((f) => !f.big) ? undefined : files.filter((f) => !f.big).map(({ name, text: tx }) => ({ name, text: tx })), docs: opts.retry || !files.some((f) => f.big) ? undefined : files.filter((f) => f.big).map(({ name, text: tx, pages }) => ({ name, text: tx, pages })), images: opts.retry || !pics.length ? undefined : pics.map(({ name, mime, data }) => ({ name, mime, data })), retry: opts.retry || undefined, mode: md ?? 'single', study: study || undefined }),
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
          else if (e.t === 'reading') setLive((x) => (x ? { ...x, reading: e.urls.length } : x));
          else if (e.t === 'read') setLive((x) => (x ? { ...x, reading: undefined, links: e.items } : x));
          else if (e.t === 'waking') setLive((x) => (x ? { ...x, waking: e.source } : x));
          else if (e.t === 'sources') setLive((x) => (x ? { ...x, searching: false, sources: e.hits, searchNote: e.note } : x));
          else if (e.t === 'source') setLive((x) => ({ ...x, text: '', notes: e.note ? [...(x?.notes ?? []), e.note] : x?.notes ?? [], source: e.source, model: e.model, waking: undefined, think: undefined, thinkAt: undefined }));
          else if (e.t === 'delta') setLive((x) => (x ? { ...x, text: x.text + e.d } : x));
          else if (e.t === 'think') setLive((x) => (x ? { ...x, think: (x.think ?? '') + e.d, thinkAt: x.thinkAt ?? Date.now() } : x));
          else if (e.t === 'step') setLive((x) => (x ? { ...x, steps: [...(x.steps ?? []), e.step] } : x));
          else if (e.t === 'cands') setLive((x) => (x ? { ...x, cands: e.list.map((c) => ({ source: c.source, model: c.model, text: '', ok: false })) } : x));
          else if (e.t === 'cdelta') setLive((x) => (x?.cands ? { ...x, cands: x.cands.map((c, i) => (i === e.i ? { ...c, text: c.text + e.d } : c)) } : x));
          else if (e.t === 'cdone') setLive((x) => (x?.cands ? { ...x, cands: x.cands.map((c, i) => (i === e.i ? { ...c, text: e.ok ? e.text : '', ok: e.ok, done: true, note: e.note } : c)) } : x));
          else if (e.t === 'checking') setLive((x) => (x ? { ...x, checking: e.source } : x));
          else if (e.t === 'check') setLive((x) => (x ? { ...x, check: e.check } : x));
          else if (e.t === 'swarm') setLive((x) => (x ? { ...x, swarm: e.tasks } : x));
          else if (e.t === 'done') {
            setMsgs((m) => [...m, e.message]); setTitle(e.chat.title); chatsChanged();
            const made = split(e.message.text, e.message.id).find(isArt);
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
  }, [text, quote, tool, files, pics, reading, study, live, id, nav, source, toast, web, depth, mode, team, startTeam]);

  // Started from the Study page (or a link): ask straight away.
  const asked = useRef(false);
  useEffect(() => {
    const a = params.get('ask');
    if (id || asked.current || !a) return;
    asked.current = true;
    setParams({}, { replace: true });
    void send({ text: a.slice(0, 2000), tool: null, mode: null });
  }, [id, params, send, setParams]);

  const addFiles = async (list: FileList | File[] | null) => {
    if (!list) return;
    const all = [...list].slice(0, 9);
    setReading((n) => n + all.length);
    await Promise.all(all.map(async (f) => {
      try {
        const got = await readFile(f, (n, of) => { if (of > 40 && (n % 10 === 0 || n === of)) setPage(n === of ? null : [n, of]); });
        if (got.kind === 'image') setPics((x) => (x.length >= 4 ? (toast({ kind: 'need', title: 'Up to 4 pictures per message' }), URL.revokeObjectURL(got.url), x) : [...x, got]));
        else setFiles((x) => (x.length >= 5 ? (toast({ kind: 'need', title: 'Up to 5 files per message' }), x) : [...x, got]));
      } catch (e) { toast({ kind: 'need', title: `${f.name || 'That file'} wasn’t added`, body: (e as Error).message }); }
      finally { setReading((n) => n - 1); setPage(null); }
    }));
    box.current?.focus();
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

  const [drag, setDrag] = useState(0);
  const [away, setAway] = useState(false);
  const pick = sources.find((s) => s.id === source);
  const shown = useSmooth(live?.text ?? '', !!live?.text);
  const empty = !id && !msgs.length && !live;
  const first = me.user.displayName.split(/\s+/)[0];
  const hour = new Date().getHours();
  // A starter idea fills the box (and picks the tool or web search it needs); you finish it and send.
  const startWith = (s: Start) => {
    setTool(s.tool ?? null); setText(s.text); if (s.web) setWeb(true);
    setTimeout(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0);
  };

  const composer = (
    <>
    {suggest && (
      <div className="tu-suggest" role="region" aria-label="Team up suggestion">
        <span className="tu-sg-ico" aria-hidden="true"><Icon name="hex" size={16} /></span>
        <div className="tu-sg-txt"><b>This is a big job. Team up on it?</b><small>Several AIs write each part, a judge picks the best, and you get one answer. It keeps going if you leave.</small></div>
        <div className="tu-sg-acts">
          <button type="button" className="btn primary sm" onClick={() => void startTeam(suggest, 'all')}>Run it all</button>
          <button type="button" className="btn ghost sm" onClick={() => void startTeam(suggest, 'step')}>Step by step</button>
          <button type="button" className="btn quiet sm" onClick={() => void send({ plain: true })}>Just answer</button>
        </div>
      </div>
    )}
    <form className={`composer${empty ? ' big' : ''}${files.length || pics.length ? ' has-files' : ''}${study ? ' studying' : ''}`} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {quote && (
        <div className="cp-quote">
          <span className="cq-t"><small>Asking about</small>{quote}</span>
          <button type="button" aria-label="Remove the quoted words" onClick={() => setQuote(null)}><Icon name="x" size={12} /></button>
        </div>
      )}
      {(tool || mode || files.length > 0 || pics.length > 0 || reading > 0) && (
        <div className="cp-chips">
          {tool && <span className="cp-chip honey"><Icon name={TOOLS.find((x) => x.id === tool)!.icon} size={14} />{TOOL_LABEL[tool]}<button type="button" aria-label={`Remove ${TOOL_LABEL[tool]}`} onClick={() => setTool(null)}><Icon name="x" size={12} /></button></span>}
          {mode && <span className="cp-chip honey" title={MODES[mode].hint}><Icon name={MODES[mode].icon} size={14} />{MODES[mode].label}<button type="button" aria-label={`Remove ${MODES[mode].label}`} onClick={() => setMode(null)}><Icon name="x" size={12} /></button></span>}
          {files.map((f, i) => (
            <span key={i} className="cp-file">
              <span className="cp-ext">{(f.name.split('.').pop() ?? 'txt').slice(0, 4)}</span>
              <span className="cp-fmeta"><b title={f.name}>{f.name}</b><small>{f.info}</small></span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><Icon name="x" size={12} /></button>
            </span>
          ))}
          {pics.map((p, i) => (
            <span key={p.url} className="cp-pic" title={`${p.name} · ${p.info}`}>
              <button type="button" className="cp-pic-open" aria-label={`View ${p.name}`} onClick={() => setViewing({ list: pics.map((q) => ({ src: q.url, name: q.name })), at: i })}><img src={p.url} alt="" /><small className="mono">{p.info.split(' · ')[0]}</small></button>
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPics((x) => { URL.revokeObjectURL(p.url); return x.filter((_, j) => j !== i); })}><Icon name="x" size={12} /></button>
            </span>
          ))}
          {reading > 0 && <span className="cp-file reading" role="status"><span className="cp-ext"><span className="spin-dot" /></span><span className="cp-fmeta"><b>Reading {reading === 1 ? 'a file' : `${reading} files`}…</b><small>{page ? `Page ${page[0]} of ${page[1]}` : 'It stays on your device until you send'}</small></span></span>}
        </div>
      )}
      {slashQ !== undefined && skills && (
        <div className="cp-slash" role="listbox" id="cp-slash" aria-label="Your skills">
          {slash.map((k, i) => (
            <button key={k.name} type="button" role="option" id={`cp-sk-${i}`} aria-selected={i === slashAt} className={i === slashAt ? 'on' : undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pickSkill(k.name)}>
              <b>/{k.name}</b><small>{k.description || k.from}</small>
            </button>
          ))}
          {!slash.length && <p className="faint">{skills.length ? `No skill called “/${slashQ}”.` : 'No skills yet.'} <Link to="/extensions">Find skills</Link></p>}
        </div>
      )}
      <label className="sr-only" htmlFor="chat-box">Message Scout</label>
      <textarea id="chat-box" ref={box} rows={1} value={text} placeholder={tool ? `${TOOLS.find((x) => x.id === tool)!.ask}…` : empty ? 'Ask anything…' : 'Reply…'}
        onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 260)}px`; }}
        aria-controls={slash.length ? 'cp-slash' : undefined} aria-activedescendant={slash.length ? `cp-sk-${slashAt}` : undefined}
        onKeyDown={(e) => {
          if (slash.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setSlashAt((i) => (i + (e.key === 'ArrowDown' ? 1 : slash.length - 1)) % slash.length); }
          else if (slash.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) { e.preventDefault(); pickSkill(slash[slashAt]!.name); }
          else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (sendKey === 'enter' || e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); }
          // Backspace in an empty box takes back the last thing added.
          else if (e.key === 'Backspace' && !text && !e.currentTarget.selectionStart) { if (pics.length) setPics((x) => { URL.revokeObjectURL(x.at(-1)!.url); return x.slice(0, -1); }); else if (files.length) setFiles((x) => x.slice(0, -1)); else if (mode) setMode(null); else if (tool) setTool(null); }
        }}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addFiles(e.clipboardData.files); } }} />
      <div className="cp-row">
        <div className="cp-plus" ref={pm.ref}>
          <button type="button" className="btn quiet icon-only" aria-label="Add a file or make something" aria-haspopup="menu" aria-expanded={plus} onClick={() => setPlus((x) => !x)}><Icon name="plus" size={18} /></button>
          {plus && (
            <>
              <div className="cp-scrim" onClick={() => setPlus(false)} aria-hidden="true" />
              <div className="cp-menu" role="menu">
                <button role="menuitem" type="button" onClick={() => { setPlus(false); fileIn.current?.click(); }}><Icon name="clip" />Add files or pictures<small>PDF, Word, Excel, code…</small></button>
                <div className="cp-sep" />
                {TOOLS.map((t) => <button key={t.id} role="menuitem" type="button" onClick={() => { setTool(t.id); setPlus(false); box.current?.focus(); }}><Icon name={t.icon} />{t.label}</button>)}
                <div className="cp-sep" />
                {(Object.keys(MODES) as Mode[]).map((k) => <button key={k} role="menuitem" type="button" title={MODES[k].hint} onClick={() => { setMode(k); setPlus(false); box.current?.focus(); }}><Icon name={MODES[k].icon} />{MODES[k].label}</button>)}
              </div>
            </>
          )}
          <input ref={fileIn} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        </div>
        <ModelPicker value={source} onChange={setSource} tick={answered} />
        <span className={`cp-search${web ? ' on' : ''}`} ref={dm.ref}>
          <button type="button" className={`cp-toggle${web ? ' on' : ''}`} aria-pressed={web} onClick={() => setWeb((x) => !x)} title={`Search the web and show sources · ${DEPTH[depth].label}: ${DEPTH[depth].hint}`}><Icon name="globe" size={16} /><span>{web && depth !== 'quick' ? DEPTH[depth].chip : 'Search'}</span></button>
          <button type="button" className="cp-toggle cp-depth" aria-label={`How deep to search: ${DEPTH[depth].label}`} aria-haspopup="menu" aria-expanded={depthOpen} onClick={() => setDepthOpen((x) => !x)}><Icon name="down" size={12} /></button>
          {depthOpen && (
            <span className="cp-menu" role="menu" aria-label="How deep to search">
              {(Object.keys(DEPTH) as Depth[]).map((k) => (
                <button key={k} type="button" role="menuitemradio" aria-checked={depth === k} className="dp-item" onClick={() => { setDepth(k); setWeb(true); setDepthOpen(false); box.current?.focus(); }}>
                  <span className={`dp-bars d-${k}`} aria-hidden="true"><i /><i /><i /></span>
                  <span className="dp-txt"><b>{DEPTH[k].label}</b><small>{DEPTH[k].hint}</small></span>
                  {depth === k && <Icon name="check" size={14} />}
                </button>
              ))}
            </span>
          )}
        </span>
        <button type="button" className={`cp-toggle${study ? ' on' : ''}`} aria-pressed={study} onClick={() => setStudy((x) => !x)} title="Study mode: Scout teaches step by step and asks you questions"><Icon name="study" size={16} /><span>Study</span></button>
        <span className={`cp-search cp-team${team ? ' on' : ''}`} ref={tm.ref}>
          <button type="button" className={`cp-toggle${team ? ' on' : ''}`} aria-pressed={team} onClick={() => setTeam((x) => !x)} title={`Team up: several AIs write each part, a judge picks the best, one answer comes back · ${crew.length ? 'your team' : 'Hive picks the team'}`}><Icon name="hex" size={16} /><span>{team && crew.length ? `Team · ${crew.length}` : 'Team up'}</span></button>
          <button type="button" className="cp-toggle cp-depth" aria-label="Pick the team" aria-haspopup="dialog" aria-expanded={tm.open} onClick={() => tm.setOpen((x) => !x)}><Icon name="down" size={12} /></button>
          {tm.open && <span className="cp-menu tp-menu"><Suspense fallback={<span className="tp-empty faint">Loading…</span>}><TeamPick value={crew} onChange={(m) => { setCrew(m); setTeam(true); }} onDone={() => { tm.setOpen(false); box.current?.focus(); }} /></Suspense></span>}
        </span>
        <span className="grow" />
        <span className="cp-end">
        {SR && <button type="button" className={`btn quiet icon-only${listening ? ' rec' : ''}`} aria-label={listening ? 'Stop listening' : 'Speak your message'} aria-pressed={listening} onClick={mic}><Icon name="mic" size={18} /></button>}
        {live
          ? <button type="button" className="btn primary icon-only cp-send" aria-label="Stop the answer" onClick={() => stop.current?.abort()}><Icon name="stop" size={16} /></button>
          : <button type="submit" className="btn primary icon-only cp-send" aria-label="Send" disabled={(!text.trim() && !files.length && !pics.length) || reading > 0}><Icon name="send" size={18} /></button>}
        </span>
      </div>
    </form>
    </>
  );

  return (
    <div className={`chat${current || teamId ? ' with-panel' : ''}${full && current ? ' panel-full' : ''}`}>
      <div className="chat-main" onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(Math.max(1, e.dataTransfer.items.length)); } }}
        onDragOver={(e) => { if (drag) e.preventDefault(); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(0); }}
        onDrop={(e) => { e.preventDefault(); setDrag(0); void addFiles(e.dataTransfer.files); }}>
        {drag > 0 && <div className="drop-zone" aria-hidden="true"><span><span className="dz-hex"><Icon name="clip" size={22} /></span><b>{drag > 1 ? `Drop ${drag} files to add` : 'Drop to add'}</b><small>PDF, Word, PowerPoint, Excel, text, code or pictures · up to 5 files and 4 pictures · read on your device first</small></span></div>}
        {empty ? (
          <div className="chat-empty">
            <div className="ce-mark" aria-hidden="true"><Mark size={30} /></div>
            <h1>{hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {first}.</h1>
            {composer}
            <Starters hidden={!!text.trim() || !!tool} onPick={startWith} />
            {sources.length > 0 && sources.every((s) => s.house) && <p className="ce-note">A free AI answers for now. <Link to="/keyring">Connect your own AIs</Link> for better answers.</p>}
          </div>
        ) : (
          <>
            <div className="chat-scroll" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100; if (away !== !stick.current) setAway(!stick.current); }}>
              <h1 className="sr-only">{title ?? 'Chat'}</h1>
              {id && msgs.length > 0 && (
                <div className="chat-top">
                  {branches.length > 0 && <button className="btn ghost sm" onClick={() => setTree(true)}><Icon name="branch" size={14} />Branches · {branches.length}</button>}
                  <span className="msg-switch" ref={ex.ref}>
                    <button className="btn ghost sm" aria-haspopup="menu" aria-expanded={ex.open} onClick={ex.toggle}><Icon name="download" size={14} />Export</button>
                    {ex.open && (
                      <span className="cp-menu end" role="menu" aria-label="Export this chat">
                        {([['md', 'Markdown', 'doc', '.md · keeps what Scout made'], ['pdf', 'PDF', 'doc', 'Print or save as PDF'], ['docx', 'Word', 'doc', '.docx']] as const).map(([k, label, icon, hint]) => (
                          <button key={k} role="menuitem" type="button" onClick={() => { ex.setOpen(false); void exportChat(k, title ?? 'Chat', msgs).catch(() => toast({ kind: 'fail', title: 'Couldn’t export this chat' })); }}><Icon name={icon} />{label}<small>{hint}</small></button>
                        ))}
                      </span>
                    )}
                  </span>
                  <button className="btn ghost sm" onClick={() => setSharing(true)}><Icon name={shared ? 'globe' : share.locked ? 'lock' : 'share'} size={14} />{shared ? 'Shared' : 'Share'}</button>
                </div>
              )}
              <div className="chat-log" aria-live="polite" aria-busy={!!live}>
                {loading && <div className="cl-loading" aria-label="Loading the chat"><i /><i /><i /></div>}
                {msgs.map((m, i) => <Message key={m.id} m={m} last={i === msgs.length - 1 && !live} open={open} onOpen={setOpen} onRetry={(s) => { if (s) setSource(s); void send({ retry: true, source: s || undefined }); }} onFollow={(t, k) => void send({ text: t, tool: k ?? null, mode: null })} sources={sources} onPicked={(nm) => setMsgs((all) => all.map((x) => (x.id === nm.id ? nm : x)))} chatId={id} onView={(list, at) => setViewing({ list, at, ask: true })} onTeam={(tid) => { setOpen(null); setTeamId(tid); }} ver={live ? undefined : verOf(i)} onSwitch={(b) => void switchTo(b)} onEdit={live ? undefined : (t) => void editAt(m.id, t)} />)}
                {live && (
                  <div className="msg bot">
                    {live.links && <LinkCards list={live.links} />}
                    {live.sources && <Sources list={live.sources} />}
                    {live.searchNote && <p className="msg-note">{live.searchNote}</p>}
                    {live.swarm && <SwarmHive tasks={live.swarm} />}
                    {live.cands && <VoteCards cands={live.cands} live />}
                    <Thinking live text={live.think} since={live.thinkAt} steps={live.steps} writing={!!live.text} />
                    {shown ? <Body text={shown} id="live" open={open} onOpen={setOpen} streaming sources={live.sources} /> : null}
                    {(live.checking || live.check) && <CheckNote check={live.check} checking={live.checking} />}
                    <div className="working" role="status">
                      {live.source ? <Logo of={live.source === 'Hive free' ? 'house' : [live.model, live.source]} size={24} working /> : <BusyBees size={20} />}
                      <span>{live.reading ? `Reading ${live.reading === 1 ? 'the link' : `${live.reading} links`}…` : live.searching ? 'Searching the web…' : live.waking && !live.text ? 'Waking your cloud box… (up to 2 minutes)' : live.cands ? `Asking ${live.cands.length} AIs at once…` : live.swarm && !live.text ? `A swarm of ${live.swarm.length} bees is on it…` : live.checking && !live.check ? 'Getting a second opinion…' : live.think && !live.text ? 'Thinking…' : !live.text ? 'Waiting for the first words…' : liveArt && !liveArt.done ? `Making ${KIND_LABEL[liveArt.kind].toLowerCase()}…` : 'Writing…'}</span>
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
            <Suspense fallback={null}><SelectAsk root={scroller} onQuote={(t) => { setQuote(t); setTimeout(() => box.current?.focus(), 0); }} onExplain={(t) => void send({ text: `Explain this part of your answer in simple words:\n\n> ${t.replace(/\n/g, '\n> ')}`, tool: null, mode: null })} />
            <ChatMap root={scroller} qs={msgs.filter((m) => m.role === 'user').map((m) => ({ id: m.id, text: m.text }))} /></Suspense>
            <div className="chat-foot">{study && !live && <StudyStrip msgs={msgs} onSay={(t) => void send({ text: t, tool: null, mode: null })} />}{away && <button type="button" className="jump" onClick={() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}><Icon name="down" size={14} />Jump to latest</button>}{composer}<p className="cf-hint">{pick ? `${pick.name} answers.` : 'Auto picks a free AI first.'} Check important facts.</p></div>
          </>
        )}
      </div>
      <Dialog open={tree} title="Branches of this chat" onClose={() => setTree(false)}>
        <p className="faint br-lead">Each time you edit a message or ask again, the old path is kept here. Switch to one and the current path is kept in its place.</p>
        <ol className="br-tree">
          {msgs.map((m, i) => {
            const here = branches.filter((b) => b.anchor === (msgs[i - 1]?.id ?? ''));
            if (!here.length) return null;
            return (
              <li key={m.id}>
                <div className="br-at"><Icon name="branch" size={14} />After {i === 0 ? 'the start' : <q>{(msgs[i - 1]!.text.replace(/\n\n<file[\s\S]*$/, '').split('\n')[0] ?? '').slice(0, 60)}</q>}</div>
                <ul>
                  <li className="br-cur"><span className="br-who">{m.role === 'user' ? 'You' : 'Answer'}</span><span className="br-txt">{m.text.split('\n')[0]?.slice(0, 90)}</span><span className="br-tag">Showing</span></li>
                  {here.map((b) => (
                    <li key={b.id}><span className="br-who">{b.first?.role === 'user' ? 'You' : 'Answer'}</span><span className="br-txt">{b.first?.text.split('\n')[0] ?? '(empty)'}</span>
                      <span className="faint br-n">{b.count} message{b.count === 1 ? '' : 's'}</span>
                      <button type="button" className="btn ghost sm" onClick={() => { setTree(false); void switchTo(b.id); }}>Switch</button></li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      </Dialog>
      {id && <ShareDialog open={sharing} chatId={id} state={share} onClose={() => setSharing(false)} onChange={setShare} />}
      {viewing && <Suspense fallback={null}><Viewer list={viewing.list} at={viewing.at} onClose={() => setViewing(null)} onAsk={viewing.ask ? (pic) => { setPics((x) => (x.length >= 4 ? (URL.revokeObjectURL(pic.url), toast({ kind: 'need', title: 'Up to 4 pictures per message' }), x) : [...x, pic])); setText((t) => t || 'What is in this part of the picture?'); setTimeout(() => box.current?.focus(), 50); } : undefined} /></Suspense>}
      {!current && teamId && <Suspense fallback={<aside className="art-panel" aria-busy="true" />}><TeamPanel key={teamId} id={teamId} onClose={() => { setTeamId(null); if (params.get('team')) setParams({}, { replace: true }); }} onDone={reloadChat} /></Suspense>}
      {current && <Suspense fallback={<aside className="art-panel" aria-busy="true" />}><Panel versions={versions} all={arts} busy={!!live} onAsk={(t, k) => void send({ text: t, tool: k as Tool, mode: null })} current={current} onPick={(a) => setOpen(a.key)} onClose={() => { setOpen(null); setFull(false); }} full={full} setFull={setFull}
        onSave={async (a, body) => { try { const r = await patch<{ message: Msg }>(`/api/chats/${id}/messages/${a.messageId}/artifact`, { index: a.index, body }); setMsgs((all) => all.map((x) => (x.id === r.message.id ? r.message : x))); toast({ kind: 'done', title: 'Saved' }); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); throw e; } }} /></Suspense>}
    </div>
  );
}

/** Hides <remember> lines and turns [1] into a link to that source. */
export const tidy = (md: string, sources?: Src[]) => {
  let t = md.replace(/<remember>[\s\S]*?(<\/remember>|$)/gi, '');
  // [n] becomes a small numbered link; hovering it shows the source (see Body).
  if (sources?.length) t = t.replace(/\[(\d{1,2})\](?!\()/g, (m, n) => { const s = sources[Number(n) - 1]; return s ? `[${n}](${s.url.replace(/[()\s]/g, encodeURIComponent)} "Source ${n}")` : m; });
  return t;
};
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/** A site's logo, fetched through Hive; its first letter when it has none. */
export function Fav({ url, size = 16 }: { url: string; size?: number }) {
  const host = hostOf(url);
  const [bad, setBad] = useState(false);
  return bad || !/\./.test(host)
    ? <span className="fav letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.62) }} aria-hidden="true">{(host.split('.').at(-2) ?? host).charAt(0).toUpperCase()}</span>
    : <img className="fav" src={`/api/favicon?host=${encodeURIComponent(host)}`} width={size} height={size} alt="" loading="lazy" onError={() => setBad(true)} />;
}
export function SourceCard({ s, n }: { s: Src; n: number }) {
  return (
    <a className="src-card" href={s.url} target="_blank" rel="noopener noreferrer">
      <span className="sc-top"><Fav url={s.url} /><span className="sc-host">{hostOf(s.url)}</span><span className="sc-n">{n}</span></span>
      <b className="sc-t">{s.title}</b>
      {s.quote && <q className="sc-q">{s.quote}</q>}
    </a>
  );
}
/** The sources an answer used: logo, title, and the exact line each one supported. */
export function Sources({ list }: { list: Src[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 4);
  return (
    <section className="srcs" aria-label="Sources">
      <div className="srcs-h">
        <span className="srcs-favs" aria-hidden="true">{list.slice(0, 4).map((x) => <Fav key={x.url} url={x.url} size={18} />)}</span>
        <b>{list.length} {list.length === 1 ? 'source' : 'sources'}</b>
        {list.length > 4 && <button type="button" className="btn quiet sm" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
      </div>
      <ol className="src-grid">{shown.map((x, i) => <li key={x.url}><SourceCard s={x} n={i + 1} /></li>)}</ol>
    </section>
  );
}

/** Links in your message that Scout read: a web page or a YouTube video's transcript. */
export function LinkCards({ list }: { list: Link1[] }) {
  return (
    <ul className="link-cards" aria-label="Links read">
      {list.map((l) => { let host = l.url; try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch { /* keep it */ } return (
        <li key={l.url} className={l.ok ? '' : 'bad'}>
          <a href={l.url} target="_blank" rel="noopener noreferrer">
            <span className="lc-ico"><Icon name={l.kind === 'video' ? 'play' : 'globe'} size={14} /></span>
            <span className="lc-txt"><b>{l.ok ? l.title || host : host}</b><small>{l.ok ? `${l.kind === 'video' ? 'Video transcript read' : 'Page read'} · ${host}` : l.note ?? 'Couldn’t be read'}</small></span>
          </a>
        </li>
      ); })}
    </ul>
  );
}

/** Study mode: where the topic stands, and quick replies for the tutor's question. */
function StudyStrip({ msgs, onSay }: { msgs: Msg[]; onSay: (t: string) => void }) {
  const last = [...msgs].reverse().find((m) => m.role === 'assistant' && !m.meta?.error);
  const p = last?.meta?.progress;
  if (!last) return null;
  const done = p && p.step >= p.of;
  return (
    <div className="study-strip" role="group" aria-label="Study">
      {p && (
        <div className="ss-head">
          <Icon name="study" size={14} />
          <b>{p.topic}</b>
          <span className="ss-step">{done ? 'All steps done' : `Step ${p.step} of ${p.of}`}</span>
          <span className="ss-bar" aria-hidden="true">{Array.from({ length: p.of }, (_, i) => <i key={i} className={i < p.step ? 'on' : ''} />)}</span>
          <Link to="/study" className="ss-all">All topics</Link>
        </div>
      )}
      <div className="ss-acts">
        {(done ? ['Quiz me on the whole topic', 'Give me a one-page summary', 'What should I learn next?'] : STUDY_REPLIES).map((t) => <button key={t} type="button" className="ce-start sm" onClick={() => onSay(t)}>{t}</button>)}
      </div>
    </div>
  );
}

export function Body({ text, id, open, onOpen, streaming, sources, onAsk }: { text: string; id: string; open: string | null; onOpen: (k: string) => void; streaming?: boolean; sources?: Src[]; onAsk?: (text: string) => void }) {
  const segs = useMemo(() => split(tidy(text, sources), id), [text, id, sources]);
  const [cite, setCite] = useState<{ n: number; x: number; y: number; up: boolean } | null>(null);
  const hide = useRef<number>(0);
  const show = (e: React.SyntheticEvent) => {
    const a = (e.target as HTMLElement).closest?.('a[title^="Source "]');
    if (!a || !sources?.length) return;
    clearTimeout(hide.current);
    const r = a.getBoundingClientRect();
    const up = r.bottom + 220 > innerHeight;
    setCite({ n: Number(a.getAttribute('title')!.slice(7)), x: Math.max(12, Math.min(r.left - 20, innerWidth - 340)), y: up ? r.top - 8 : r.bottom + 8, up });
  };
  const later = () => { clearTimeout(hide.current); hide.current = window.setTimeout(() => setCite(null), 180); };
  const src = cite && sources?.[cite.n - 1];
  return (
    <div className="md-wrap" onMouseOver={show} onFocus={show} onMouseOut={later} onBlur={later}>
      {src && cite && createPortal(
        <div className={`cite-pop${cite.up ? ' up' : ''}`} role="tooltip" style={{ left: cite.x, top: cite.y }} onMouseEnter={() => clearTimeout(hide.current)} onMouseLeave={later}>
          <SourceCard s={src} n={cite.n} />
        </div>, document.body)}
      {segs.map((s, i) => s.type === 'md'
        ? (s.text.trim() ? (streaming && i === segs.length - 1 ? <StreamMarkdown key={i} text={s.text} /> : <Markdown key={i} text={s.text} />) : null)
        : s.type === 'play'
        ? <Suspense key={i} fallback={<div className="play busy" />}><Play kind={s.kind} body={s.body} done={s.done} id={s.key} onAsk={onAsk} /></Suspense>
        : s.art.kind === 'image' && s.art.done
        ? <PicCard key={i} art={s.art} on={open === s.art.key} onOpen={() => onOpen(s.art.key)} />
        : (
          <button key={i} className={`art-chip${open === s.art.key ? ' on' : ''}`} onClick={() => onOpen(s.art.key)} aria-label={`Open ${KIND_LABEL[s.art.kind]}: ${s.art.title}`}>
            <span className="ac-ico"><Icon name={KIND_ICON[s.art.kind]} size={18} /></span>
            <span className="ac-txt"><b>{s.art.title}</b><small>{KIND_LABEL[s.art.kind]}{!s.art.done && streaming ? ' · being made…' : s.art.kind === 'slides' ? ` · ${s.art.body.split(/^\s*---\s*$/m).filter((x) => x.trim()).length} slides` : ''}</small></span>
            <span className="ac-open">{open === s.art.key ? 'Open' : 'View'}</span>
          </button>
        ))}
    </div>
  );
}

/** A picture in the chat: the real one once it's here, else where its request is. Opens the panel for more. */
function PicCard({ art, on, onOpen }: { art: Artifact; on: boolean; onOpen: () => void }) {
  const p = usePicture({ prompt: art.body, seed: seedOf(art.body.trim()), shape: 'square' });
  const now = useClock(!!p && (p.state === 'paint' || p.state === 'wait'));
  const st = p?.state ?? 'queued';
  return (
    <button className={`pic-card ${st}${on ? ' on' : ''}`} onClick={onOpen} aria-label={`Open picture: ${art.title}`}>
      {st === 'ok' && p?.url ? <img src={p.url} alt={art.body.slice(0, 200)} /> : (
        <span className="pic-card-wait">
          <span className="pic-card-grain" aria-hidden="true" />
          <b className="mono">{st === 'paint' && p?.sent ? <>{((now - p.sent) / 1000).toFixed(0)}<small>s</small></> : st === 'wait' && p?.retryAt ? <>{Math.max(0, Math.ceil((p.retryAt - now) / 1000))}<small>s</small></> : st === 'fail' ? '' : '…'}</b>
          <small>{st === 'paint' ? 'Painting' : st === 'wait' ? 'Waiting for a free slot' : st === 'fail' ? 'No picture this time. Open to try again.' : 'Getting ready'}</small>
        </span>
      )}
      <span className="pic-card-foot"><Icon name="image" size={14} /><span>{art.title}</span>{st === 'ok' && p?.ms != null && <small className="mono">{(p.ms / 1000).toFixed(1)} s · {kb(p.bytes)}</small>}</span>
    </button>
  );
}

type Ver = { i: number; n: number; prev?: string; next?: string };
/** ‹ 2/3 › under a message that has other versions: earlier edits or answers you asked again for. */
function Versions({ v, onSwitch, what }: { v: Ver; onSwitch: (bid: string) => void; what: string }) {
  return (
    <span className="msg-ver" role="group" aria-label={`${what} ${v.i} of ${v.n}`}>
      <button type="button" className="btn quiet icon-only" disabled={!v.prev} aria-label={`Previous ${what}`} onClick={() => v.prev && onSwitch(v.prev)}><Icon name="left" size={14} /></button>
      <span aria-hidden="true">{v.i}/{v.n}</span>
      <button type="button" className="btn quiet icon-only" disabled={!v.next} aria-label={`Next ${what}`} onClick={() => v.next && onSwitch(v.next)}><Icon name="right" size={14} /></button>
    </span>
  );
}

function Message({ m, last, open, onOpen, onRetry, onFollow, sources, onPicked, chatId, onView, onTeam, ver, onSwitch, onEdit }: { ver?: Ver; onSwitch: (bid: string) => void; onEdit?: (text: string) => void; m: Msg; last: boolean; open: string | null; onOpen: (k: string) => void; onRetry: (source?: string) => void; onFollow: (t: string, k?: Tool) => void; sources: Source[]; onPicked: (m: Msg) => void; chatId?: string; onView: (list: Pic[], at: number) => void; onTeam: (id: string) => void }) {
  const [copied, setCopied] = useState(false);
  const sw = useMenu<HTMLSpanElement>(), tn = useMenu<HTMLSpanElement>();
  const [switching, setSwitching] = [sw.open, sw.setOpen], [turning, setTurning] = [tn.open, tn.setOpen];
  const [showAll, setShowAll] = useState(false);
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  if (m.role === 'user') {
    const full = m.text.replace(/\n\n<file name="[^"]*">[\s\S]*?<\/file>/g, '').replace(/\n\nReply with the whole updated [\w ]+ in one ```\w+ block\.$/, '');
    // A message that starts with quoted words (Ask about this) shows them as a quote above the bubble.
    const qm = /^((?:> .*(?:\n|$))+)\n*/.exec(full);
    const said = qm ? qm[1]!.replace(/^> ?/gm, '').trim() : '';
    const shown = qm ? full.slice(qm[0].length) : full;
    const hasFiles = shown !== m.text || (m.meta?.images?.length ?? 0) > 0;
    return (
      <div className="msg you" id={`m-${m.id}`}>
        {(m.meta?.images?.length ?? 0) > 0 && (
          <div className={`msg-pics n${Math.min(4, m.meta!.images!.length)}`}>
            {m.meta!.images!.map((p) => <button key={p.id} type="button" onClick={() => onView(m.meta!.images!.map((q) => ({ src: `/api/chat-files/${q.id}`, name: q.name })), m.meta!.images!.indexOf(p))} aria-label={`View ${p.name}`}><img src={`/api/chat-files/${p.id}`} alt={p.name} loading="lazy" /></button>)}
          </div>
        )}
        {m.meta?.study && <span className="msg-tool"><Icon name="study" size={12} />Study</span>}
        {m.meta?.research && m.meta.research !== 'quick' && <span className="msg-tool"><Icon name="globe" size={12} />{DEPTH[m.meta.research].chip}</span>}
        {m.meta?.mode === 'teamup' && <span className="msg-tool"><Icon name="hex" size={12} />Team up</span>}
        {(m.meta?.files?.length ?? 0) > 0 && <div className="msg-files">{m.meta!.files!.map((f) => <span key={f} className="cp-file sent"><span className="cp-ext">{(f.split('.').pop() ?? 'txt').slice(0, 4)}</span><span className="cp-fmeta"><b title={f}>{f}</b><small>Sent with this message</small></span></span>)}</div>}
        {m.meta?.tool && <span className="msg-tool"><Icon name={TOOL_ICON[m.meta.tool]} size={12} />{TOOL_LABEL[m.meta.tool]}</span>}
        {editing !== null ? (
          <form className="msg-edit" onSubmit={(e) => { e.preventDefault(); if (editing.trim()) { onEdit?.(editing.trim()); setEditing(null); } }}>
            <label className="sr-only" htmlFor={`ed-${m.id}`}>Edit your message</label>
            <textarea id={`ed-${m.id}`} className="input" autoFocus rows={Math.min(8, editing.split('\n').length + 1)} value={editing} onChange={(e) => setEditing(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit(); }} />
            <p className="faint">What came after stays as a branch: you can switch back to it.</p>
            <div className="msg-edit-b"><button type="button" className="btn ghost sm" onClick={() => setEditing(null)}>Cancel</button><button className="btn primary sm" disabled={!editing.trim()}>Send</button></div>
          </form>
        ) : <>{said && <blockquote className="you-q">{said}</blockquote>}{shown.trim() && <div className="bubble">{shown}</div>}</>}
        {editing === null && (ver || (onEdit && !hasFiles)) && (
          <div className="msg-acts you-acts">
            {ver && <Versions v={ver} onSwitch={onSwitch} what="version" />}
            {onEdit && !hasFiles && <button type="button" className="btn quiet sm" aria-label="Edit this message" onClick={() => setEditing(full)}><Icon name="edit" size={14} /></button>}
          </div>
        )}
      </div>
    );
  }
  const made = split(m.text, m.id).find(isArt);
  return (
    <div className={`msg bot${m.meta?.error ? ' err' : ''}`}>
      {m.meta?.note && <p className="msg-note">{m.meta.note}</p>}
      {m.meta?.blind && <p className="msg-note">{m.meta.source ?? 'This AI'} can’t see pictures, so it only got their names. Pick an AI that can see under “Ask another AI”.</p>}
      {m.meta?.links && <LinkCards list={m.meta.links} />}
      {m.meta?.sources && <Sources list={m.meta.sources} />}
      {m.meta?.searchNote && <p className="msg-note">{m.meta.searchNote}</p>}
      {m.meta?.candidates && m.meta.picked == null ? (
        <>
          <p className="vote-ask">{m.meta.candidates.filter((c) => c.ok).length} AIs answered. Pick the best one; the chat goes on from it.</p>
          <VoteCards cands={m.meta.candidates} onPick={async (i) => { try { const r = await post<{ message: Msg }>(`/api/chats/${chatId}/messages/${m.id}/pick`, { index: i }); onPicked(r.message); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); } }} />
        </>
      ) : <><Thinking text={m.meta?.thinking?.text} ms={m.meta?.thinking?.ms} steps={m.meta?.steps} /><Body text={m.text} id={m.id} open={open} onOpen={onOpen} sources={m.meta?.sources} onAsk={(t) => onFollow(t)} /></>}
      {m.meta?.candidates && m.meta.picked != null && (
        <div className="trick-more">
          <button className="btn quiet sm" aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}><Icon name="cards" size={14} />Picked from {m.meta.candidates.length} answers<Icon name="down" size={12} /></button>
          {showAll && <VoteCards cands={m.meta.candidates} picked={m.meta.picked} />}
        </div>
      )}
      {m.meta?.mode === 'teamup' && m.meta.teamup && (
        <div className="trick-more">
          <button className="btn quiet sm" onClick={() => onTeam(m.meta!.teamup!)}><Icon name="hex" size={14} />Made by a team{m.meta.swarm && m.meta.swarm.length > 1 ? ` · ${m.meta.swarm.length} parts` : ''} · How it was made<Icon name="right" size={12} /></button>
        </div>
      )}
      {m.meta?.swarm && m.meta.mode !== 'teamup' && (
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
          {ver && <Versions v={ver} onSwitch={onSwitch} what="answer" />}
          {'speechSynthesis' in window && <Listen text={m.text} />}
          {last && <button className="btn quiet sm" onClick={() => onRetry()} aria-label="Try again"><Icon name="refresh" size={14} /></button>}
          {last && sources.length > 1 && (
            <span className="msg-switch" ref={sw.ref}>
              <button className="btn quiet sm" aria-haspopup="menu" aria-expanded={switching} onClick={() => setSwitching((x) => !x)}>Ask another AI<Icon name="down" size={12} /></button>
              {switching && <span className="cp-menu up" role="menu">{sources.map((s) => <button key={s.id} role="menuitem" onClick={() => { setSwitching(false); onRetry(s.id); }}>{s.name}</button>)}</span>}
            </span>
          )}
          {!m.meta?.error && !(m.meta?.candidates && m.meta.picked == null) && (
            <span className="msg-switch" ref={tn.ref}>
              <button className="btn quiet sm" aria-haspopup="menu" aria-expanded={turning} onClick={() => setTurning((x) => !x)}><Icon name="wand" size={14} />Turn into<Icon name="down" size={12} /></button>
              {turning && <span className="cp-menu up end" role="menu">{TURN.filter((k) => k.id !== made?.art.kind || made?.type !== 'art').map((k) => <button key={k.id} role="menuitem" onClick={() => { setTurning(false); onFollow(`Turn ${made?.type === 'art' ? `the ${KIND_LABEL[made.art.kind].toLowerCase()} “${made.art.title}”` : 'your answer above'} into ${k.label.toLowerCase()}.`, k.id); }}>{k.label}</button>)}</span>}
            </span>
          )}
          {m.meta?.source && !(m.meta.candidates && m.meta.picked == null) && <span className="msg-by" title={m.meta.model}><Logo of={m.meta.source === 'Hive free' ? 'house' : [m.meta.model, m.meta.source]} size={16} />{m.meta.source}</span>}
        </div>
      )}
      {last && made?.type === 'art' && !m.meta?.error && (
        <div className="follow">{FOLLOW[made.art.kind].map((f) => <button key={f} className="ce-start sm" onClick={() => onFollow(f)}>{f}</button>)}</div>
      )}
    </div>
  );
}

/** Read an answer aloud with the browser's own voice: free, nothing leaves the device. What Scout made is skipped. */
let speaking: ((on: boolean) => void) | null = null;
/** The best free voice this device has for the page's language: neural or natural voices first, then local ones. */
function bestVoice(lang: string): SpeechSynthesisVoice | undefined {
  const all = speechSynthesis.getVoices();
  const base = lang.slice(0, 2).toLowerCase();
  const fit = all.filter((v) => v.lang.toLowerCase().startsWith(base));
  const rank = (v: SpeechSynthesisVoice) => (/neural|natural|premium|enhanced/i.test(v.name) ? 0 : /google|microsoft|siri|samantha/i.test(v.name) ? 1 : v.localService ? 2 : 3) * 2 + (v.lang.toLowerCase() === lang.toLowerCase() ? 0 : 1);
  return fit.sort((a, b) => rank(a) - rank(b))[0];
}
function Listen({ text }: { text: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => { if (speaking === setOn) { speechSynthesis.cancel(); speaking = null; } }, []);
  const toggle = () => {
    speechSynthesis.cancel(); speaking?.(false);
    if (on) { speaking = null; return; }
    const plain = text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[(\d+)\]/g, '').replace(/[#*_`>|~-]+/g, ' ').replace(/\((https?:[^)]+)\)/g, '').replace(/\s+/g, ' ').trim();
    const u = new SpeechSynthesisUtterance(plain.slice(0, 6000));
    u.lang = document.documentElement.lang || navigator.language;
    const v = bestVoice(u.lang); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = 1.02;
    u.onend = u.onerror = () => { setOn(false); if (speaking === setOn) speaking = null; };
    speaking = setOn; setOn(true); speechSynthesis.speak(u);
  };
  return <button type="button" className="btn quiet sm" aria-pressed={on} aria-label={on ? 'Stop reading aloud' : 'Read aloud'} onClick={toggle}><Icon name={on ? 'stop' : 'speaker'} size={14} /></button>;
}
