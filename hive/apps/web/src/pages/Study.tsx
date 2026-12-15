import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { del, get, message, patch } from '../api';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { HexLoad, useToast, When } from '../ui/kit';
import '../styles/study.css';

type Topic = { id: string; topic: string; step: number; of: number; chatId: string; chatTitle: string; at: number; done?: boolean };
const IDEAS = ['How compound interest works', 'Photosynthesis', 'Big-O notation', 'The French Revolution', 'SQL joins', 'Supply and demand'];

/** Study: every topic you're learning with Scout, how far you got, and a quick way to start a new one. */
export function Study() {
  const toast = useToast();
  const nav = useNavigate();
  const [list, setList] = useState<Topic[] | null>(null);
  const [want, setWant] = useState('');
  const [show, setShow] = useState<'going' | 'done'>('going');
  useEffect(() => { get<{ topics: Topic[] }>('/api/study').then((r) => setList(r.topics), (e) => toast({ kind: 'fail', title: message(e) })); }, [toast]);
  const start = (t: string) => { if (t.trim().length >= 2) nav(`/?study=1&ask=${encodeURIComponent(`Teach me ${t.trim()}`)}`); };
  const going = list?.filter((t) => !t.done) ?? [];
  const done = list?.filter((t) => t.done) ?? [];
  const shown = show === 'going' ? going : done;
  const act = async (fn: () => Promise<{ topics: Topic[] }>) => { try { setList((await fn()).topics); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };

  return (
    <div className="study-page">
      <div className="page-h"><div><h1>Study</h1><p className="lede">Learn anything one step at a time. Scout explains, asks you a question, and keeps your place. Add a PDF, a Word file or a link to study it.</p></div></div>

      <form className="card pad st-start" onSubmit={(e) => { e.preventDefault(); start(want); }}>
        <span className="st-ico" aria-hidden="true"><Icon name="study" size={22} /></span>
        <div className="st-ask">
          <label htmlFor="st-want"><b>What do you want to learn?</b></label>
          <div className="st-row">
            <input id="st-want" className="input" value={want} onChange={(e) => setWant(e.target.value)} maxLength={200} placeholder="A topic, a chapter, an exam…" />
            <button className="btn primary" disabled={want.trim().length < 2}>Start<Icon name="arrow" /></button>
          </div>
          <div className="st-ideas">{IDEAS.map((i) => <button key={i} type="button" className="ce-start sm" onClick={() => start(i)}>{i}</button>)}</div>
        </div>
      </form>

      {!list ? <HexLoad label="Loading your topics" rows={3} /> : list.length === 0 ? (
        <div className="card pad empty-ring"><RestingBee size={96} /><b>No topics yet</b><p>Pick one above, or turn on Study in any chat.</p></div>
      ) : (
        <section className="stack16">
          <div className="row-between">
            <div className="seg" role="group" aria-label="Show">
              <button className={show === 'going' ? 'on' : undefined} aria-pressed={show === 'going'} onClick={() => setShow('going')}>Learning ({going.length})</button>
              <button className={show === 'done' ? 'on' : undefined} aria-pressed={show === 'done'} onClick={() => setShow('done')}>Finished ({done.length})</button>
            </div>
          </div>
          {shown.length === 0 ? <p className="faint">{show === 'going' ? 'Nothing in progress. Start a topic above.' : 'Nothing finished yet. Keep going!'}</p> : (
            <ul className="st-grid">
              {shown.map((t) => {
                const pct = Math.round((t.step / t.of) * 100);
                return (
                  <li key={t.id} className={`card st-card${t.done ? ' done' : ''}`}>
                    <Link to={`/c/${t.chatId}`} className="st-main">
                      <span className="st-ring" style={{ '--p': pct } as React.CSSProperties} aria-hidden="true"><b>{t.done ? <Icon name="check" size={16} /> : `${pct}%`}</b></span>
                      <span className="st-txt">
                        <b>{t.topic}</b>
                        <small>{t.done ? 'Finished' : `Step ${t.step} of ${t.of}`} · <When ms={t.at} /></small>
                        <span className="st-bar" aria-hidden="true">{Array.from({ length: t.of }, (_, i) => <i key={i} className={i < t.step ? 'on' : ''} />)}</span>
                      </span>
                    </Link>
                    <div className="st-acts">
                      <Link className="btn ghost sm" to={`/c/${t.chatId}`}>{t.done ? 'Review' : 'Continue'}</Link>
                      <button className="btn quiet sm" onClick={() => void act(() => patch(`/api/study/${t.id}`, { done: !t.done }))}>{t.done ? 'Not finished' : 'Mark finished'}</button>
                      <button className="btn quiet icon-only sm" aria-label={`Remove ${t.topic}`} onClick={() => void act(() => del(`/api/study/${t.id}`))}><Icon name="trash" size={14} /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
