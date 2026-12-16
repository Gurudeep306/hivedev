// Scout on every page: the queen bee perched at the edge of the screen. Drag her to any edge; she stays there.
// Open her for a chat: ask about the page, check limits and AIs, or say what you want made. For anything that
// changes something she shows a plan in the thread and acts only after you press OK. What she did is in the log,
// and each one can be undone for a day. Ctrl + . hides her and brings her back.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { get, message, post } from '../api';
import { Icon } from '../ui/icons';
import { Spinner, useToast } from '../ui/kit';
import { helpFor } from './pages';
import { Queen } from './Queen';
import '../styles/scout.css';

type Kind = 'chat' | 'teamup' | 'build';
type Plan = { kind: Kind | 'explain' | 'limits' | 'open'; title: string; steps: string[]; text: string; to?: string; label?: string };
type Entry = { id: string; kind: Kind; label: string; link: string; at: number; undone: boolean; canUndo: boolean };
type Source = { id: string; name: string; free: boolean; house?: boolean; plan?: string };
/** One line in the thread. Plans keep their state, so a plan you answered can't be pressed twice. */
type PlanLine = { id: number; who: 'scout'; kind: 'plan'; plan: Plan; state: 'ask' | 'busy' | 'done' | 'no' };
type TextLine = { id: number; who: 'scout'; kind: 'text'; text: string; to?: { href: string; label: string }; undo?: Entry };
type Line =
  | { id: number; who: 'you'; text: string }
  | { id: number; who: 'scout'; kind: 'hello' | 'explain'; path: string }
  | { id: number; who: 'scout'; kind: 'limits' }
  | TextLine | PlanLine
  | { id: number; who: 'page'; name: string };
type NewLine = Line extends infer L ? (L extends Line ? Omit<L, 'id'> : never) : never;
type Mood = 'rest' | 'lift' | 'hop';

const KEY = { pos: 'hive.scout.pos', hidden: 'hive.scout.hidden', nudges: 'hive.scout.nudges', voice: 'hive.scout.voice', seen: 'hive.scout.seen', nudged: 'hive.scout.nudged' };
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const BEE = 56, EDGE = 12;
const phone = () => matchMedia('(max-width: 640px)').matches;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
type Pos = { side: 'l' | 'r'; bottom: number };
const defaultPos = (): Pos => ({ side: 'r', bottom: phone() ? 80 : 20 });
const readPos = (): Pos => { try { const p = JSON.parse(ls.get(KEY.pos) ?? 'null') as Pos | null; return p && (p.side === 'l' || p.side === 'r') && Number.isFinite(p.bottom) ? p : defaultPos(); } catch { return defaultPos(); } };
/** Bars pinned to the bottom of the screen the bee must never sit on: the message box, the phone tab bar, the builder's box. */
const AVOID = '.composer, .tabbar, .bd-box, main h1, .cp-menu, .mp-pop, [data-scout-avoid]';
/** The lowest bottom offset that keeps the bee clear of those bars, for its side of the screen. */
function clearOf(side: 'l' | 'r', bottom: number): number {
  const x0 = side === 'l' ? EDGE : innerWidth - EDGE - BEE, x1 = x0 + BEE;
  let b = bottom;
  for (let i = 0; i < 4; i++) { // a lift can land on the next bar up, so look again
    const top = innerHeight - b - BEE, bot = innerHeight - b;
    let moved = false;
    for (const el of document.querySelectorAll(AVOID)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= x0 || r.left >= x1 || r.bottom <= top || r.top >= bot) continue;
      b = Math.ceil(innerHeight - r.top + 8); moved = true;
    }
    if (!moved) break;
  }
  return b;
}
const clampBottom = (b: number) => Math.max(EDGE, Math.min(innerHeight - BEE - EDGE - 56, b));
const KIND_WORD: Record<Kind, string> = { chat: 'chat', teamup: 'Team up', build: 'project' };
const KIND_ICON: Record<Kind, string> = { chat: 'chat', teamup: 'team', build: 'make' };
const MODE_HINT: Record<Kind, string> = { chat: 'What do you want to ask?', teamup: 'What should the team work on?', build: 'What should it be? e.g. a site for a yoga class' };
/** Pages worth a first-visit tip: they have more on them than a first look shows. */
const NUDGE_PAGES = /^\/(models|make|team-ups|keyring|extensions|library)$/;
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
const short = (t: string) => (t.length > 90 ? `${t.slice(0, 89)}…` : t);
/** A plan for a kind you picked from the chips: the server isn't needed to say what will happen. */
const planOf = (kind: Kind, t: string): Plan => kind === 'chat' ? { kind, title: 'Start a chat', steps: ['Open a new chat.', `Ask: “${short(t)}”.`], text: t }
  : kind === 'teamup' ? { kind, title: 'Start a Team up', steps: ['Open a new chat.', `Ask a team of AIs: “${short(t)}”.`, 'Show you their plan first; nothing runs until you OK it there.'], text: t }
  : { kind, title: 'Start a project', steps: [`Make a new project and ask the builder: “${short(t)}”.`, 'Open it so you can watch and change it.'], text: t };

type Rec = { start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; lang: string; interimResults: boolean };
const Recognition = (): (new () => Rec) | undefined => { const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };

let seq = 1;
export default function ScoutDock({ canAct }: { canAct: boolean }) {
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  const [hidden, setHidden] = useState(() => ls.get(KEY.hidden) === '1');
  const [open, setOpen] = useState(() => loc.hash === '#scout'); // a link to #scout opens her
  const [showLog, setShowLog] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pos, setPos] = useState<Pos>(readPos);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [mood, setMood] = useState<Mood>('rest');
  const [nudge, setNudge] = useState<string | null>(null);
  const [voice, setVoice] = useState(() => ls.get(KEY.voice) === '1');
  const [tips, setTips] = useState(() => ls.get(KEY.nudges) !== '0');
  const [lines, setLines] = useState<Line[]>(() => [{ id: seq++, who: 'scout', kind: 'hello', path: loc.pathname }]);
  const [mode, setMode] = useState<Kind | null>(null);
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const bee = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const lastPath = useRef(loc.pathname);
  const page = helpFor(loc.pathname);

  const say = useCallback((t: string) => { if (voice && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } }, [voice]);
  const add = (...l: NewLine[]) => setLines((all) => [...all, ...l.map((x) => ({ ...x, id: seq++ }) as Line)].slice(-60));
  const patchLine = <L extends Line>(id: number, p: Partial<L>) => setLines((all) => all.map((l) => (l.id === id ? ({ ...l, ...p } as Line) : l)));
  const fly = (m: Mood, ms: number) => { if (still()) return; setMood(m); setTimeout(() => setMood('rest'), ms); };

  const show = () => { setHidden(false); ls.set(KEY.hidden, '0'); setOpen(true); setNudge(null); fly('lift', 700); };
  const close = useCallback(() => { setOpen(false); setMenu(false); bee.current?.focus(); }, []);
  const hide = () => { setOpen(false); setHidden(true); ls.set(KEY.hidden, '1'); toast({ kind: 'done', title: 'Scout is hidden', body: 'Press Ctrl + . to bring her back.' }); };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); if (hidden || !open) show(); else close(); }
      else if (e.key === 'Escape' && open) { e.stopPropagation(); if (menu) setMenu(false); else close(); }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  useEffect(() => { if (open && !showLog) setTimeout(() => box.current?.focus({ preventScroll: true }), 30); }, [open, showLog, mode]);
  useEffect(() => { const t = thread.current; if (t) requestAnimationFrame(() => { t.scrollTop = t.scrollHeight; }); }, [lines, thinking, open, showLog]);
  // A new page: a quiet marker in the thread, so answers read in the right place.
  useEffect(() => {
    if (lastPath.current === loc.pathname) return;
    lastPath.current = loc.pathname; setNudge(null);
    const mark: Line = { id: seq++, who: 'page', name: helpFor(loc.pathname).name };
    setLines((all) => (all.at(-1)?.who === 'page' ? [...all.slice(0, -1), mark] : [...all, mark]));
  }, [loc.pathname]);
  // Stay clear of the message box and tab bar wherever they are on this page; they move as the box grows.
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const look = () => { if (document.hidden) return; const b = clearOf(pos.side, pos.bottom); setLift(b > pos.bottom && b < innerHeight - BEE - EDGE ? b - pos.bottom : 0); };
    look(); const t = setInterval(look, 300); return () => clearInterval(t);
  }, [pos, loc.pathname]);
  // While you scroll she fades back, so she never sits on what you're reading.
  const [away, setAway] = useState(false);
  useEffect(() => {
    let t = 0;
    const on = () => { setAway(true); clearTimeout(t); t = window.setTimeout(() => setAway(false), 900); };
    addEventListener('scroll', on, { capture: true, passive: true });
    return () => { removeEventListener('scroll', on, { capture: true }); clearTimeout(t); };
  }, []);
  useEffect(() => { const r = () => setPos((p) => ({ ...p, bottom: clampBottom(p.bottom) })); addEventListener('resize', r); return () => removeEventListener('resize', r); }, []);

  // Tips: rare. At most one a day, only on a page you haven't been to, never while you type.
  useEffect(() => {
    if (!tips || hidden || open || !NUDGE_PAGES.test(loc.pathname)) return;
    const today = new Date().toDateString(), seen = new Set((ls.get(KEY.seen) ?? '').split(',').filter(Boolean));
    if (seen.has(loc.pathname)) return;
    seen.add(loc.pathname); ls.set(KEY.seen, [...seen].join(','));
    if (ls.get(KEY.nudged) === today) return;
    const t = setTimeout(() => {
      if (document.activeElement?.matches('input, textarea, [contenteditable]')) return;
      ls.set(KEY.nudged, today); setNudge(`First time on ${helpFor(loc.pathname).name}? I can explain it in a few lines.`); fly('hop', 900);
    }, 5000);
    return () => clearTimeout(t);
  }, [loc.pathname, tips, hidden, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!nudge) return; const t = setTimeout(() => setNudge(null), 14_000); return () => clearTimeout(t); }, [nudge]);

  // ── Talking ──
  const explain = () => { add({ who: 'you', text: 'Explain this page' }, { who: 'scout', kind: 'explain', path: loc.pathname }); say(`${page.name}. ${page.what}`); };
  const limits = () => add({ who: 'you', text: 'What can I use right now?' }, { who: 'scout', kind: 'limits' });
  const send = async () => {
    const t = text.trim();
    if (t.length < 2 || thinking) return;
    setText(''); if (box.current) box.current.style.height = '';
    if (mode) { add({ who: 'you', text: t }, { who: 'scout', kind: 'plan', plan: planOf(mode, t), state: 'ask' }); setMode(null); return; }
    add({ who: 'you', text: t });
    setThinking(true);
    try {
      const { plan } = await post<{ plan: Plan }>('/api/scout/plan', { text: t });
      if (plan.kind === 'explain') add({ who: 'scout', kind: 'explain', path: loc.pathname });
      else if (plan.kind === 'limits') add({ who: 'scout', kind: 'limits' });
      else { add({ who: 'scout', kind: 'plan', plan, state: 'ask' }); say(plan.title); }
    } catch (e) { add({ who: 'scout', kind: 'text', text: message(e) }); }
    finally { setThinking(false); }
  };
  const answer = async (l: PlanLine, yes: boolean) => {
    const p = l.plan;
    if (!yes) { patchLine<PlanLine>(l.id, { state: 'no' }); add({ who: 'scout', kind: 'text', text: 'Okay, I won’t.' }); return; }
    if (p.kind === 'open') { patchLine<PlanLine>(l.id, { state: 'done' }); if (phone()) setOpen(false); nav(p.to!); fly('hop', 900); return; }
    patchLine<PlanLine>(l.id, { state: 'busy' });
    try {
      const r = await post<{ to: string; entry: Entry }>('/api/scout/do', { kind: p.kind, text: p.text, ...(p.label ? { name: p.label } : {}) });
      patchLine<PlanLine>(l.id, { state: 'done' });
      add({ who: 'scout', kind: 'text', text: `Done. ${r.entry.label}.`, to: { href: r.entry.link, label: 'Open it' }, undo: r.entry });
      say(r.entry.label); fly('hop', 900);
      if (phone()) setOpen(false);
      nav(r.to);
    } catch (e) { patchLine<PlanLine>(l.id, { state: 'ask' }); add({ who: 'scout', kind: 'text', text: message(e) }); }
  };
  const undo = async (l: TextLine) => {
    if (!l.undo) return;
    try { const r = await post<{ entry: Entry }>(`/api/scout/log/${l.undo.id}/undo`); patchLine<TextLine>(l.id, { undo: r.entry }); add({ who: 'scout', kind: 'text', text: `Undone. I removed the ${KIND_WORD[r.entry.kind]} I made.` }); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };

  // ── Moving her ──
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const r = bee.current!.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY;
    moved.current = false;
    const mv = (m: PointerEvent) => {
      if (!moved.current && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
      moved.current = true;
      setDrag({ x: Math.max(0, Math.min(innerWidth - BEE, m.clientX - dx)), y: Math.max(0, Math.min(innerHeight - BEE, m.clientY - dy)) });
    };
    const up = (m: PointerEvent) => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      if (!moved.current) return;
      const next: Pos = { side: m.clientX < innerWidth / 2 ? 'l' : 'r', bottom: clampBottom(innerHeight - (m.clientY - dy) - BEE) };
      setDrag(null); setPos(next); ls.set(KEY.pos, JSON.stringify(next)); fly('hop', 700);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!e.altKey) return; // Alt + arrows move her without a mouse
    const next = e.key === 'ArrowLeft' ? { ...pos, side: 'l' as const } : e.key === 'ArrowRight' ? { ...pos, side: 'r' as const } : e.key === 'ArrowUp' ? { ...pos, bottom: clampBottom(pos.bottom + 48) } : e.key === 'ArrowDown' ? { ...pos, bottom: clampBottom(pos.bottom - 48) } : null;
    if (next) { e.preventDefault(); setPos(next); ls.set(KEY.pos, JSON.stringify(next)); }
  };

  if (hidden) return null;
  const style: React.CSSProperties = drag ? { left: drag.x, top: drag.y } : { [pos.side === 'l' ? 'left' : 'right']: EDGE, bottom: pos.bottom + lift };
  const sheet = phone();
  const R = Recognition();
  return (
    <>
      <button ref={bee} type="button" className={`scout-bee ${mood}${open ? ' open' : ''}${drag ? ' dragging' : ''}${away && !open && !drag ? ' away' : ''}`} style={style} data-side={pos.side}
        aria-label={open ? 'Close Scout' : 'Scout: ask for help'} aria-expanded={open} aria-controls="scout-panel" title="Scout (Ctrl + .)"
        onPointerDown={onDown} onKeyDown={onKey}
        onClick={() => { if (moved.current) { moved.current = false; return; } if (open) close(); else show(); }}>
        <span className="bee-shadow" aria-hidden="true" />
        <Queen size={50} />
      </button>
      {nudge && !open && (
        <div className={`scout-tip side-${pos.side}`} style={{ bottom: pos.bottom + lift + BEE + 8 }} role="status">
          <p>{nudge}</p>
          <div><button type="button" className="btn primary sm" onClick={() => { show(); explain(); }}>Explain it</button><button type="button" className="btn quiet sm" onClick={() => setNudge(null)}>Not now</button></div>
        </div>
      )}
      {open && sheet && <div className="scout-scrim" onClick={close} aria-hidden="true" />}
      {open && (
        <section id="scout-panel" className={`scout-panel side-${pos.side}${sheet ? ' sheet' : ''}`} role="dialog" aria-modal={sheet || undefined} aria-labelledby="scout-h"
          style={sheet ? undefined : { bottom: Math.max(EDGE, Math.min(pos.bottom, innerHeight - 640)), [pos.side === 'l' ? 'left' : 'right']: EDGE + BEE + 8 }}>
          <div className="sp-h">
            <span className="sp-av" aria-hidden="true"><Queen size={26} /></span>
            <div className="sp-t"><b id="scout-h">Scout</b><small>{showLog ? 'What I did for you' : `On ${page.name}`}</small></div>
            <button type="button" className={`btn quiet sm sp-logbtn${showLog ? ' on' : ''}`} aria-pressed={showLog} onClick={() => setShowLog((v) => !v)}><Icon name={showLog ? 'chat' : 'layers'} size={15} />{showLog ? 'Chat' : 'Log'}</button>
            <button type="button" className="btn quiet icon-only" aria-label="Scout options" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><Icon name="menu" size={16} /></button>
            <button type="button" className="btn quiet icon-only" aria-label="Close Scout" onClick={close}><Icon name="x" size={16} /></button>
            {menu && (
              <div className="sp-menu" role="group" aria-label="Scout options">
                <label><input type="checkbox" checked={voice} onChange={(e) => { setVoice(e.target.checked); ls.set(KEY.voice, e.target.checked ? '1' : '0'); if (!e.target.checked && 'speechSynthesis' in window) speechSynthesis.cancel(); }} />Read answers aloud</label>
                <label><input type="checkbox" checked={tips} onChange={(e) => { setTips(e.target.checked); ls.set(KEY.nudges, e.target.checked ? '1' : '0'); }} />Tips on new pages</label>
                <button type="button" onClick={() => { setLines([{ id: seq++, who: 'scout', kind: 'hello', path: loc.pathname }]); setMenu(false); }}>Clear this chat</button>
                <button type="button" onClick={hide}>Hide Scout<span><kbd>Ctrl</kbd><kbd>.</kbd></span></button>
              </div>
            )}
          </div>
          {showLog ? <Log onGo={(to) => { if (sheet) setOpen(false); nav(to); }} /> : (
            <>
              <div ref={thread} className="sp-thread" role="log" aria-live="polite" aria-label="Chat with Scout">
                {lines.map((l) => (
                  <Fragment key={l.id}>
                    {l.who === 'page' ? <div className="sp-page"><span>Now on {l.name}</span></div>
                      : l.who === 'you' ? <div className="sp-msg you"><p>{l.text}</p></div>
                      : <div className={`sp-msg scout${l.kind === 'plan' ? ' card' : ''}`}>
                          {l.kind === 'hello' ? <Hello path={l.path} canAct={canAct} />
                            : l.kind === 'explain' ? <Explain path={l.path} />
                            : l.kind === 'limits' ? <Limits say={say} />
                            : l.kind === 'plan' ? <PlanCard l={l} canAct={canAct} onAnswer={(y) => void answer(l, y)} />
                            : <TextMsg l={l as TextLine} onLink={() => sheet && setOpen(false)} onUndo={(t) => void undo(t)} />}
                        </div>}
                  </Fragment>
                ))}
                {thinking && <div className="sp-msg scout"><span className="sp-dots" role="img" aria-label="Scout is thinking"><i /><i /><i /></span></div>}
              </div>
              {!mode && (
                <div className="sp-chips" role="group" aria-label="Quick actions">
                  <button type="button" onClick={explain}><Icon name="info" size={14} />Explain this page</button>
                  <button type="button" onClick={limits}><Icon name="fuel" size={14} />Limits and AIs</button>
                  {(['chat', 'teamup', 'build'] as const).map((k) => <button type="button" key={k} disabled={!canAct} onClick={() => setMode(k)}><Icon name={KIND_ICON[k]} size={14} />{k === 'chat' ? 'Start a chat' : k === 'teamup' ? 'Team up' : 'New project'}</button>)}
                </div>
              )}
              <form className="sp-compose" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                {mode && <span className="sp-mode"><Icon name={KIND_ICON[mode]} size={13} />Start a {KIND_WORD[mode]}<button type="button" aria-label={`Don’t start a ${KIND_WORD[mode]}`} onClick={() => setMode(null)}><Icon name="x" size={12} /></button></span>}
                <textarea ref={box} rows={1} value={text} maxLength={4000} aria-label="Message Scout" placeholder={mode ? MODE_HINT[mode] : 'Ask Scout, or say what you want made…'}
                  onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(140, e.target.scrollHeight)}px`; }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
                <div className="sp-tools">
                  <small>Scout asks before doing anything.</small>
                  {R && <Mic R={R} onText={setText} />}
                  <button className="sp-send" aria-label="Send" disabled={text.trim().length < 2 || thinking}><Icon name="arrow" size={16} /></button>
                </div>
              </form>
            </>
          )}
        </section>
      )}
    </>
  );
}

function TextMsg({ l, onLink, onUndo }: { l: TextLine; onLink: () => void; onUndo: (l: TextLine) => void }) {
  return <><p>{l.text}</p>{(l.to || l.undo) && <div className="sp-links">{l.to && !l.undo?.undone && <Link to={l.to.href} onClick={onLink}>{l.to.label}</Link>}{l.undo?.canUndo && <button type="button" onClick={() => onUndo(l)}>Undo</button>}</div>}</>;
}

function Mic({ R, onText }: { R: new () => Rec; onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const rec = useRef<Rec | null>(null);
  useEffect(() => () => rec.current?.stop(), []);
  return (
    <button type="button" className={`sp-mic${on ? ' rec' : ''}`} aria-label={on ? 'Stop listening' : 'Speak instead'} aria-pressed={on} onClick={() => {
      if (on) { rec.current?.stop(); return; }
      const r = new R(); rec.current = r;
      r.lang = navigator.language || 'en-IN'; r.interimResults = true;
      r.onresult = (e) => onText(Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' '));
      r.onend = () => setOn(false);
      setOn(true); r.start();
    }}><Icon name="mic" size={16} /></button>
  );
}

function Hello({ path, canAct }: { path: string; canAct: boolean }) {
  const h = helpFor(path);
  return <p>Hi, I’m Scout. You’re on <b>{h.name}</b>. Ask me anything about Hive{canAct ? ', or tell me what to make and I’ll set it up once you say OK.' : '.'}</p>;
}

function Explain({ path }: { path: string }) {
  const h = helpFor(path);
  return <><p><b>{h.name}.</b> {h.what}</p>{h.can.length > 0 && <ul>{h.can.map((c) => <li key={c}>{c}</li>)}</ul>}</>;
}

function Limits({ say }: { say: (t: string) => void }) {
  const [d, setD] = useState<{ sources: Source[]; limit: { daily: number | null; today: number | null } } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([get<{ sources: Source[] }>('/api/chat/sources'), get<{ daily: number | null; today: number | null }>('/api/me/limit')])
      .then(([s, l]) => { setD({ sources: s.sources, limit: l }); say(`You can use ${s.sources.length} AI${s.sources.length === 1 ? '' : 's'}.`); }, (e) => setErr(message(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p>{err}</p>;
  if (!d) return <p className="sp-wait"><Spinner /> Checking…</p>;
  const free = d.sources.filter((s) => s.free).length;
  const pct = d.limit.daily ? Math.min(100, Math.round(((d.limit.today ?? 0) / d.limit.daily) * 100)) : null;
  return (
    <>
      <p>{d.limit.daily == null ? 'This Hive sets no daily limit for you.' : `Today you’ve used ${d.limit.today ?? 0} of ${d.limit.daily} requests. It resets at 00:00 UTC.`}</p>
      {pct != null && <span className="sp-meter" role="meter" aria-label="Today’s requests used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></span>}
      <p className="sp-sub">{d.sources.length} AI{d.sources.length === 1 ? '' : 's'} ready{free ? `, ${free} free` : ''}:</p>
      <ul className="sp-srcs">{d.sources.slice(0, 6).map((s) => <li key={s.id}><span>{s.name}</span>{s.free ? <em>Free</em> : s.plan ? <em>Your plan</em> : null}</li>)}</ul>
      <div className="sp-links">{d.sources.length > 6 && <span>and {d.sources.length - 6} more</span>}<Link to="/keyring">Add more AIs</Link></div>
    </>
  );
}

function PlanCard({ l, canAct, onAnswer }: { l: PlanLine; canAct: boolean; onAnswer: (yes: boolean) => void }) {
  const p = l.plan, act = p.kind === 'chat' || p.kind === 'teamup' || p.kind === 'build';
  return (
    <div className={`sp-plan ${l.state}`}>
      <div className="sp-plan-h"><Icon name={act ? KIND_ICON[p.kind as Kind] : 'arrow'} size={15} /><b>{p.title}</b>{l.state === 'done' && <span className="sp-state">Done</span>}{l.state === 'no' && <span className="sp-state">Cancelled</span>}</div>
      <ol>{p.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {(l.state === 'ask' || l.state === 'busy') && (
        <div className="sp-plan-b">
          {act && !canAct ? <small>Viewers can look around but can’t start things.</small> : <>
            <button type="button" className="btn primary sm" disabled={l.state === 'busy'} onClick={() => onAnswer(true)}>{l.state === 'busy' ? <Spinner /> : <Icon name="check" size={14} />}{act ? 'OK, do it' : `Open ${p.label}`}</button>
            <button type="button" className="btn quiet sm" disabled={l.state === 'busy'} onClick={() => onAnswer(false)}>Cancel</button>
            {act && <small>You can undo it for a day.</small>}
          </>}
        </div>
      )}
    </div>
  );
}

function Log({ onGo }: { onGo: (to: string) => void }) {
  const toast = useToast();
  const [log, setLog] = useState<Entry[] | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => { get<{ log: Entry[] }>('/api/scout/log').then((r) => setLog(r.log), () => setLog([])); }, []);
  const undo = async (e: Entry) => {
    setAsking(null);
    try { const r = await post<{ entry: Entry }>(`/api/scout/log/${e.id}/undo`); setLog((l) => l && l.map((x) => (x.id === e.id ? r.entry : x))); toast({ kind: 'done', title: 'Undone' }); }
    catch (err) { toast({ kind: 'fail', title: message(err) }); }
  };
  if (!log) return <div className="sp-log-empty"><Spinner /> Loading…</div>;
  if (!log.length) return <div className="sp-log-empty"><p>Nothing yet. When I do something for you, it shows here, and you can undo it for a day.</p></div>;
  return (
    <ul className="sp-log" aria-label="What Scout did">
      {log.map((e) => (
        <li key={e.id} className={e.undone ? 'undone' : ''}>
          <span className="sp-log-i"><Icon name={KIND_ICON[e.kind]} size={15} /></span>
          <div className="sp-log-t"><span>{e.label}</span><small>{ago(e.at)}{e.undone ? ' · undone' : ''}</small></div>
          <div className="sp-log-a">
            {!e.undone && <button type="button" className="btn quiet sm" onClick={() => onGo(e.link)}>Open</button>}
            {e.canUndo && asking !== e.id && <button type="button" className="btn ghost sm" onClick={() => setAsking(e.id)}>Undo</button>}
          </div>
          {asking === e.id && (
            <div className="sp-confirm" role="group" aria-label="Undo this?">
              <p>This removes the {KIND_WORD[e.kind]} Scout made, with anything added to it since.</p>
              <button type="button" className="btn danger sm" autoFocus onClick={() => void undo(e)}>Undo it</button>
              <button type="button" className="btn quiet sm" onClick={() => setAsking(null)}>Keep it</button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
