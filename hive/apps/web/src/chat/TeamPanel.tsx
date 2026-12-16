import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { del, get, post } from '../api';
import { Icon } from '../ui/icons';
import { Dialog, Field, Spinner, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import { Markdown } from './Markdown';
import '../styles/panel.css';
import '../styles/teamup.css';

export type TeamCand = { source: string; model: string; text?: string; ok?: boolean; note?: string; ms?: number; role?: string; at?: number };
export type TeamPart = { title: string; state: 'wait' | 'work' | 'vote' | 'done' | 'fail'; cands: TeamCand[]; pick?: number; by?: 'judge' | 'you' | 'only'; judge?: { source: string; model: string; why: string; missed?: string } };
export type TeamUp = { id: string; chatId: string; ask: string; how: 'all' | 'step'; state: 'planning' | 'plan' | 'running' | 'review' | 'merging' | 'done' | 'failed' | 'stopped'; parts: TeamPart[]; merge: { source: string; model: string; text?: string } | null; team?: { id: string; role: 'writer' | 'judge' | 'editor'; focus?: string }[] | null; note: string | null; createdAt: number; finishedAt: number | null };
type Recipe = { id: string; name: string; parts: string[] };

const BUSY = new Set(['planning', 'running', 'merging']);
export const STATE_LABEL: Record<TeamUp['state'], string> = {
  planning: 'Planning', plan: 'Check the plan', running: 'Writing', review: 'Your picks', merging: 'Merging', done: 'Done', failed: 'Stopped', stopped: 'Stopped',
};
const logoOf = (c: { source: string; model: string }) => (c.source === 'Hive free' ? 'house' : [c.model, c.source]);
const secs = (ms?: number) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const words = (t?: string) => (t ? t.trim().split(/\s+/).filter(Boolean).length : 0);
const plain = (t: string) => t.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[#*_`>|]+/g, ' ').replace(/[ \t]+/g, ' ');

/** The newest words a model is writing, pinned to the bottom like a live feed. */
function Feed({ text, live }: { text: string; live: boolean }) {
  const el = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { if (el.current && live) el.current.scrollTop = el.current.scrollHeight; }, [text, live]);
  return <p ref={el} className={`tu-feed${live ? ' live' : ''}`}>{plain(live ? text.slice(-900) : text.slice(0, 400))}{live && <span className="tu-caret" aria-hidden="true" />}</p>;
}

/** Ticks once a second while something is running, so the timers on the board move. */
function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [on]);
  return now;
}

const STAGES = [
  { k: 'plan', label: 'Plan', icon: 'layers' },
  { k: 'write', label: 'Write', icon: 'edit' },
  { k: 'judge', label: 'Judge', icon: 'eye' },
  { k: 'merge', label: 'Merge', icon: 'hex' },
] as const;
/** Where the job is: each stage is done, live (now), waiting for you, or next. */
function stageOf(t: TeamUp, k: (typeof STAGES)[number]['k']): 'done' | 'live' | 'you' | 'next' | 'off' {
  const writing = t.parts.some((p) => p.state === 'work'), voting = t.parts.some((p) => p.state === 'vote');
  const order = { planning: 0, plan: 0, running: 1, review: 2, merging: 3, done: 4, failed: -1, stopped: -1 }[t.state];
  const i = STAGES.findIndex((s) => s.k === k);
  if (order < 0) return t.parts.some((p) => p.state === 'done') && i <= 2 ? 'done' : 'off';
  if (t.state === 'plan' && k === 'plan') return 'you';
  if (t.state === 'review' && k === 'judge') return 'you';
  if (t.state === 'running') return k === 'plan' ? 'done' : k === 'write' ? (writing ? 'live' : 'done') : k === 'judge' ? (voting ? 'live' : t.parts.some((p) => p.state === 'done') ? 'live' : 'next') : 'next';
  return i < order ? 'done' : i === order ? (t.state === 'done' ? 'done' : 'live') : 'next';
}

/** Team up, beside the chat: one lane per part with its votes, the judge's pick, and the merge. */
export default function TeamPanel({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [t, setT] = useState<TeamUp | null>(null);
  const [plan, setPlan] = useState<string[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [naming, setNaming] = useState<string[] | null>(null);
  const [rname, setRname] = useState('');

  const load = useCallback(async () => {
    const r = await get<{ teamup: TeamUp }>(`/api/teamups/${id}`);
    setT((old) => { if (old && old.state !== 'done' && r.teamup.state === 'done') onDone(); return r.teamup; });
    return r.teamup;
  }, [id, onDone]);

  useEffect(() => {
    let stop = false, timer = 0;
    const tick = async () => {
      const x = await load().catch(() => null);
      if (!stop && x && BUSY.has(x.state)) timer = window.setTimeout(tick, 700);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [load]);
  useEffect(() => { if (t?.state === 'plan' && !plan) setPlan(t.parts.map((p) => p.title)); if (t?.state !== 'plan') setPlan(null); }, [t?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (t?.state === 'plan') void get<{ recipes: Recipe[] }>('/api/teamups/recipes').then((r) => setRecipes(r.recipes), () => undefined); }, [t?.state]);

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    try {
      const r = await post<{ teamup: TeamUp }>(`/api/teamups/${id}/${path}`, body);
      setT(r.teamup);
      if (BUSY.has(r.teamup.state)) setTimeout(() => { void (async function poll() { const x = await load().catch(() => null); if (x && BUSY.has(x.state)) setTimeout(poll, 700); })(); }, 600);
    } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); } finally { setBusy(false); }
  };
  const saveRecipe = (parts: string[]) => { setRname(t?.ask.replace(/\s+/g, ' ').slice(0, 40) ?? ''); setNaming(parts); };
  const keepRecipe = async () => {
    if (!naming || !rname.trim()) return;
    try { await post('/api/teamups/recipes', { name: rname.trim(), parts: naming }); setNaming(null); toast({ kind: 'done', title: 'Recipe saved', body: 'Pick it from the plan next time you Team up.' }); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  };

  const now = useNow(!!t && BUSY.has(t.state));
  if (!t) return <aside className="art-panel team-panel" aria-busy="true"><div className="ap-writing"><Spinner />Loading the Team up…</div></aside>;
  const working = BUSY.has(t.state);
  const models = new Set(t.parts.flatMap((p) => p.cands.map((c) => c.source))).size;

  return (
    <aside className="art-panel team-panel" aria-label="Team up">
      <header className="ap-head">
        <div className="ap-title">
          <span className="ap-kind">Team up · {t.how === 'step' ? 'step by step' : 'run it all'}</span>
          <b title={t.ask}>{t.ask}</b>
        </div>
        <span className={`tu-state ${t.state}`}>{working && <i aria-hidden="true" />}{STATE_LABEL[t.state]}</span>
        {working && <button className="btn quiet sm" disabled={busy} onClick={() => void act('stop')}><Icon name="stop" size={14} />Stop</button>}
        <button className="btn quiet icon-only" aria-label="Close Team up" onClick={onClose}><Icon name="x" /></button>
      </header>
      <div className="ap-body tu-body">
        <ol className="tu-flow" aria-label="Where the Team up is">
          {STAGES.map((g) => { const st = stageOf(t, g.k); return (
            <li key={g.k} className={`tu-stage ${st}`} aria-current={st === 'live' || st === 'you' ? 'step' : undefined}>
              <span className="tu-stage-i"><Icon name={st === 'done' ? 'check' : g.icon} size={13} /></span>
              <span className="tu-stage-l">{g.label}<small>{st === 'you' ? 'Your turn' : st === 'live' ? 'Now' : st === 'done' ? 'Done' : ''}</small></span>
            </li>
          ); })}
        </ol>
        {t.state === 'planning' && <div className="tu-plan-wait"><Logo of="house" size={32} working /><div><b>Splitting the job into parts</b><small className="faint">The best-scored AI for this kind of ask writes the plan.</small></div></div>}

        {t.state === 'plan' && plan && (
          <section className="tu-plan">
            <h3>The plan</h3>
            <p className="faint">Each part is written by {t.parts.length ? 'up to 3' : 'several'} AIs at once, and a judge picks the best. Change the parts if you like.</p>
            <ol>
              {plan.map((p, i) => (
                <li key={i}>
                  <span className="tu-n">{i + 1}</span>
                  <input className="input" value={p} maxLength={140} aria-label={`Part ${i + 1}`} onChange={(e) => setPlan(plan.map((x, k) => (k === i ? e.target.value : x)))} />
                  <button className="btn quiet icon-only" aria-label={`Remove part ${i + 1}`} disabled={plan.length <= 1} onClick={() => setPlan(plan.filter((_, k) => k !== i))}><Icon name="trash" size={14} /></button>
                </li>
              ))}
            </ol>
            <div className="tu-acts">
              <button className="btn ghost sm" disabled={plan.length >= 6} onClick={() => setPlan([...plan, ''])}><Icon name="plus" size={14} />Add a part</button>
              {recipes.length > 0 && (
                <select className="input tu-recipe" aria-label="Use a recipe" value="" onChange={(e) => { const r = recipes.find((x) => x.id === e.target.value); if (r) setPlan(r.parts); }}>
                  <option value="">Use a recipe…</option>
                  {recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              )}
              <span className="grow" />
              <button className="btn quiet sm" disabled={plan.filter((x) => x.trim()).length < 2} onClick={() => saveRecipe(plan.filter((x) => x.trim()))}>Save as recipe</button>
              <button className="btn primary sm" disabled={busy || !plan.some((x) => x.trim())} onClick={() => void act('approve', { parts: plan.filter((x) => x.trim()) })}><Icon name="play" size={14} />Start</button>
            </div>
          </section>
        )}

        {!['planning', 'plan'].includes(t.state) && (
          <>
            <p className="tu-sum faint">{t.parts.length} {t.parts.length === 1 ? 'part' : 'parts'} · {models} {models === 1 ? 'AI' : 'AIs'} writing{t.team?.length ? ' · your team' : ' · Hive picked the team'} · a judge picks the best of each{t.state === 'review' ? ' · change any pick, then merge' : ''}</p>
            <ol className="tu-lanes">
              {t.parts.map((p, i) => (
                <li key={i} className={`tu-lane ${p.state}`}>
                  <div className="tu-lane-h">
                    <span className="tu-n">{i + 1}</span>
                    <b title={p.title}>{p.title}</b>
                    <span className={`tu-pstate ${p.state}`}>{p.state === 'wait' ? 'Waiting' : p.state === 'work' ? 'Writing' : p.state === 'vote' ? 'Judging' : p.state === 'done' ? 'Picked' : 'No answer'}</span>
                  </div>
                  <ul className="tu-cards">
                    {p.cands.map((c, k) => {
                      const key = `${i}:${k}`, picked = p.pick === k, writing = p.state === 'work' && !c.ok && !c.note;
                      const n = words(c.text);
                      return (
                        <li key={k} className={`tu-card${picked ? ' picked' : ''}${c.note ? ' out' : ''}${writing ? ' writing' : ''}${p.pick != null && !picked && c.ok ? ' lost' : ''}`}>
                          <div className="tu-c-h">
                            <Logo of={logoOf(c)} badge={c.source === 'Hive free' ? null : c.source} size={26} working={writing} />
                            <span className="tu-c-who"><b>{c.source}</b><small className="faint">{c.role ? <span className="tu-angle">{c.role}</span> : <span className="mono">{c.model}</span>}</small></span>
                            {picked && <span className="tag ok tu-pick"><Icon name="check" size={12} />{p.by === 'you' ? 'Your pick' : p.by === 'only' ? 'Only one' : 'Picked'}</span>}
                          </div>
                          {c.text ? (open === key && c.ok ? <Markdown text={c.text} className="md tu-c-text" /> : <Feed text={c.text} live={writing} />) : writing ? <p className="tu-feed wait"><span className="tu-dots" aria-hidden="true"><i /><i /><i /></span>Thinking about this part…</p> : null}
                          {c.note && <small className="tu-c-note">{c.note}</small>}
                          <div className="tu-c-foot">
                            <span className="faint mono">{writing ? `${c.at ? `${Math.max(0, Math.round((now - c.at) / 1000))} s · ` : ''}${n} words` : c.ok ? `${secs(c.ms)} · ${n} words` : c.note ? 'Out' : ''}</span>
                            <span className="grow" />
                            {c.ok && !picked && ['review', 'done'].includes(t.state) && <button className="btn ghost sm" disabled={busy} onClick={() => void act('pick', { part: i, cand: k })}>Pick this</button>}
                            {c.ok && <button className="btn quiet sm" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{open === key ? 'Less' : 'Read all'}</button>}
                          </div>
                        </li>
                      );
                    })}
                    {!p.cands.length && <li className="tu-c-wait faint">Waiting for a free AI…</li>}
                  </ul>
                  {(p.judge || p.state === 'vote') && (
                    <div className={`tu-hand${p.state === 'vote' ? ' live' : ''}`}>
                      <span className="tu-arrow" aria-hidden="true" />
                      {p.judge
                        ? <p className="tu-judge"><Logo of={p.judge.source === 'Hive' ? 'house' : logoOf(p.judge)} size={20} /><span><b>{p.judge.source} judged:</b> {p.judge.why || 'picked the best answer.'}{p.judge.missed && <small className="tu-missed">Your judge, {p.judge.missed}, didn’t give a clear pick, so {p.judge.source} judged.</small>}</span></p>
                        : <p className="tu-judge"><Logo of="house" size={20} working /><span>The judge is reading {p.cands.filter((c) => c.ok).length} answers…</span></p>}
                    </div>
                  )}
                  {t.state === 'review' && <button className="btn quiet sm tu-retry" disabled={busy} onClick={() => void act('retry', { part: i })}><Icon name="refresh" size={14} />Write this part again</button>}
                </li>
              ))}
              <li className="tu-handoff" aria-hidden="true"><span className="tu-arrow down" /></li>
              <li className={`tu-lane tu-merge ${t.state}`}>
                <div className="tu-lane-h">
                  <span className="tu-n"><Icon name="hex" size={12} /></span>
                  <b>{t.parts.length === 1 ? 'The answer' : 'Merge'}</b>
                  <span className={`tu-pstate ${t.state === 'done' ? 'done' : t.state === 'merging' ? 'work' : 'wait'}`}>{t.state === 'done' ? 'Done' : t.state === 'merging' ? 'Merging' : 'Next'}</span>
                </div>
                {t.state === 'merging' && (
                  <div className="tu-card writing tu-editor">
                    <div className="tu-c-h">
                      <Logo of={t.merge ? logoOf(t.merge) : 'house'} size={26} working />
                      <span className="tu-c-who"><b>{t.merge?.source ?? 'Editor'}</b><small className="faint">Editor · putting the picked parts together</small></span>
                    </div>
                    {t.merge?.text ? <Feed text={t.merge.text} live /> : <p className="tu-feed wait"><span className="tu-dots" aria-hidden="true"><i /><i /><i /></span>Reading the picked parts…</p>}
                  </div>
                )}
                {t.state === 'done' && t.merge && <p className="tu-merge-line"><Logo of={logoOf(t.merge)} size={24} /><span>{t.parts.length === 1 ? `${t.merge.source} wrote the picked answer.` : `${t.merge.source} merged the picks into one answer.`} It’s in the chat.</span></p>}
                {t.state === 'review' && (
                  <div className="tu-acts">
                    <button className="btn quiet sm" onClick={() => saveRecipe(t.parts.map((p) => p.title))} disabled={t.parts.length < 2}>Save as recipe</button>
                    <span className="grow" />
                    <button className="btn primary sm" disabled={busy || !t.parts.some((p) => p.state === 'done')} onClick={() => void act('approve')}><Icon name="check" size={14} />Merge the picks</button>
                  </div>
                )}
                {t.state === 'done' && t.parts.length > 1 && <div className="tu-acts"><button className="btn quiet sm" onClick={() => saveRecipe(t.parts.map((p) => p.title))}>Save the split as a recipe</button></div>}
              </li>
            </ol>
          </>
        )}
        {t.note && ['failed', 'stopped'].includes(t.state) && <p className="tu-note"><Icon name="info" size={14} />{t.note}</p>}
        {working && <p className="tu-away faint">You can leave this page. Team up keeps going, and your Inbox tells you when it’s done.</p>}
      </div>
      <Dialog open={!!naming} title="Save as a recipe" onClose={() => setNaming(null)} footer={<><button className="btn ghost" onClick={() => setNaming(null)}>Cancel</button><button className="btn primary" disabled={!rname.trim()} onClick={() => void keepRecipe()}>Save recipe</button></>}>
        <p>A recipe keeps this split ({naming?.length} parts), so the next Team up can skip planning.</p>
        <Field id="tu-rname" label="Name"><input id="tu-rname" className="input" value={rname} maxLength={80} onChange={(e) => setRname(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void keepRecipe(); }} autoFocus /></Field>
      </Dialog>
    </aside>
  );
}

/** Deletes a saved recipe (used on the Team ups page). */
export const dropRecipe = (rid: string) => del(`/api/teamups/recipes/${rid}`);
