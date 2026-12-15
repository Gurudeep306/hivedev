import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { BeeShape } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { Markdown } from './Markdown';

/* The chat's tricks: every AI at once as vote cards, a second opinion on facts, code and maths,
   the swarm (a live comb, one cell per part, bees flying between them) and the free-limit radar meter. */

export type Cand = { source: string; model: string; text: string; ok: boolean; done?: boolean; note?: string };
export type Check = { source: string; agree: boolean; note?: string };
export type Task = { title: string; source?: string; state: 'wait' | 'work' | 'done' | 'fail' };

const short = (name: string) => name.split(' · ')[0]!;

/** One card per AI. Before you pick, every card has "Pick this"; after, the winner is marked. */
export function VoteCards({ cands, picked, onPick, live }: { cands: Cand[]; picked?: number; onPick?: (i: number) => void; live?: boolean }) {
  const [wide, setWide] = useState<number | null>(null);
  return (
    <div className="votes" role="list" aria-label="Answers from each AI">
      {cands.map((c, i) => {
        const won = picked === i;
        return (
          <div key={i} role="listitem" className={`vote${won ? ' won' : ''}${picked != null && !won ? ' lost' : ''}${!c.ok && (c.done || !live) ? ' failed' : ''}${wide === i ? ' open' : ''}`}>
            <header>
              <span className="v-by">{short(c.source)}</span>
              {won && <span className="v-won"><Icon name="check" size={12} />Picked</span>}
              {live && !c.done && <span className="v-dots" aria-label="Writing"><i /><i /><i /></span>}
            </header>
            <div className="v-body">{c.text ? <Markdown text={c.text.replace(/<remember>[\s\S]*?(<\/remember>|$)/gi, '')} /> : !c.done ? <p className="faint">Thinking…</p> : <p className="faint">{c.note ?? 'No answer.'}</p>}</div>
            <footer>
              {c.text.length > 360 && <button className="btn quiet sm" onClick={() => setWide(wide === i ? null : i)}>{wide === i ? 'Show less' : 'Read all'}</button>}
              <span className="grow" />
              {onPick && c.ok && !live && !won && <button className="btn ghost sm" onClick={() => onPick(i)}>Pick this</button>}
            </footer>
          </div>
        );
      })}
    </div>
  );
}

/** "Checked by Gemini: agrees", or the correction when it doesn't. */
export function CheckNote({ check, checking }: { check?: Check | null; checking?: string }) {
  const [open, setOpen] = useState(false);
  if (checking && !check) return <p className="check-note busy" role="status"><span className="v-dots"><i /><i /><i /></span>Second opinion from {short(checking)}…</p>;
  if (!check) return null;
  if (check.agree) return <p className="check-note ok"><Icon name="check" size={12} />{short(check.source)} checked this and agrees.</p>;
  return (
    <div className="check-note warn">
      <button className="cn-head" aria-expanded={open} onClick={() => setOpen((x) => !x)}><span className="cn-tri" aria-hidden="true" />{short(check.source)} disagrees{check.note ? '. See why' : ''}<Icon name="down" size={12} /></button>
      {open && check.note && <p>{check.note}</p>}
    </div>
  );
}

const hex = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 180) * (60 * i - 90); return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');

/** The swarm, live: one comb cell per part. Working cells glow and a bee flies to each; finished ones fill with honey. */
export function SwarmHive({ tasks, done }: { tasks: Task[]; done?: boolean }) {
  const r = 26, w = Math.sqrt(3) * r;
  // Cells in a little cluster: a row of up to 3, the rest offset beneath, like real comb.
  const pos = tasks.map((_, i) => ({ x: (i % 3) * w + (Math.floor(i / 3) % 2 ? w / 2 : 0), y: Math.floor(i / 3) * r * 1.5 }));
  const minX = Math.min(...pos.map((p) => p.x)) - r - 4, maxX = Math.max(...pos.map((p) => p.x)) + r + 4;
  const maxY = Math.max(...pos.map((p) => p.y)) + r + 4;
  const finished = tasks.filter((t) => t.state === 'done').length;
  return (
    <div className={`swarm${done ? ' settled' : ''}`}>
      <svg className="sw-comb" viewBox={`${minX} ${-r - 22} ${maxX - minX} ${maxY + r + 22}`} role="img" aria-label={`${finished} of ${tasks.length} parts written`}>
        {pos.map((p, i) => (
          <g key={i} className={`sw-cell s-${tasks[i]!.state}`}>
            <polygon points={hex(p.x, p.y, r)} className="sw-wall" />
            <polygon points={hex(p.x, p.y, r - 5)} className="sw-honey" />
            <text x={p.x} y={p.y + 4} textAnchor="middle" className="sw-n">{i + 1}</text>
          </g>
        ))}
        {!done && tasks.map((t, i) => t.state === 'work' && (
          <g key={`b${i}`} className="sw-bee" style={{ ['--x' as string]: `${pos[i]!.x}px`, ['--y' as string]: `${pos[i]!.y - r - 6}px`, animationDelay: `${i * -0.7}s` }}>
            <g className="sw-bob"><BeeShape s={1.25} /></g>
          </g>
        ))}
      </svg>
      <ol className="sw-list">
        {tasks.map((t, i) => (
          <li key={i} className={`s-${t.state}`}>
            <span className="sw-i">{i + 1}</span>
            <span className="sw-t">{t.title}</span>
            <span className="sw-s">{t.state === 'done' ? short(t.source ?? '') : t.state === 'work' ? `${short(t.source ?? '')} writing…` : t.state === 'fail' ? 'Didn’t finish' : 'Waiting'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export type RadarSource = { id: string; name: string; model: string; free: boolean; house: boolean; order: number; left: number | null; meter: { label: string; used: number; limit: number | null; unit: string; resetsAt: number | null; exact: boolean; runsOutAt: number | null } | null; today: { requests: number; failed: number } | null };
export type Radar = { sources: RadarSource[]; next: string | null };

/** Refetches when `tick` changes (after each answer). */
export function useRadar(tick: unknown) {
  const [r, setR] = useState<Radar | null>(null);
  useEffect(() => { let on = true; get<Radar>('/api/chat/radar').then((x) => on && setR(x), () => undefined); return () => { on = false; }; }, [tick]);
  return r;
}

/** A small ring by the AI picker: how much the AI that answers next has left. Opens the radar page. */
export function RadarMeter({ radar, source }: { radar: Radar | null; source: string }) {
  if (!radar?.sources.length) return null;
  const s = source === 'auto' ? radar.sources.find((x) => x.id === radar.next) : radar.sources.find((x) => x.id === source);
  if (!s) return null;
  const left = s.left, pct = left ?? 100, C = 2 * Math.PI * 7;
  const label = left == null ? `${short(s.name)} answers next. No limit reading yet.` : `${short(s.name)} answers next, ${s.meter?.exact ? '' : '~'}${left}% of its free limit left.`;
  return (
    <Link to="/radar" className={`radar-meter${left != null && left <= 15 ? ' low' : ''}`} title={label} aria-label={`${label} Open the free-limit radar`}>
      {left == null ? <Icon name="radar" size={16} /> : (
        <>
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
            <circle cx="9" cy="9" r="7" className="rm-track" />
            <circle cx="9" cy="9" r="7" className="rm-fill" strokeDasharray={`${(pct / 100) * C} ${C}`} transform="rotate(-90 9 9)" />
          </svg>
          <span>{`${s.meter?.exact ? '' : '~'}${left}%`}</span>
        </>
      )}
    </Link>
  );
}
