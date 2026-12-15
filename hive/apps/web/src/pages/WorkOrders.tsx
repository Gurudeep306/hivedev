import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { api, ensureStepUp, message, post, type Me } from '../api';
import { Icon, St } from '../ui/icons';
import { ago, Banner, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { HoldButton } from '../ui/Hold';
import { useLoad } from './Settings';
import type { Project } from './Projects';
import type { Bridge } from './Agents';

export type Ownership = { owns: string[]; mayEdit: string[]; readOnly: string[] };
export type WOBody = {
  goal: string; acceptance: string[]; risks: string[]; master: { bridgeId: string; agentId: string } | null;
  workers: { agentId: string; task: string; ownership: Ownership }[]; budget: { maxTurns: number; maxMinutes: number; maxPaidInr: number }; allowedProviders: string[];
};
export type WOVersion = { id: string; version: number; projectId: string; userId: string; title: string; body: WOBody; hash: string; createdAt: number; signedBy: string | null; signedAt: number | null; masterName?: string | null };
type Preview = { master: { choice: { kind: string; bridgeName?: string; agentName?: string; agentId?: string; why?: string; reason?: string }; considered: { label: string; ok: boolean; reason: string }[] }; warnings: string[] };

const empty = (allowed: string[]): WOBody => ({ goal: '', acceptance: [''], risks: [], master: null, workers: [], budget: { maxTurns: 40, maxMinutes: 90, maxPaidInr: 0 }, allowedProviders: allowed });
const clean = (b: WOBody): WOBody => ({ ...b, acceptance: b.acceptance.map((x) => x.trim()).filter(Boolean), risks: b.risks.map((x) => x.trim()).filter(Boolean), workers: b.workers.map((w) => ({ ...w, task: w.task.trim() })) });
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function WorkOrderList() {
  const [sp] = useSearchParams();
  const project = sp.get('project');
  const { data, err } = useLoad<{ workOrders: { id: string; version: number; title: string; projectId: string; signedAt: number | null; createdAt: number }[] }>(`/api/work-orders${project ? `?project=${project}` : ''}`);
  const pr = useLoad<{ projects: Project[] }>('/api/projects');
  const pname = (id: string) => pr.data?.projects.find((p) => p.id === id)?.name ?? '…';
  if (err) return <Banner kind="warn" title="Couldn’t load Work Orders">{err}</Banner>;
  return (
    <>
      <div className="page-h"><div><h1>Work Orders</h1><p className="lede">What should be built, who leads, the budget and the limits. Nothing runs until you sign it.</p></div>
        <Link className="btn primary" to={`/work/new${project ? `?project=${project}` : ''}`}><Icon name="plus" />New Work Order</Link></div>
      {!data ? <HexLoad label="Loading…" /> : data.workOrders.length === 0 ? <section className="card pad"><p className="faint" style={{ margin: 0 }}>No Work Orders yet.</p></section> : (
        <section className="card" style={{ padding: 0 }}><div className="ledger-wrap"><table className="tbl">
          <thead><tr><th>Work Order</th><th>Project</th><th>Version</th><th>Signed</th><th>Written</th></tr></thead>
          <tbody>{data.workOrders.map((w) => <tr key={w.id}><td><Link to={`/work/${w.id}`}><b>{w.title}</b></Link></td><td>{pname(w.projectId)}</td><td className="mono faint">v{w.version}</td><td>{w.signedAt ? <><St kind="done" /> <When ms={w.signedAt} /></> : <span className="faint">Not signed</span>}</td><td className="faint"><When ms={w.createdAt} /></td></tr>)}</tbody>
        </table></div></section>
      )}
    </>
  );
}

export function NewWorkOrder() {
  const [sp] = useSearchParams();
  const pr = useLoad<{ projects: Project[] }>('/api/projects');
  const [pid, setPid] = useState(sp.get('project') ?? '');
  const projects = (pr.data?.projects ?? []).filter((p) => p.role !== 'viewer');
  useEffect(() => { if (!pid && projects.length === 1) setPid(projects[0]!.id); }, [pid, projects]);
  const p = projects.find((x) => x.id === pid);
  return (
    <>
      <div className="page-h"><div><h1>New Work Order</h1><p className="lede">Say what you want built. Hive shows who would lead and what it could cost before you sign.</p></div></div>
      {!pr.data ? <HexLoad label="Loading…" /> : projects.length === 0 ? <Banner kind="info" title="Make a project first"><Link to="/projects">Projects</Link> → New project.</Banner> : (
        <div className="vstack">
          {(() => { const pick = <section className="card pad"><Field id="wo-p" label="Project"><select id="wo-p" className="input" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">Choose…</option>{projects.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.repo}</option>)}</select></Field></section>;
            return p ? <Editor key={p.id} project={p} head={pick} /> : pick; })()}
        </div>
      )}
    </>
  );
}

function Editor({ project, start, head }: { project: Project; start?: WOVersion; head?: React.ReactNode }) {
  const nav = useNavigate();
  const toast = useToast();
  const br = useLoad<{ bridges: Bridge[] }>('/api/bridges');
  const kr = useLoad<{ entries: { id: string; provider: string; name: string; label: string; auth: string; model?: string | null; enabled: boolean }[] }>('/api/keyring');
  const [title, setTitle] = useState(start?.title ?? '');
  const [b, setB] = useState<WOBody>(start?.body ?? empty(project.rules.allowedProviders));
  const [preview, setPreview] = useState<Preview>();
  const [perr, setPerr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [idea, setIdea] = useState('');
  const [drafting, setDrafting] = useState(false);
  const agents = (br.data?.bridges ?? []).flatMap((x) => x.agents.filter((a) => a.installed).map((a) => ({ key: `${x.id}:${a.id}`, bridgeId: x.id, agentId: a.id, label: `${a.name} on ${x.name}${x.online ? '' : ' (offline)'}` })));
  const names = new Map((kr.data?.entries ?? []).map((e) => [e.provider, e.name]));
  // API sources with a model for runs, and Copilot's cloud agent, can lead too (when this Work Order allows them).
  const leads = [
    ...agents,
    ...(kr.data?.entries ?? []).filter((e) => e.auth !== 'bridge' && e.enabled && e.model && b.allowedProviders.includes(e.provider))
      .map((e) => ({ key: `:api:${e.id}`, bridgeId: '', agentId: `api:${e.id}`, label: `${e.name} · ${e.label} (${e.model})` })),
    ...(b.allowedProviders.includes('copilot') ? [{ key: ':copilot-cloud', bridgeId: '', agentId: 'copilot-cloud', label: 'Copilot cloud agent (on GitHub)' }] : []),
  ];
  const body = useMemo(() => clean(b), [b]);

  useEffect(() => {
    if (body.goal.length < 10) { setPreview(undefined); return; }
    const t = setTimeout(() => { post<Preview>('/api/work-orders/preview', { projectId: project.id, body }).then((r) => { setPreview(r); setPerr(undefined); }, (e) => setPerr(message(e))); }, 400);
    return () => clearTimeout(t);
  }, [body, project.id]);

  const draft = async () => {
    setDrafting(true);
    try {
      const r = await post<{ title: string; goal: string; acceptance: string[]; risks: string[] }>('/api/work-orders/spec', { projectId: project.id, idea });
      setTitle(r.title); setB({ ...b, goal: r.goal, acceptance: r.acceptance.length ? r.acceptance : [''], risks: r.risks });
      toast({ kind: 'done', title: 'Draft ready', body: 'Read it and change anything before you sign.' });
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setDrafting(false); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = start
        ? await api<{ id: string; version: number; warnings: string[] }>('PUT', `/api/work-orders/${start.id}`, { title, body })
        : await post<{ id: string; version: number; warnings: string[] }>('/api/work-orders', { projectId: project.id, title, body });
      toast({ kind: 'done', title: `Saved as version ${r.version}`, body: 'Read it once more, then sign it to run.' });
      nav(`/work/${r.id}`);
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const list = (key: 'acceptance' | 'risks', label: string, placeholder: string) => (
    <div>
      <div className="row gap6" style={{ justifyContent: 'space-between', marginBottom: 6 }}><b style={{ fontSize: 13 }}>{label}</b><button type="button" className="btn quiet sm" onClick={() => setB({ ...b, [key]: [...b[key], ''] })}><Icon name="plus" />Add</button></div>
      <ul className="wo-list">{b[key].map((v, i) => (
        <li key={i}><input className="input" aria-label={`${label} ${i + 1}`} value={v} placeholder={placeholder} onChange={(e) => { const n = [...b[key]]; n[i] = e.target.value; setB({ ...b, [key]: n }); }} />
          <button type="button" className="btn quiet sm icon-only" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => setB({ ...b, [key]: b[key].filter((_, j) => j !== i) })}><Icon name="x" /></button></li>
      ))}</ul>
    </div>
  );
  return (
    <div className="form-layout">
    <div className="vstack">
      {head}
      {!start && (
        <section className="card pad">
          <div className="sec-h"><h2><span className="step-n">1</span>Start from an idea <span className="faint">· optional</span></h2></div>
          <p className="faint" style={{ marginTop: 0 }}>The Master reads the repository (it can’t change anything) and drafts the goal, checks and risks.</p>
          <div className="form-row"><Field id="wo-idea" label="Idea"><input id="wo-idea" className="input" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. let shoppers use discount codes" maxLength={2000} /></Field>
            <button className="btn ghost" disabled={idea.trim().length < 5 || drafting} onClick={() => void draft()}>{drafting ? <Spinner /> : <Icon name="play" />}Draft with the Master</button></div>
        </section>
      )}
      <section className="card pad">
        <div className="sec-h"><h2><span className="step-n">{start ? 1 : 2}</span>What to build</h2></div>
        <div className="col gap12">
          <Field id="wo-t" label="Title"><input id="wo-t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
          <Field id="wo-g" label="Goal" hint="What should exist when this is done."><textarea id="wo-g" className="input" rows={5} value={b.goal} onChange={(e) => setB({ ...b, goal: e.target.value })} maxLength={8000} /></Field>
          {list('acceptance', 'Acceptance checks', 'e.g. total() applies a 10% code')}
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>{project.rules.ciRequired ? 'CI must also pass (project rule).' : 'This project doesn’t require CI.'}</p>
          {list('risks', 'Risks', 'e.g. rounding of prices')}
        </div>
      </section>
      <section className="card pad">
        <div className="sec-h"><h2><span className="step-n">{start ? 2 : 3}</span>Who works on it</h2></div>
        <div className="col gap12">
          <Field id="wo-m" label="Master" hint="Automatic follows the master order: your best agent that passed the exam on an online Bridge, then Copilot’s cloud agent, then an API source with a model set. Free tiers never lead.">
            <select id="wo-m" className="input" value={b.master ? `${b.master.bridgeId}:${b.master.agentId}` : ''} onChange={(e) => { const a = leads.find((x) => x.key === e.target.value); setB({ ...b, master: a ? { bridgeId: a.bridgeId, agentId: a.agentId } : null }); }}>
              <option value="">Automatic</option>{leads.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
          </Field>
          {b.workers.map((w, i) => (
            <fieldset key={i} className="card pad" style={{ margin: 0 }}>
              <legend className="faint" style={{ fontSize: 12 }}>Worker {i + 1}</legend>
              <div className="col gap12">
                <Field id={`ww${i}`} label="Agent"><select id={`ww${i}`} className="input" value={w.agentId} onChange={(e) => { const n = [...b.workers]; n[i] = { ...w, agentId: e.target.value }; setB({ ...b, workers: n }); }}>
                  {[...new Set(agents.map((a) => a.agentId))].map((id) => <option key={id} value={id}>{agents.find((a) => a.agentId === id)!.label.split(' on ')[0]}</option>)}
                </select></Field>
                <Field id={`wt${i}`} label="Task"><input id={`wt${i}`} className="input" value={w.task} onChange={(e) => { const n = [...b.workers]; n[i] = { ...w, task: e.target.value }; setB({ ...b, workers: n }); }} /></Field>
                <div className="grid3" style={{ marginTop: 0 }}>
                  {(['owns', 'mayEdit', 'readOnly'] as const).map((k) => (
                    <Field key={k} id={`wo-${k}${i}`} label={k === 'owns' ? 'Owns' : k === 'mayEdit' ? 'May edit (with notice)' : 'Read-only'} hint="One path per line">
                      <textarea id={`wo-${k}${i}`} className="input mono" rows={3} value={w.ownership[k].join('\n')} onChange={(e) => { const n = [...b.workers]; n[i] = { ...w, ownership: { ...w.ownership, [k]: lines(e.target.value) } }; setB({ ...b, workers: n }); }} />
                    </Field>
                  ))}
                </div>
                <button type="button" className="btn quiet sm danger" style={{ justifySelf: 'start' }} onClick={() => setB({ ...b, workers: b.workers.filter((_, j) => j !== i) })}>Remove worker</button>
              </div>
            </fieldset>
          ))}
          {b.workers.length < project.rules.maxWorkers && agents.length > 0 && <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setB({ ...b, workers: [...b.workers, { agentId: agents[0]!.agentId, task: '', ownership: { owns: [], mayEdit: [], readOnly: [] } }] })}><Icon name="plus" />Add a worker</button>}
        </div>
      </section>
      <section className="card pad">
        <div className="sec-h"><h2><span className="step-n">{start ? 3 : 4}</span>Budget and sources</h2></div>
        <div className="grid3" style={{ marginTop: 0 }}>
          <Field id="wo-bt" label="Most agent turns"><input id="wo-bt" className="input" type="number" min={1} max={200} value={b.budget.maxTurns} onChange={(e) => setB({ ...b, budget: { ...b.budget, maxTurns: Number(e.target.value) || 1 } })} /></Field>
          <Field id="wo-bm" label="Most minutes"><input id="wo-bm" className="input" type="number" min={5} max={1440} value={b.budget.maxMinutes} onChange={(e) => setB({ ...b, budget: { ...b.budget, maxMinutes: Number(e.target.value) || 5 } })} /></Field>
          <Field id="wo-bp" label="Most paid spend (₹)" hint="₹0 = memberships and free sources only."><input id="wo-bp" className="input" type="number" min={0} max={100000} value={b.budget.maxPaidInr} onChange={(e) => setB({ ...b, budget: { ...b.budget, maxPaidInr: Math.max(0, Number(e.target.value) || 0) } })} /></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <b style={{ fontSize: 13 }}>Sources this Work Order may use</b>
          {project.rules.allowedProviders.length === 0 ? <p className="faint">The project allows no sources yet. Change it in the project’s Rules.</p> : project.rules.allowedProviders.map((id) => (
            <label key={id} className="row gap6" style={{ padding: '6px 0' }}><input type="checkbox" checked={b.allowedProviders.includes(id)} onChange={(e) => setB({ ...b, allowedProviders: e.target.checked ? [...b.allowedProviders, id] : b.allowedProviders.filter((x) => x !== id) })} />{names.get(id) ?? id}</label>
          ))}
        </div>
      </section>
    </div>
    <aside className="form-aside">
      <section className="card pad" aria-live="polite">
        <div className="sec-h"><h2>Before you sign</h2></div>
        <dl className="rail-kv">
          <dt>Project</dt><dd>{project.name}</dd>
          <dt>Checks</dt><dd className="num">{body.acceptance.length}{project.rules.ciRequired ? ' + CI' : ''}</dd>
          <dt>Workers</dt><dd className="num">{b.workers.length || 'Master only'}</dd>
          <dt>Budget</dt><dd className="num">{b.budget.maxTurns} turns · {b.budget.maxMinutes} min</dd>
          <dt>Paid spend</dt><dd className="num">{b.budget.maxPaidInr === 0 ? '₹0 · free only' : `up to ₹${b.budget.maxPaidInr}`}</dd>
        </dl>
        <div className="aside-sep" />
        {perr ? <Banner kind="warn" title="This Work Order won’t run as it is">{perr}</Banner> : !preview ? <p className="faint" style={{ margin: 0 }}>Write the goal to see who would lead.</p> : (
          <>
            <p style={{ marginTop: 0 }}><b>Leads now:</b> {preview.master.choice.kind === 'bridge' ? `${preview.master.choice.agentName ?? preview.master.choice.agentId} on ${preview.master.choice.bridgeName}` : preview.master.choice.kind === 'wait' ? `nobody yet. ${preview.master.choice.reason}` : preview.master.choice.why}</p>
            {preview.warnings.map((w) => <p key={w} className="faint" style={{ margin: '4px 0' }}><St kind="need" /> {w}</p>)}
          </>
        )}
        <div className="row gap6" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy || !title.trim() || body.goal.length < 10} onClick={() => void save()}>{busy && <Spinner />}{start ? 'Save as a new version' : 'Save Work Order'}</button></div>
        <p className="faint" style={{ margin: '10px 0 0', fontSize: 13 }}>Saving doesn’t run anything. You sign it on the next page.</p>
      </section>
    </aside>
    </div>
  );
}

function changes(a: WOVersion, b: WOVersion) {
  const out: string[] = [];
  if (a.title !== b.title) out.push(`Title: “${b.title}” → “${a.title}”`);
  if (a.body.goal !== b.body.goal) out.push('Goal changed');
  for (const k of ['acceptance', 'risks', 'allowedProviders'] as const) {
    const add = a.body[k].filter((x) => !b.body[k].includes(x)), rem = b.body[k].filter((x) => !a.body[k].includes(x));
    if (add.length) out.push(`${k}: + ${add.join('; ')}`); if (rem.length) out.push(`${k}: − ${rem.join('; ')}`);
  }
  if (JSON.stringify(a.body.master) !== JSON.stringify(b.body.master)) out.push('Master changed');
  if (JSON.stringify(a.body.workers) !== JSON.stringify(b.body.workers)) out.push('Workers changed');
  if (JSON.stringify(a.body.budget) !== JSON.stringify(b.body.budget)) out.push(`Budget: ${b.body.budget.maxTurns} turns/${b.body.budget.maxMinutes} min/₹${b.body.budget.maxPaidInr} → ${a.body.budget.maxTurns}/${a.body.budget.maxMinutes}/₹${a.body.budget.maxPaidInr}`);
  return out;
}

export function WorkOrderPage() {
  const { id } = useParams();
  const me = useOutletContext<Me>();
  const nav = useNavigate();
  const toast = useToast();
  const { data, err, reload } = useLoad<{ versions: WOVersion[]; mine: boolean }>(`/api/work-orders/${id}`);
  const pr = useLoad<{ project: Project }>(data ? `/api/projects/${data.versions[0]!.projectId}` : null);
  useCrumb(data?.versions[0]?.title);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (err) return <Banner kind="warn" title="Couldn’t open this Work Order">{err}</Banner>;
  if (!data) return <HexLoad label="Loading…" />;
  const cur = data.versions[0]!;
  const project = pr.data?.project;
  const sign = async () => {
    setBusy(true);
    try {
      if (!(await ensureStepUp())) return;
      await post(`/api/work-orders/${cur.id}/sign`, { version: cur.version, hash: cur.hash });
      toast({ kind: 'done', title: 'Signed', body: `Version ${cur.version} can run now.` }); reload();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true);
    try { const r = await post<{ id: string }>('/api/runs', { workOrderId: cur.id }); nav(`/runs/${r.id}`); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  if (editing && project) return <><div className="page-h"><div><h1>Edit: {cur.title}</h1><p className="lede">Saving makes version {cur.version + 1}. It needs a new signature.</p></div><button className="btn quiet" onClick={() => setEditing(false)}>Cancel</button></div><div className="vstack"><Editor project={project} start={cur} /></div></>;
  const b = cur.body;
  return (
    <>
      <div className="page-h">
        <div><h1>{cur.title}</h1><p className="lede">{project ? <Link to={`/projects/${project.id}`}>{project.name}</Link> : '…'} · version {cur.version} · written <When ms={cur.createdAt} /></p></div>
        {data.mine && me.user.role !== 'viewer' && <button className="btn ghost" onClick={() => setEditing(true)}>Edit</button>}
      </div>
      <div className="run-layout">
        <div className="vstack">
          <section className="card pad">
            <div className="sec-h"><h2>Goal</h2></div>
            <p className="wo-goal">{b.goal}</p>
          </section>
          {(b.acceptance.length > 0 || project?.rules.ciRequired) && (
            <section className="card pad">
              <div className="sec-h"><h2>Acceptance checks</h2><span className="faint" style={{ fontSize: 12 }}>{b.acceptance.length + (project?.rules.ciRequired ? 1 : 0)} checks</span></div>
              <ul className="check-list">{b.acceptance.map((x) => <li key={x}><span className="pl-mark" />{x}</li>)}{project?.rules.ciRequired && <li><span className="pl-mark" /><span>CI passes <span className="faint">· project rule</span></span></li>}</ul>
            </section>
          )}
          {b.risks.length > 0 && (
            <section className="card pad">
              <div className="sec-h"><h2>Risks</h2></div>
              <ul className="check-list risks">{b.risks.map((x) => <li key={x}><span className="pl-mark" />{x}</li>)}</ul>
            </section>
          )}
          {b.workers.length > 0 && (
            <section className="card pad">
              <div className="sec-h"><h2>Workers</h2></div>
              <ul className="check-list">{b.workers.map((w, i) => <li key={i}><span className="pl-mark" /><span><b>{w.agentId}</b>: {w.task} <span className="faint">(owns {w.ownership.owns.join(', ') || '—'}; read-only {w.ownership.readOnly.join(', ') || '—'})</span></span></li>)}</ul>
            </section>
          )}
          {data.versions.length > 1 && (
            <section className="card pad">
              <div className="sec-h"><h2>Versions</h2></div>
              <ul className="rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {data.versions.map((v, i) => <li key={v.version} style={{ alignItems: 'flex-start' }}><b className="mono">v{v.version}</b><div style={{ flex: 1 }}>{i < data.versions.length - 1 ? changes(v, data.versions[i + 1]!).map((c) => <div key={c} className="faint">{c}</div>) : <span className="faint">First version</span>}</div><span className="faint" style={{ fontSize: 12 }}>{v.signedAt ? 'signed · ' : ''}<When ms={v.createdAt} /></span></li>)}
              </ul>
            </section>
          )}
        </div>
        <aside className="vstack run-rail" aria-label="Work Order details">
          <section className="card pad">
            <div className="sec-h"><h2>Signature</h2></div>
            {cur.signedAt
              ? <div className="sig-ok"><span className="sig-seal"><Icon name="check" size={14} /></span><div><b>Signed <When ms={cur.signedAt} /></b><span className="faint">Covers exactly this version.</span></div></div>
              : <p className="faint" style={{ marginTop: 0 }}>Nothing runs until you sign. Signing asks you to confirm it’s you if you haven’t in the last 10 minutes.</p>}
            {data.mine && <div style={{ marginTop: 14 }}>
              {!cur.signedAt ? <HoldButton label="Hold to sign" onConfirm={() => void sign()} disabled={busy} /> : <button className="btn primary lg wide" disabled={busy} onClick={() => void run()}>{busy ? <Spinner /> : <Icon name="play" />}Start a run</button>}
            </div>}
          </section>
          <section className="card pad">
            <div className="sec-h"><h2>Details</h2></div>
            <dl className="rail-kv">
              <dt>Project</dt><dd>{project ? <Link to={`/projects/${project.id}`}>{project.name}</Link> : '…'}</dd>
              <dt>Version</dt><dd className="num">v{cur.version}</dd>
              <dt>Master</dt><dd>{b.master ? cur.masterName ?? b.master.agentId : 'Automatic'}</dd>
              <dt>Workers</dt><dd>{b.workers.length || 'Master alone'}</dd>
              <dt>Budget</dt><dd className="num">{b.budget.maxTurns} turns · {b.budget.maxMinutes} min</dd>
              <dt>Paid spend</dt><dd className="num">{b.budget.maxPaidInr === 0 ? '₹0 · free only' : `up to ₹${b.budget.maxPaidInr}`}</dd>
              <dt>Sources</dt><dd>{b.allowedProviders.join(', ') || <span className="faint">None</span>}</dd>
              <dt>Hash</dt><dd className="mono faint" style={{ fontSize: 12 }}>{cur.hash.slice(0, 12)}…</dd>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
