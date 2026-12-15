import { RestingBee } from '../ui/Bees';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, del, message, patch, post } from '../api';
import { HoldButton } from '../ui/Hold';
import { Icon, St } from '../ui/icons';
import { ago, Banner, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { useLoad } from './Settings';
import type { Project } from './Projects';
import type { WOBody } from './WorkOrders';

type Var = { name: string; pattern?: string; values?: string[] };
type Schedule = { every: 'day' | 'weekdays' | 'week'; at: string; day?: number; tz: string };
export type Playbook = { id: string; projectId: string; userId: string; name: string; template: WOBody & { title: string }; variables: Var[]; schedule: Schedule | null; scheduleVars: Record<string, string> | null;
  hash: string; signedAt: number | null; nextRunAt: number | null; lastRunId: string | null; enabled: boolean; createdAt: number; uses: string[]; mine: boolean };

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const when = (s: Schedule) => `${s.every === 'day' ? 'Every day' : s.every === 'weekdays' ? 'Weekdays' : `Every ${DAYS[s.day ?? 1]}`} at ${s.at} (${s.tz})`;
const uses = (t: { title: string; goal: string; acceptance: string[]; risks: string[] }) => [...new Set([...JSON.stringify(t).matchAll(/\{\{\s*([a-zA-Z_][\w-]{0,40})\s*\}\}/g)].map((m) => m[1]!))];
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function Playbooks() {
  const { data, err } = useLoad<{ playbooks: Playbook[] }>('/api/playbooks');
  const pr = useLoad<{ projects: Project[] }>('/api/projects');
  const pname = (id: string) => pr.data?.projects.find((p) => p.id === id)?.name ?? '…';
  if (err) return <Banner kind="warn" title="Couldn’t load Playbooks">{err}</Banner>;
  return (
    <>
      <div className="page-h">
        <div><h1>Playbooks</h1><p className="lede">Work Orders you run again and again. Sign a Playbook once; each run fills in its values and needs no new signature, on demand or on a schedule.</p></div>
        <Link className="btn primary" to="/playbooks/new"><Icon name="plus" />New Playbook</Link>
      </div>
      {!data ? <HexLoad label="Loading Playbooks…" /> : data.playbooks.length === 0 ? <section className="card pad empty-ring"><RestingBee /><b>No Playbooks yet</b><p className="faint">Work you ask for again and again, signed once. Good ones: dependency bumps, “fix the newest Sentry error”, weekly clean-ups.</p><Link className="btn ghost" to="/playbooks/new"><Icon name="plus" />New Playbook</Link></section> : (
        <section className="card" style={{ padding: 0 }}><div className="ledger-wrap"><table className="tbl">
          <thead><tr><th>Playbook</th><th>Project</th><th>Schedule</th><th>Signed</th><th>Next run</th></tr></thead>
          <tbody>{data.playbooks.map((p) => (
            <tr key={p.id}>
              <td><Link to={`/playbooks/${p.id}`}><b>{p.name}</b></Link>{p.uses.length > 0 && <div className="faint mono" style={{ fontSize: 12 }}>{p.uses.map((u) => `{{${u}}}`).join(' ')}</div>}</td>
              <td>{pname(p.projectId)}</td>
              <td>{p.schedule ? when(p.schedule) : <span className="faint">On demand</span>}{p.schedule && !p.enabled && <span className="chip warn" style={{ marginLeft: 6 }}>off</span>}</td>
              <td>{p.signedAt ? <><St kind="done" /> <When ms={p.signedAt} /></> : <><St kind="need" /> Not signed</>}</td>
              <td className="faint">{p.nextRunAt ? new Date(p.nextRunAt).toLocaleString() : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div></section>
      )}
    </>
  );
}

function PlaybookEditor({ start }: { start?: Playbook }) {
  const nav = useNavigate();
  const toast = useToast();
  const [sp] = useSearchParams();
  const pr = useLoad<{ projects: Project[] }>('/api/projects');
  const [projectId, setProjectId] = useState(start?.projectId ?? sp.get('project') ?? '');
  const project = pr.data?.projects.find((p) => p.id === projectId);
  const [name, setName] = useState(start?.name ?? '');
  const [title, setTitle] = useState(start?.template.title ?? '');
  const [goal, setGoal] = useState(start?.template.goal ?? '');
  const [acc, setAcc] = useState((start?.template.acceptance ?? []).join('\n'));
  const [risks, setRisks] = useState((start?.template.risks ?? []).join('\n'));
  const [budget, setBudget] = useState(start?.template.budget ?? { maxTurns: 40, maxMinutes: 90, maxPaidInr: 0 });
  const [vars, setVars] = useState<Var[]>(start?.variables ?? []);
  const [sched, setSched] = useState<Schedule | null>(start?.schedule ?? null);
  const [svars, setSvars] = useState<Record<string, string>>(start?.scheduleVars ?? {});
  const [busy, setBusy] = useState(false);
  const used = useMemo(() => uses({ title, goal, acceptance: lines(acc), risks: lines(risks) }), [title, goal, acc, risks]);
  const rule = (n: string) => vars.find((v) => v.name === n) ?? { name: n };
  const setRule = (n: string, r: Partial<Var>) => setVars([...vars.filter((v) => v.name !== n), { ...rule(n), ...r }]);

  const save = async () => {
    if (!project) return;
    setBusy(true);
    const body = {
      name, schedule: sched, scheduleVars: sched ? Object.fromEntries(used.map((u) => [u, svars[u] ?? ''])) : null,
      variables: used.map((u) => { const r = rule(u); return { name: u, ...(r.pattern ? { pattern: r.pattern } : {}), ...(r.values?.length ? { values: r.values } : {}) }; }),
      template: { title, goal, acceptance: lines(acc), risks: lines(risks), master: start?.template.master ?? null, workers: start?.template.workers ?? [], budget, allowedProviders: start?.template.allowedProviders ?? project.rules.allowedProviders },
    };
    try {
      const r = start ? await api<{ id?: string; warnings: string[] }>('PUT', `/api/playbooks/${start.id}`, body) : await post<{ id: string; warnings: string[] }>('/api/playbooks', { projectId, ...body });
      toast({ kind: 'done', title: 'Saved', body: [...r.warnings, 'Read it once more, then sign it.'].join(' ') });
      nav(`/playbooks/${start?.id ?? r.id}`);
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };

  return (
    <div className="form-layout">
    <section className="card pad">
      <div className="col gap12">
        {!start && <Field id="pb-p" label="Project"><select id="pb-p" className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Choose…</option>{pr.data?.projects.filter((p) => p.role !== 'viewer').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
        <Field id="pb-n" label="Name"><input id="pb-n" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Bump a dependency" /></Field>
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>Write <span className="mono">{'{{name}}'}</span> anywhere below for a value you fill in at each run.</p>
        <Field id="pb-t" label="Work Order title"><input id="pb-t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Bump {{pkg}} to {{version}}" /></Field>
        <Field id="pb-g" label="Goal"><textarea id="pb-g" className="input" rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={8000} /></Field>
        <Field id="pb-a" label="Acceptance checks" hint="One per line."><textarea id="pb-a" className="input" rows={3} value={acc} onChange={(e) => setAcc(e.target.value)} /></Field>
        <Field id="pb-r" label="Risks" hint="One per line."><textarea id="pb-r" className="input" rows={2} value={risks} onChange={(e) => setRisks(e.target.value)} /></Field>
        <div className="row gap12" style={{ flexWrap: 'wrap' }}>
          <Field id="pb-bt" label="Max agent turns"><input id="pb-bt" className="input" type="number" min={1} max={200} value={budget.maxTurns} onChange={(e) => setBudget({ ...budget, maxTurns: Number(e.target.value) })} /></Field>
          <Field id="pb-bm" label="Max minutes"><input id="pb-bm" className="input" type="number" min={5} max={1440} value={budget.maxMinutes} onChange={(e) => setBudget({ ...budget, maxMinutes: Number(e.target.value) })} /></Field>
        </div>
        {used.length > 0 && (
          <div>
            <b style={{ fontSize: 13 }}>Values</b>
            <p className="faint" style={{ margin: '2px 0 8px', fontSize: 13 }}>Rules keep runs safe without a new signature: a list of allowed values, or a pattern every value must match.</p>
            {used.map((u) => (
              <div key={u} className="row gap6" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
                <span className="mono" style={{ minWidth: 110 }}>{`{{${u}}}`}</span>
                <input className="input" style={{ flex: 1 }} aria-label={`Allowed values for ${u}`} placeholder="Allowed values, comma separated (optional)" value={(rule(u).values ?? []).join(', ')} onChange={(e) => setRule(u, { values: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
                <input className="input mono" style={{ flex: 1 }} aria-label={`Pattern for ${u}`} placeholder="Pattern, e.g. [a-z-]+ (optional)" value={rule(u).pattern ?? ''} onChange={(e) => setRule(u, { pattern: e.target.value || undefined })} />
              </div>
            ))}
          </div>
        )}
        <div>
          <Switch on={!!sched} onChange={(v) => setSched(v ? { every: 'weekdays', at: '09:00', tz: Intl.DateTimeFormat().resolvedOptions().timeZone } : null)} label="Run on a schedule" />
          {sched && (
            <div className="row gap6" style={{ marginTop: 8, flexWrap: 'wrap' }}>
              <select className="input" aria-label="How often" value={sched.every} onChange={(e) => setSched({ ...sched, every: e.target.value as Schedule['every'] })}><option value="day">Every day</option><option value="weekdays">Weekdays</option><option value="week">Once a week</option></select>
              {sched.every === 'week' && <select className="input" aria-label="Day" value={sched.day ?? 1} onChange={(e) => setSched({ ...sched, day: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}
              <input className="input" type="time" aria-label="Time" value={sched.at} onChange={(e) => setSched({ ...sched, at: e.target.value })} />
              <input className="input" aria-label="Time zone" value={sched.tz} onChange={(e) => setSched({ ...sched, tz: e.target.value })} />
              {used.map((u) => <input key={u} className="input" aria-label={`Scheduled value for ${u}`} placeholder={`{{${u}}} for scheduled runs`} value={svars[u] ?? ''} onChange={(e) => setSvars({ ...svars, [u]: e.target.value })} />)}
            </div>
          )}
        </div>
        <div className="row gap6"><button className="btn primary" disabled={busy || !project || !name.trim() || !title.trim() || goal.trim().length < 10} onClick={() => void save()}>{busy && <Spinner />}Save</button><span className="faint" style={{ fontSize: 13 }}>Saving a change takes the signature away until you sign again.</span></div>
      </div>
    </section>
    <aside className="form-aside">
      <section className="card pad">
        <div className="sec-h"><h2>How a Playbook runs</h2></div>
        <ol className="how-list">
          <li><span><b>You sign it once.</b> Every run after that uses the same signature.</span></li>
          <li><span><b>Each run fills in its values.</b> On demand, or on the schedule you set.</span></li>
          <li><span><b>Values must follow your rules.</b> A value outside the list or pattern stops the run.</span></li>
        </ol>
        <div className="aside-sep" />
        <b style={{ fontSize: 13 }}>Values in this Playbook</b>
        <div className="row gap6 wrap" style={{ marginTop: 8 }}>{used.length ? used.map((u) => <span key={u} className="chip mono">{`{{${u}}}`}</span>) : <span className="faint" style={{ fontSize: 13 }}>None yet. Type {'{{name}}'} in the title or goal.</span>}</div>
      </section>
    </aside>
    </div>
  );
}

export function NewPlaybook() {
  return (<><div className="page-h"><div><h1>New Playbook</h1><p className="lede">A Work Order template with values you fill in at each run.</p></div></div><PlaybookEditor /></>);
}

export function PlaybookPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, err, reload } = useLoad<{ playbook: Playbook }>(`/api/playbooks/${id}`);
  useCrumb(data?.playbook.name);
  const [edit, setEdit] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (err) return <Banner kind="warn" title="Couldn’t load this Playbook">{err}</Banner>;
  if (!data) return <HexLoad label="Loading…" />;
  const p = data.playbook;
  const sign = async () => { try { await post(`/api/playbooks/${p.id}/sign`, { hash: p.hash }); toast({ kind: 'done', title: 'Signed' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const runNow = async () => {
    setBusy(true);
    try { const r = await post<{ runId: string }>(`/api/playbooks/${p.id}/run`, { values: vals }); nav(`/runs/${r.runId}`); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  if (edit) return (<><div className="page-h"><div><h1>Edit {p.name}</h1></div><button className="btn ghost" onClick={() => setEdit(false)}>Cancel</button></div><PlaybookEditor start={p} /></>);
  return (
    <>
      <div className="page-h">
        <div><p className="back"><Link to="/playbooks">← Playbooks</Link></p><h1>{p.name}</h1>
          <p className="lede">{p.schedule ? when(p.schedule) : 'On demand'}{p.nextRunAt ? ` · next ${new Date(p.nextRunAt).toLocaleString()}` : ''}</p></div>
        {p.mine && <div className="row gap6"><button className="btn ghost" onClick={() => setEdit(true)}>Edit</button><button className="btn quiet danger" onClick={async () => { if (!confirm('Delete this Playbook?')) return; await del(`/api/playbooks/${p.id}`); nav('/playbooks'); }}>Delete</button></div>}
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <section className="card pad">
          <h2 className="h2" style={{ marginTop: 0 }}>{p.template.title}</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{p.template.goal}</p>
          {p.template.acceptance.length > 0 && <><b style={{ fontSize: 13 }}>Acceptance</b><ul>{p.template.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ul></>}
          {p.variables.length > 0 && <><b style={{ fontSize: 13 }}>Rules for values</b><ul className="mono" style={{ fontSize: 13 }}>{p.variables.map((v) => <li key={v.name}>{`{{${v.name}}}`} {v.values?.length ? `one of ${v.values.join(', ')}` : ''}{v.pattern ? `matches ${v.pattern}` : ''}{!v.values?.length && !v.pattern ? 'any text' : ''}</li>)}</ul></>}
          <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>Budget: {p.template.budget.maxTurns} turns, {p.template.budget.maxMinutes} min. Hash <span className="mono">{p.hash.slice(0, 12)}</span>.</p>
        </section>
        <div className="vstack">
          <section className="card pad">
            <div className="sig">{p.signedAt ? <><St kind="done" /> Signed <When ms={p.signedAt} /></> : <><St kind="need" /> Not signed. Runs need your signature once.</>}</div>
            {p.mine && !p.signedAt && <div style={{ marginTop: 10 }}><HoldButton label="Hold to sign" onConfirm={() => void sign()} /></div>}
            {p.mine && p.schedule && <div style={{ marginTop: 10 }}><Switch on={p.enabled} label="Schedule on" onChange={async (v) => { await patch(`/api/playbooks/${p.id}`, { enabled: v }); reload(); }} /></div>}
            {p.lastRunId && <p style={{ marginBottom: 0 }}><Link to={`/runs/${p.lastRunId}`}>Last run →</Link></p>}
          </section>
          {p.mine && p.signedAt && (
            <section className="card pad">
              <h2 className="h2" style={{ marginTop: 0 }}>Run now</h2>
              <div className="col gap12">
                {p.uses.map((u) => {
                  const r = p.variables.find((v) => v.name === u);
                  return <Field key={u} id={`v-${u}`} label={`{{${u}}}`} hint={r?.pattern ? `Must match ${r.pattern}` : undefined}>
                    {r?.values?.length ? <select id={`v-${u}`} className="input" value={vals[u] ?? ''} onChange={(e) => setVals({ ...vals, [u]: e.target.value })}><option value="">Choose…</option>{r.values.map((x) => <option key={x}>{x}</option>)}</select>
                      : <input id={`v-${u}`} className="input" value={vals[u] ?? ''} onChange={(e) => setVals({ ...vals, [u]: e.target.value })} maxLength={300} />}
                  </Field>;
                })}
                <button className="btn primary" disabled={busy || p.uses.some((u) => !vals[u]?.trim())} onClick={() => void runNow()}>{busy ? <Spinner /> : <Icon name="play" />}Start a run</button>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
