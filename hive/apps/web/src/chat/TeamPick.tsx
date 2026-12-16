import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get } from '../api';
import { Icon } from '../ui/icons';
import { Logo } from '../ui/Logo';
import '../styles/teamup.css';

export type Role = 'writer' | 'judge' | 'editor';
export type Member = { id: string; role: Role; focus?: string };
type Src = { id: string; name: string; model: string; house?: boolean; plan?: string };

const MAX_WRITERS = 4;
const ROLES: { k: Role; label: string; hint: string }[] = [
  { k: 'writer', label: 'Write', hint: 'Writes every part' },
  { k: 'judge', label: 'Judge', hint: 'Picks the best answer for each part' },
  { k: 'editor', label: 'Edit', hint: 'Plans the parts and merges the picks' },
];

/** Pick the team for a Team up: who writes (and with what angle), who judges, who merges. Empty = Hive picks. */
export default function TeamPick({ value, onChange, onDone }: { value: Member[]; onChange: (m: Member[]) => void; onDone: () => void }) {
  const [srcs, setSrcs] = useState<Src[] | null>(null);
  useEffect(() => { void get<{ sources: Src[] }>('/api/chat/sources').then((r) => setSrcs(r.sources), () => setSrcs([])); }, []);
  // The menu grows once your AIs load: keep it on screen.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const m = root.current?.parentElement;
    if (!m) return;
    m.style.translate = '';
    const r = m.getBoundingClientRect(), w = document.documentElement.clientWidth;
    if (r.right > w - 8) m.style.translate = `${Math.max(8 - r.left, w - 8 - r.right)}px 0`;
    else if (r.left < 8) m.style.translate = `${8 - r.left}px 0`;
  }, [srcs]);
  // Members whose AI isn't connected any more are dropped from the list you see (and from what's sent).
  const known = srcs ? value.filter((m) => srcs.some((s) => s.id === m.id)) : value;
  const roleOf = (id: string) => known.find((m) => m.id === id);
  const writers = known.filter((m) => m.role === 'writer').length;
  const set = (id: string, role: Role | null) => {
    let next = known.filter((m) => m.id !== id);
    if (role && role !== 'writer') next = next.filter((m) => m.role !== role);
    if (role) next.push({ id, role, focus: role === 'writer' ? roleOf(id)?.focus : undefined });
    onChange(next);
  };
  const focus = (id: string, f: string) => onChange(known.map((m) => (m.id === id ? { ...m, focus: f.slice(0, 80) } : m)));

  return (
    <div ref={root} className="tp" role="dialog" aria-label="Pick the team">
      <div className="tp-head">
        <b>Pick the team</b>
        <small className="faint">{known.length ? `${writers} ${writers === 1 ? 'writer' : 'writers'}${known.some((m) => m.role === 'judge') ? ' · your judge' : ''}${known.some((m) => m.role === 'editor') ? ' · your editor' : ''}` : 'Hive picks the best AIs for each ask'}</small>
      </div>
      {!srcs && <p className="tp-empty faint">Loading your AIs…</p>}
      {srcs && !srcs.length && <p className="tp-empty faint">No AI is connected yet. Add a free key in Your AIs.</p>}
      {srcs && srcs.length > 0 && (
        <ul className="tp-list">
          {srcs.map((s) => {
            const m = roleOf(s.id);
            return (
              <li key={s.id} className={m ? `on ${m.role}` : ''}>
                <div className="tp-row">
                  <Logo of={s.house ? 'house' : [s.model, s.name]} size={26} />
                  <span className="tp-who"><b>{s.name}</b><small className="faint mono">{s.model}</small></span>
                  <span className="tp-roles" role="radiogroup" aria-label={`${s.name}’s role`}>
                    {ROLES.map((r) => {
                      const full = r.k === 'writer' && m?.role !== 'writer' && writers >= MAX_WRITERS;
                      return (
                        <button key={r.k} type="button" role="radio" aria-checked={m?.role === r.k} disabled={full} title={full ? `Up to ${MAX_WRITERS} writers` : r.hint} onClick={() => set(s.id, m?.role === r.k ? null : r.k)}>{r.label}</button>
                      );
                    })}
                  </span>
                </div>
                {m?.role === 'writer' && (
                  <input className="input tp-focus" value={m.focus ?? ''} maxLength={80} placeholder="Angle (optional), e.g. Be the skeptic" aria-label={`${s.name}’s angle`} onChange={(e) => focus(s.id, e.target.value)} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="tp-foot">
        <small className="faint">{known.length && !writers ? 'No writers: Hive picks them, your judge and editor still work.' : 'The judge and editor default to the best-scored AI.'}</small>
        <span className="grow" />
        {known.length > 0 && <button type="button" className="btn quiet sm" onClick={() => onChange([])}><Icon name="refresh" size={14} />Hive picks</button>}
        <button type="button" className="btn primary sm" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
