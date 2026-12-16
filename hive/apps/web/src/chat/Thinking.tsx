import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/icons';

/** One real step Hive took for an answer, as the server recorded it. */
export type Step = { k: 'plan' | 'search' | 'read' | 'docs' | 'memory' | 'skill' | 'skip' | 'ask' | 'think' | 'check' | 'remember' | 'wake'; label: string; ms?: number };

const ICON: Record<Step['k'], string> = {
  plan: 'layers', search: 'search', read: 'doc', docs: 'library', memory: 'brain', skill: 'wand', skip: 'right', ask: 'chat', think: 'brain', check: 'check', remember: 'pin', wake: 'cloud',
};

export const secs = (ms: number) => (ms < 1000 ? `${Math.max(0.1, ms / 1000).toFixed(1)} s` : ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

/** A clock that counts up from `from` while `on`. */
function useClock(from: number | undefined, on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on || from === undefined) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [on, from]);
  return from === undefined ? 0 : Math.max(0, now - from);
}

/**
 * The AI's own reasoning and the real steps behind an answer, in one quiet card.
 * Only what the provider sent and what Hive did is shown: no made-up "thoughts".
 */
export function Thinking({ text, ms, steps, live, since, writing }: {
  text?: string; ms?: number; steps?: Step[];
  /** Still streaming. */
  live?: boolean;
  /** When the first thought arrived (live only). */
  since?: number;
  /** The answer has started, so the thinking is over. */
  writing?: boolean;
}) {
  const thinkingNow = !!live && !!text && !writing;
  const [open, setOpen] = useState<boolean | null>(null);
  const busy = !!live && !writing;
  const shown = open ?? busy;
  const clock = useClock(since, thinkingNow);
  const frozen = useRef<number | null>(null);
  if (live && writing && since !== undefined && frozen.current === null) frozen.current = Date.now() - since;
  const took = ms ?? (thinkingNow ? clock : frozen.current ?? undefined);
  const body = useRef<HTMLDivElement>(null);
  // While it thinks, follow the newest line.
  useEffect(() => { if (thinkingNow && shown && body.current) body.current.scrollTop = body.current.scrollHeight; }, [text, thinkingNow, shown]);
  const list = (steps ?? []).filter((s) => s.k !== 'think');
  if (!text && !list.length) return null;
  const total = list.reduce((n, s) => n + (s.ms ?? 0), 0);
  const title = text
    ? thinkingNow ? 'Thinking' : `Thought for ${secs(took ?? 0)}`
    : list.some((s) => s.k === 'search' || s.k === 'plan') ? (live ? 'Researching' : `Researched ${list.filter((s) => s.k === 'search').length > 1 ? `with ${list.filter((s) => s.k === 'search').length} searches` : 'the web'}`)
    : live ? 'Working' : 'How it was answered';
  return (
    <section className={`think${shown ? ' open' : ''}${busy ? ' live' : ''}`}>
      <button type="button" className="think-head" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        <span className="think-glyph" aria-hidden="true"><Icon name={text ? 'brain' : 'layers'} size={14} /></span>
        <span className="think-title">{title}</span>{thinkingNow && <span className="ts-ms">{secs(clock)}</span>}
        {list.length > 0 && <span className="think-meta">{list.length} {list.length === 1 ? 'step' : 'steps'}{total > 0 && !live ? ` · ${secs(total)}` : ''}</span>}
        <Icon name="down" size={12} />
      </button>
      {shown && (
        <div className="think-body">
          {list.length > 0 && (
            <ol className="think-steps">
              {list.map((s, i) => (
                <li key={i} className={`ts-${s.k}`}>
                  <span className="ts-dot" aria-hidden="true"><Icon name={ICON[s.k]} size={11} /></span>
                  <span className="ts-label">{s.label}</span>
                  {s.ms !== undefined && <span className="ts-ms">{secs(s.ms)}</span>}
                </li>
              ))}
            </ol>
          )}
          {text && (
            <div className="think-text" ref={body} tabIndex={0} aria-label="The AI’s reasoning">
              {text.trim()}
              {thinkingNow && <span className="think-caret" aria-hidden="true" />}
            </div>
          )}
          {text && <p className="msg-note">As the AI sent it. Reasoning can be wrong; the answer below is what counts.</p>}
        </div>
      )}
    </section>
  );
}
