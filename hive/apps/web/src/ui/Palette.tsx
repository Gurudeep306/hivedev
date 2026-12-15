import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { get, message, post } from '../api';
import { Icon } from './icons';
import { Spinner } from './kit';

type Hit = { kind: string; title: string; sub: string; href: string };
type Project = { id: string; name: string; repo: string; myFolder: { online: boolean } | null };
type Item = { key: string; icon: string; title: string; sub?: string; go: () => void };

const KIND_ICON: Record<string, string> = { project: 'folder', work: 'arrow', run: 'runs', decision: 'check', dossier: 'info', playbook: 'refresh', inbox: 'inbox' };
const COMMANDS: [string, string, string][] = [
  ['New Work Order', 'plus', '/work/new'], ['Open Inbox', 'inbox', '/inbox'], ['Runs', 'runs', '/runs'], ['Projects', 'folder', '/projects'],
  ['Playbooks', 'refresh', '/playbooks'], ['New Playbook', 'plus', '/playbooks/new'], ['Fuel', 'fuel', '/fuel'], ['Agents', 'agents', '/agents'],
  ['Your AIs', 'key', '/keyring'], ['Extensions', 'wand', '/extensions'], ['Bridges', 'plug', '/bridges'], ['Notifications', 'info', '/settings/notifications'], ['Settings', 'gear', '/settings'],
];

/** ⌘K: jump anywhere, find anything you can see, or ask a project's Master about its code (read-only). */
export function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [sel, setSel] = useState(0);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [ask, setAsk] = useState<{ q: string; busy: boolean; answer?: string; by?: string; err?: string }>();

  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) {
      d.showModal(); setQ(''); setHits([]); setSel(0); setAsk(undefined);
      setTimeout(() => input.current?.focus(), 0);
      get<{ projects: Project[] }>('/api/projects').then((r) => {
        setProjects(r.projects);
        const here = /^\/projects\/([^/?]+)/.exec(loc.pathname)?.[1];
        setProjectId((cur) => (here && r.projects.some((p) => p.id === here) ? here : cur && r.projects.some((p) => p.id === cur) ? cur : r.projects.find((p) => p.myFolder)?.id ?? r.projects[0]?.id ?? ''));
      }, () => setProjects([]));
    }
    if (!open) { if (d.open) d.close(); setQ(''); setHits([]); setSel(0); setAsk(undefined); }
  }, [open, loc.pathname]);

  useEffect(() => {
    const term = q.trim();
    if (!open || !term) { setHits([]); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(() => {
      get<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent(term)}`).then((r) => setHits(r.hits), () => setHits([])).finally(() => setSearching(false));
    }, 150);
    return () => clearTimeout(t);
  }, [q, open]);

  const go = (href: string) => { onClose(); nav(href); };
  const project = projects.find((p) => p.id === projectId);
  const runAsk = async (question: string) => {
    if (!projectId) return;
    setAsk({ q: question, busy: true });
    try { const r = await post<{ answer: string; by: string }>('/api/ask', { projectId, question }); setAsk({ q: question, busy: false, answer: r.answer, by: r.by }); }
    catch (e) { setAsk({ q: question, busy: false, err: message(e) }); }
  };

  const items = useMemo<Item[]>(() => {
    const term = q.trim().toLowerCase();
    const cmds = COMMANDS.filter(([t]) => !term || t.toLowerCase().includes(term)).slice(0, term ? 4 : 12)
      .map(([t, icon, href]) => ({ key: `c:${href}`, icon, title: t, sub: 'Go to', go: () => go(href) }));
    const found = hits.map((h, i) => ({ key: `h:${i}`, icon: KIND_ICON[h.kind] ?? 'search', title: h.title, sub: h.sub, go: () => go(h.href) }));
    const asking = term.length >= 3 && project ? [{ key: 'ask', icon: 'agents', title: `Ask about ${project.name}: “${q.trim()}”`, sub: 'Read-only: the Master reads your clone and changes nothing', go: () => void runAsk(q.trim()) }] : [];
    return [...found, ...cmds, ...asking];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, hits, project]);

  useEffect(() => { setSel((s) => Math.min(s, Math.max(0, items.length - 1))); }, [items.length]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => (s + 1) % Math.max(1, items.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => (s - 1 + items.length) % Math.max(1, items.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.go(); }
  };
  useEffect(() => { document.getElementById(`pal-${sel}`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  return (
    <dialog ref={ref} className="modal palette" onClose={onClose} aria-label="Search or ask" onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="pal-in">
        <Icon name="search" />
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); setAsk(undefined); }} onKeyDown={onKey} placeholder="Search, jump, or ask about the code…"
          role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant={items[sel] ? `pal-${sel}` : undefined} aria-label="Search or ask" />
        {searching && <Spinner />}
        <kbd>Esc</kbd>
      </div>
      {ask ? (
        <div className="pal-answer" aria-live="polite">
          <p className="faint" style={{ margin: 0 }}>{project?.name}: {ask.q}</p>
          {ask.busy ? <p className="row gap8 center-y"><Spinner /> The Master is reading the code…</p>
            : ask.err ? <p className="err-text">{ask.err}</p>
            : <><div className="pal-text">{ask.answer}</div><small className="faint">Answered by {ask.by}, read-only. Recorded in Fuel.</small></>}
          <div className="row gap8"><button className="btn ghost sm" onClick={() => { setAsk(undefined); input.current?.focus(); }}>Back</button></div>
        </div>
      ) : (
        <>
          <ul id="pal-list" role="listbox" className="pal-list">
            {items.map((it, i) => (
              <li key={it.key} id={`pal-${i}`} role="option" aria-selected={i === sel} className={i === sel ? 'on' : undefined} onMouseMove={() => setSel(i)} onClick={it.go}>
                <Icon name={it.icon} /><div className="grow"><b>{it.title}</b>{it.sub && <small>{it.sub}</small>}</div>{i === sel && <kbd>↵</kbd>}
              </li>
            ))}
            {!items.length && <li className="faint pal-empty">Nothing matches “{q.trim()}”.</li>}
          </ul>
          <div className="pal-foot">
            {projects.length > 1 && <>
              <label htmlFor="pal-proj" className="faint">Ask about</label>
              <select id="pal-proj" className="input sm" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.myFolder ? '' : ' (no clone)'}</option>)}
              </select>
            </>}
            <span className="grow" />
            <span className="pal-keys"><kbd>↑</kbd><kbd>↓</kbd> move</span><span className="pal-keys"><kbd>↵</kbd> open</span><span className="pal-keys"><kbd>Esc</kbd> close</span><span className="pal-keys"><kbd>?</kbd> all shortcuts</span>
          </div>
        </>
      )}
    </dialog>
  );
}
