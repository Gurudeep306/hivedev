import { useCallback, useEffect, useState } from 'react';
import { del, get, post } from '../api';
import { Icon } from '../ui/icons';
import { Dialog, Field, Spinner, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import { Markdown } from './Markdown';
import '../styles/panel.css';
import '../styles/teamup.css';

export type TeamCand = { source: string; model: string; text?: string; ok?: boolean; note?: string; ms?: number };
export type TeamPart = { title: string; state: 'wait' | 'work' | 'vote' | 'done' | 'fail'; cands: TeamCand[]; pick?: number; by?: 'judge' | 'you' | 'only'; judge?: { source: string; model: string; why: string } };
export type TeamUp = { id: string; chatId: string; ask: string; how: 'all' | 'step'; state: 'planning' | 'plan' | 'running' | 'review' | 'merging' | 'done' | 'failed' | 'stopped'; parts: TeamPart[]; merge: { source: string; model: string } | null; note: string | null; createdAt: number; finishedAt: number | null };
type Recipe = { id: string; name: string; parts: string[] };

const BUSY = new Set(['planning', 'running', 'merging']);
export const STATE_LABEL: Record<TeamUp['state'], string> = {
  planning: 'Planning', plan: 'Check the plan', running: 'Writing', review: 'Your picks', merging: 'Merging', done: 'Done', failed: 'Stopped', stopped: 'Stopped',
};
const logoOf = (c: { source: string; model: string }) => (c.source === 'Hive free' ? 'house' : [c.model, c.source]);
const secs = (ms?: number) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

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
      if (!stop && x && BUSY.has(x.state)) timer = window.setTimeout(tick, 1200);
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
      if (BUSY.has(r.teamup.state)) setTimeout(() => { void (async function poll() { const x = await load().catch(() => null); if (x && BUSY.has(x.state)) setTimeout(poll, 1200); })(); }, 600);
    } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); } finally { setBusy(false); }
  };
  const saveRecipe = (parts: string[]) => { setRname(t?.ask.replace(/\s+/g, ' ').slice(0, 40) ?? ''); setNaming(parts); };
  const keepRecipe = async () => {
    if (!naming || !rname.trim()) return;
    try { await post('/api/teamups/recipes', { name: rname.trim(), parts: naming }); setNaming(null); toast({ kind: 'done', title: 'Recipe saved', body: 'Pick it from the plan next time you Team up.' }); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  };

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
            <p className="tu-sum faint">{t.parts.length} {t.parts.length === 1 ? 'part' : 'parts'} · {models} {models === 1 ? 'AI' : 'AIs'} voting · a judge picks the best of each{t.state === 'review' ? ' · change any pick, then merge' : ''}</p>
            <ol className="tu-lanes">
              {t.parts.map((p, i) => (
                <li key={i} className={`tu-lane ${p.state}`}>
                  <div className="tu-lane-h">
                    <span className="tu-n">{i + 1}</span>
                    <b>{p.title}</b>
                    <span className={`tu-pstate ${p.state}`}>{p.state === 'wait' ? 'Waiting' : p.state === 'work' ? 'Writing' : p.state === 'vote' ? 'Judging' : p.state === 'done' ? 'Picked' : 'No answer'}</span>
                  </div>
                  <ul className="tu-cands">
                    {p.cands.map((c, k) => {
                      const key = `${i}:${k}`, picked = p.pick === k, writing = p.state === 'work' && !c.ok && !c.note;
                      return (
                        <li key={k} className={`${picked ? 'picked' : ''}${c.note ? ' out' : ''}`}>
                          <div className="tu-c-h">
                            <Logo of={logoOf(c)} badge={c.source === 'Hive free' ? null : c.source} size={24} working={writing} />
                            <span className="tu-c-who"><b>{c.source}</b><small className="faint mono">{c.model}{c.ms ? ` · ${secs(c.ms)}` : ''}</small></span>
                            {picked && <span className="tag ok tu-pick"><Icon name="check" size={12} />{p.by === 'you' ? 'Your pick' : p.by === 'only' ? 'Only answer' : 'Judge’s pick'}</span>}
                            {c.ok && !picked && ['review', 'done'].includes(t.state) && <button className="btn ghost sm" disabled={busy} onClick={() => void act('pick', { part: i, cand: k })}>Pick this</button>}
                            {c.ok && <button className="btn quiet icon-only sm" aria-expanded={open === key} aria-label={`${open === key ? 'Hide' : 'Read'} ${c.source}’s answer`} onClick={() => setOpen(open === key ? null : key)}><Icon name={open === key ? 'up' : 'down'} size={14} /></button>}
                          </div>
                          {c.note && <small className="tu-c-note">{c.note}</small>}
                          {c.ok && c.text && (open === key ? <Markdown text={c.text} className="md tu-c-text" /> : <p className="tu-c-peek">{c.text.replace(/[#*_`>|-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 180)}…</p>)}
                        </li>
                      );
                    })}
                    {!p.cands.length && <li className="tu-c-wait faint">Waiting for a free AI…</li>}
                  </ul>
                  {p.judge && <p className="tu-judge"><Logo of={p.judge.source === 'Hive' ? 'house' : logoOf(p.judge)} size={18} /><span><b>Judge {p.judge.source}:</b> {p.judge.why || 'picked the best answer.'}</span></p>}
                  {t.state === 'review' && <button className="btn quiet sm tu-retry" disabled={busy} onClick={() => void act('retry', { part: i })}><Icon name="refresh" size={14} />Write this part again</button>}
                </li>
              ))}
              <li className={`tu-lane tu-merge ${t.state}`}>
                <div className="tu-lane-h">
                  <span className="tu-n"><Icon name="hex" size={12} /></span>
                  <b>{t.parts.length === 1 ? 'The answer' : 'Merge'}</b>
                  <span className={`tu-pstate ${t.state === 'done' ? 'done' : t.state === 'merging' ? 'work' : 'wait'}`}>{t.state === 'done' ? 'Done' : t.state === 'merging' ? 'Merging' : 'Next'}</span>
                </div>
                {t.state === 'merging' && <p className="tu-merge-line"><Logo of="house" size={24} working /><span>Putting the picked parts together into one answer…</span></p>}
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
