import { BusyBees, HexSteps, RestingBee } from '../ui/Bees';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { get, message, post } from '../api';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, Banner, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { useLoad } from './Settings';
import type { Project } from './Projects';
import { InboxCard, type InboxItem } from './Inbox';

/** Copilot-led runs spend their first stage (and every fix) waiting for Copilot on GitHub. */
const stageLabel = (r: { stage: string; masterAgent: string | null }) => r.masterAgent === 'copilot-cloud' && r.stage === 'plan' ? 'Copilot works on GitHub' : STAGES.find(([k]) => k === r.stage)?.[1] ?? r.stage;

export type RunRow = { id: string; title: string; projectId: string; kind: string; stage: string; state: string; note: string | null; masterAgent: string | null; masterName?: string | null; prNumber: number | null; startedAt: number; endedAt: number | null; turns: number };
export const STAGES: [string, string][] = [['plan', 'Plan'], ['build', 'Build'], ['integrate', 'Integrate'], ['evidence', 'Evidence'], ['push', 'Push'], ['ci', 'CI'], ['guard', 'Checks'], ['review', 'Review'], ['pr', 'PR'], ['merge', 'Merge'], ['deploy', 'Deploy'], ['done', 'Done']];
export const stateSt = (s: string): 'live' | 'need' | 'done' | 'warn' | 'fail' => s === 'running' ? 'live' : s === 'waiting' ? 'need' : s === 'paused' ? 'warn' : s === 'done' ? 'done' : 'fail';
export const STATE_TEXT: Record<string, string> = { running: 'Running', waiting: 'Waiting', paused: 'Paused', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };

export function Runs() {
  const [sp] = useSearchParams();
  const project = sp.get('project');
  const { data, err, reload } = useLoad<{ runs: RunRow[] }>(`/api/runs${project ? `?project=${project}` : ''}`);
  const pr = useLoad<{ projects: Project[] }>('/api/projects');
  useLive(useCallback((t) => { if (t.startsWith('run.') && t !== 'run.event') reload(); }, [reload]));
  const pname = (id: string) => pr.data?.projects.find((p) => p.id === id)?.name ?? '…';
  if (err) return <Banner kind="warn" title="Couldn’t load runs">{err}</Banner>;
  const runs = data?.runs ?? [];
  const live = runs.filter((r) => ['running', 'waiting', 'paused'].includes(r.state));
  const past = runs.filter((r) => !['running', 'waiting', 'paused'].includes(r.state));
  const table = (list: RunRow[]) => (
    <div className="ledger-wrap"><table className="tbl runs-tbl">
      <thead><tr><th>Run</th><th>Project</th><th>Stage</th><th>State</th><th>Master</th><th>Started</th></tr></thead>
      <tbody>{list.map((r) => (
        <tr key={r.id}>
          <td><Link to={`/runs/${r.id}`}><b>{r.title}</b></Link>{r.kind === 'revert' && <span className="chip warn">revert</span>}</td>
          <td>{pname(r.projectId)}</td>
          <td><span className="stage-cell"><HexSteps at={STAGES.findIndex(([k]) => k === r.stage)} state={r.state} />{stageLabel(r)}</span></td>
          <td>{r.state === 'running' ? <BusyBees size={18} /> : <St kind={stateSt(r.state)} />} {STATE_TEXT[r.state] ?? r.state}{r.note && <div className="faint" style={{ fontSize: 12, maxWidth: 360 }}>{r.note}</div>}</td>
          <td className="faint">{r.masterName ?? r.masterAgent ?? '—'}</td>
          <td className="faint"><When ms={r.startedAt} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
  return (
    <>
      <div className="page-h">
        <div><h1>Runs</h1><p className="lede">Signed Work Orders being built: plan, build, checks, review and merge, with evidence at every step.</p></div>
        <div className="row gap6"><Link className="btn ghost" to="/work">Work Orders</Link><Link className="btn primary" to={`/work/new${project ? `?project=${project}` : ''}`}><Icon name="plus" />New Work Order</Link></div>
      </div>
      {!data ? <HexLoad label="Loading runs…" /> : runs.length === 0 ? <section className="card pad empty-ring"><RestingBee /><b>No runs yet</b><p className="faint">Ask Scout on Home, or write a Work Order and sign it. Its run shows up here with every step.</p></section> : (
        <div className="vstack">
          {live.length > 0 && <section className="card" style={{ padding: 0 }}><div className="card-h pad-x"><h2 className="h2">Now</h2></div>{table(live)}</section>}
          {past.length > 0 && <section className="card" style={{ padding: 0 }}><div className="card-h pad-x"><h2 className="h2">Earlier</h2></div>{table(past)}</section>}
        </div>
      )}
    </>
  );
}

type Step = { id: number; stage: string; status: string; title: string; detail: { note?: string } | null; startedAt: number; endedAt: number | null };
type Ev = { id: number; kind: string; data: Record<string, any>; at: number };
type RunDetail = {
  run: RunRow & { userId: string; branch: string; headSha: string | null; baseSha: string | null; mergeSha: string | null; plan: { content: string; status: string }[]; planText: string | null;
    review: { reviewer: string | null; reviewerName?: string | null; summary: string; findings: { severity: string; file: string; line: number; message: string }[] } | null;
    guard: { hits: { kind: string; file: string; detail: string }[]; secrets: { file: string; line: number; kind: string }[]; deps: { note: string; changes: { name: string; change: string; vulnerabilities: unknown[] }[] } | null } | null;
    ci: { checks: { name: string; conclusion: string | null; url: string }[]; rounds: number } | null;
    readiness: { score: number; reasons: { ok: boolean; text: string }[] } | null };
  mine: boolean; steps: Step[]; evidence: { id: number; kind: string; data: Record<string, any>; at: number }[]; receipt: Record<string, any> | null; inbox: InboxItem[];
};

export function RunPage() {
  const { id } = useParams();
  const toast = useToast();
  const { data, err, reload } = useLoad<RunDetail>(`/api/runs/${id}`);
  useCrumb(data?.run.title);
  const projects = useLoad<{ projects: Project[] }>('/api/projects');
  const [events, setEvents] = useState<Ev[]>([]);
  const [busy, setBusy] = useState<string>();
  const last = useRef(0);
  const loadEvents = useCallback(() => {
    get<{ events: Ev[] }>(`/api/runs/${id}/events?after=${last.current}`).then((r) => {
      if (!r.events.length) return;
      last.current = r.events.at(-1)!.id;
      setEvents((x) => [...x, ...r.events].slice(-1500));
    }, () => undefined);
  }, [id]);
  useEffect(() => { last.current = 0; setEvents([]); loadEvents(); }, [loadEvents]);
  useLive(useCallback((t, p) => {
    if (t === 'run.event' && p.data.runId === id) { loadEvents(); if (['state', 'evidence', 'master', 'handoff'].includes(p.data.kind)) reload(); }
    if ((t === 'inbox.new' || t === 'inbox.answered') && p.data.runId === id) reload();
  }, [id, loadEvents, reload]));

  const act = async (k: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(k);
    try { await fn(); toast({ kind: 'done', title: done }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  if (err) return (
    <div className="vstack">
      <div className="page-h"><div><p className="back"><Link to="/runs">← Runs</Link></p><h1>Couldn’t open this run</h1></div></div>
      <Banner kind="warn" title={err}>It may have been deleted, or the link is wrong. Your runs are listed on the Runs page.</Banner>
    </div>
  );
  if (!data) return <HexLoad label="Loading the run…" />;
  const r = data.run;
  const live = ['running', 'waiting', 'paused'].includes(r.state);
  const reached = STAGES.findIndex(([k]) => k === r.stage);
  const pname = projects.data?.projects.find((p) => p.id === r.projectId)?.name;
  const mins = Math.max(1, Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 60000));
  const fill = r.state === 'done' ? 100 : Math.max(0, reached) / (STAGES.length - 1) * 100;
  return (
    <>
      <div className="page-h">
        <div><h1>{r.title}</h1><p className="lede run-lede"><span className={`run-state s-${r.state}`}>{r.state === 'running' ? <BusyBees size={18} /> : <St kind={stateSt(r.state)} />}{STATE_TEXT[r.state]}</span>{stageLabel(r)} · started <When ms={r.startedAt} /></p></div>
        {data.mine && <div className="row gap6 wrap">
          {(r.state === 'paused' || r.state === 'waiting') && <button className="btn ghost" disabled={!!busy} onClick={() => void act('resume', () => post(`/api/runs/${r.id}/resume`), 'Resumed')}>{busy === 'resume' ? <Spinner /> : <Icon name="play" />}Resume</button>}
          {live && <button className="btn quiet danger" disabled={!!busy} onClick={() => confirm('Cancel this run? Agents stop; their work stays on your Bridge.') && void act('cancel', () => post(`/api/runs/${r.id}/cancel`), 'Cancelled')}>Cancel run</button>}
          {!live && <button className="btn quiet" disabled={!!busy} onClick={() => void act('discard', () => post(`/api/runs/${r.id}/discard`), 'Worktrees removed from your Bridge')}>Remove worktrees</button>}
          {r.prNumber != null && r.state !== 'done' && <Link className="btn primary" to={`/review/${r.id}`}>Open in Review Deck</Link>}
        </div>}
      </div>
      <ol className={`run-track s-${r.state}`} aria-label="Stages" tabIndex={0} style={{ '--fill': `${fill}%` } as React.CSSProperties}>
        {STAGES.map(([k, label], i) => {
          const cls = i < reached || r.state === 'done' ? 'ok' : i === reached ? (r.state === 'failed' || r.state === 'cancelled' ? 'bad' : 'now') : '';
          return <li key={k} className={cls} aria-current={i === reached ? 'step' : undefined}>
            <span className="rt-dot">{cls === 'ok' ? <Icon name="check" size={11} /> : cls === 'bad' ? <Icon name="x" size={11} /> : cls === 'now' && r.state === 'running' ? <BusyBees size={20} /> : null}</span>
            <span className="rt-label">{label}</span></li>;
        })}
      </ol>
      <div className="run-layout">
        <div className="vstack run-main">
          {r.note && <Banner kind={r.state === 'failed' ? 'warn' : 'info'} title={r.state === 'paused' ? 'Paused' : r.state === 'waiting' ? 'Waiting' : r.state === 'failed' ? 'Stopped' : 'Note'}>{r.note}</Banner>}
          {data.inbox.length > 0 && (
            <section className="card" style={{ padding: 0 }} aria-label="Needs you">
              <div className="card-h pad-x"><h2 className="h2"><St kind="need" />Needs you</h2></div>
              {data.inbox.map((it) => <InboxCard key={it.id} item={it} onDone={reload} />)}
            </section>
          )}
          <section className="card pad">
            <div className="sec-h"><h2>Plan</h2>{r.plan.length > 0 && <span className="faint" style={{ fontSize: 12 }}>{r.plan.filter((p) => p.status === 'completed').length} of {r.plan.length} done</span>}</div>
            {r.plan.length ? <ol className="plan-list">{r.plan.map((p, i) => <li key={i} className={`p-${p.status}`}><span className="pl-mark">{p.status === 'completed' ? <Icon name="check" size={11} /> : null}</span>{p.content}</li>)}</ol>
              : r.planText ? <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{r.planText}</p> : <p className="faint" style={{ margin: 0 }}>The Master hasn’t planned yet.</p>}
          </section>
          <Stream events={events} />
          <Evidence d={data} />
        </div>
        <aside className="vstack run-rail" aria-label="Run details">
          <section className="card pad">
            <div className="sec-h"><h2>Details</h2></div>
            <dl className="rail-kv">
              <dt>State</dt><dd><St kind={stateSt(r.state)} /> {STATE_TEXT[r.state] ?? r.state}</dd>
              <dt>Project</dt><dd>{pname ? <Link to={`/projects/${r.projectId}`}>{pname}</Link> : '…'}</dd>
              <dt>Branch</dt><dd className="mono">{r.branch}</dd>
              <dt>Master</dt><dd>{r.masterName ?? r.masterAgent ?? <span className="faint">Not chosen yet</span>}</dd>
              <dt>Pull request</dt><dd>{r.prNumber != null ? <span className="mono">#{r.prNumber}</span> : <span className="faint">Not yet</span>}</dd>
              <dt>Agent turns</dt><dd className="num">{r.turns}</dd>
              <dt>{r.endedAt ? 'Took' : 'Running for'}</dt><dd className="num">{mins} min</dd>
              <dt>Started</dt><dd><When ms={r.startedAt} /></dd>
            </dl>
          </section>
          <section className="card pad">
            <div className="sec-h"><h2>Timeline</h2></div>
            {data.steps.length === 0 ? <p className="faint" style={{ margin: 0 }}>Steps show here as they happen.</p> : <ul className="steps-tl">{data.steps.map((s) => (
              <li key={s.id}><St kind={s.status === 'ok' ? 'done' : s.status === 'running' ? 'live' : s.status === 'failed' ? 'fail' : s.status === 'waiting' ? 'need' : 'warn'} />
                <div><b>{s.title}</b>{s.detail?.note && <div className="faint" style={{ fontSize: 13 }}>{s.detail.note}</div>}</div>
                <span className="faint" style={{ fontSize: 12 }}>{s.endedAt ? `${Math.max(1, Math.round((s.endedAt - s.startedAt) / 1000))} s` : '…'}</span></li>
            ))}</ul>}
          </section>
        </aside>
      </div>
    </>
  );
}

function Evidence({ d }: { d: RunDetail }) {
  const r = d.run;
  const commit = [...d.evidence].reverse().find((e) => e.kind === 'commit')?.data;
  const pushes = d.evidence.filter((e) => e.kind === 'push');
  const own = d.evidence.filter((e) => e.kind === 'ownership');
  return (
    <section className="card pad">
      <div className="sec-h"><h2>Evidence</h2></div>
      <dl className="kv" style={{ gridTemplateColumns: '150px 1fr' }}>
        <dt>Branch</dt><dd className="mono">{r.branch}</dd>
        <dt>Commits</dt><dd>{commit ? <>{commit.commits} commit{commit.commits === 1 ? '' : 's'} · {commit.files} file{commit.files === 1 ? '' : 's'} · <span style={{ color: 'var(--green, inherit)' }}>+{commit.added}</span> / −{commit.removed}{commit.autoCommitted ? ' · Hive committed what the agent left' : ''}</> : <span className="faint">None yet</span>}</dd>
        <dt>Pushed</dt><dd>{pushes.length ? <span className="mono">{String(pushes.at(-1)!.data.head).slice(0, 10)}</span> : <span className="faint">Not yet</span>}{pushes.length > 1 ? ` · ${pushes.length} pushes` : ''}</dd>
        {own.length > 0 && <><dt>Workers</dt><dd>{own.map((o) => <div key={o.id}>Worker {o.data.worker}: {o.data.files} files{o.data.refused.length ? <span className="chip warn">sent back: {o.data.refused.join(', ')}</span> : null}{o.data.notice.length ? <span className="chip">notice: {o.data.notice.length}</span> : null}</div>)}</dd></>}
        {r.ci && <><dt>CI</dt><dd>{r.ci.checks.length ? r.ci.checks.map((c) => <div key={c.name}><St kind={c.conclusion === 'success' ? 'done' : c.conclusion ? 'fail' : 'live'} /> {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name} <span className="faint">{c.conclusion ?? 'running'}</span></div>) : <span className="faint">No CI checks reported</span>}{r.ci.rounds > 0 && <div className="faint">{r.ci.rounds} fix round{r.ci.rounds === 1 ? '' : 's'}</div>}</dd></>}
        {r.guard && <><dt>Test guard</dt><dd>{r.guard.hits.length ? r.guard.hits.map((h, i) => <div key={i}><St kind="need" /> {h.detail} <span className="mono faint">{h.file}</span></div>) : <><St kind="done" /> Clean</>}</dd>
          <dt>Secrets</dt><dd>{r.guard.secrets.length ? r.guard.secrets.map((s, i) => <div key={i}><St kind="fail" /> {s.kind} in <span className="mono">{s.file}:{s.line}</span></div>) : <><St kind="done" /> None found</>}</dd>
          <dt>Dependencies</dt><dd>{r.guard.deps ? <>{r.guard.deps.note}{r.guard.deps.changes.map((c) => <div key={c.name} className="mono faint">{c.change} {c.name}{c.vulnerabilities.length ? ` · ${c.vulnerabilities.length} known vulnerabilities` : ''}</div>)}</> : '—'}</dd></>}
        {r.review && <><dt>Review</dt><dd>{r.review.reviewer ? <>by {r.review.reviewerName ?? r.review.reviewer}: </> : null}{r.review.summary}{r.review.findings.map((f, i) => <div key={i} className={`finding ${f.severity === 'high' ? 'high' : ''}`}><b>{f.severity}</b> · <span className="mono">{f.file}:{f.line}</span> · {f.message}</div>)}</dd></>}
        {r.readiness && <><dt>Merge-readiness</dt><dd><b>{r.readiness.score}/100</b>{r.readiness.reasons.map((x, i) => <div key={i} className="faint"><St kind={x.ok ? 'done' : 'need'} /> {x.text}</div>)}</dd></>}
      </dl>
      {d.receipt && <Receipt receipt={d.receipt} />}
    </section>
  );
}

export function Receipt({ receipt }: { receipt: Record<string, any> }) {
  return (
    <div className="sig" style={{ display: 'block' }}>
      <b>Receipt</b>
      <dl className="kv" style={{ gridTemplateColumns: '150px 1fr', margin: '8px 0 0' }}>
        <dt>Result</dt><dd>{receipt.result}</dd>
        <dt>Time</dt><dd>{receipt.minutes} min{receipt.stages ? ` · ${Object.entries(receipt.stages as Record<string, number>).map(([k, v]) => `${k} ${v}s`).join(' · ')}` : ''}</dd>
        <dt>Cost</dt><dd>{(receipt.sources as { name: string; cost: string; usage?: string }[] | undefined)?.map((s) => <div key={s.name}>{s.name}: {s.cost}{s.usage ? ` · ${s.usage}` : ''}</div>) ?? '—'}</dd>
        <dt>Agent turns</dt><dd>{receipt.turns}</dd>
        <dt>Cache hits</dt><dd>{receipt.cacheHitRate ?? '—'}</dd>
        {receipt.pr && <><dt>Pull request</dt><dd><a href={receipt.pr} target="_blank" rel="noopener noreferrer">{receipt.pr}</a></dd></>}
      </dl>
    </div>
  );
}

function Stream({ events }: { events: Ev[] }) {
  const items = useMemo(() => {
    const out: { key: string; kind: string; text: string }[] = [];
    for (const e of events) {
      if (e.kind === 'text') {
        if (e.data.thought) continue;
        const prev = out.at(-1);
        if (prev && prev.kind === 'text') prev.text += e.data.text; else out.push({ key: `e${e.id}`, kind: 'text', text: String(e.data.text) });
      } else if (e.kind === 'tool') out.push({ key: `e${e.id}`, kind: 'tool', text: `${e.data.title}${e.data.status ? ` · ${e.data.status}` : ''}` });
      else if (e.kind === 'turn') out.push({ key: `e${e.id}`, kind: 'turn', text: `${e.data.label} (${e.data.agentName ?? e.data.agentId}${e.data.readOnly ? ', read-only' : ''})` });
      else if (e.kind === 'blocked') out.push({ key: `e${e.id}`, kind: 'blocked', text: `Blocked by your Bridge: ${e.data.what}` });
      else if (e.kind === 'permission') out.push({ key: `e${e.id}`, kind: 'ask', text: `Asked: ${e.data.title}` });
      else if (e.kind === 'error') out.push({ key: `e${e.id}`, kind: 'blocked', text: `Error: ${e.data.message}` });
      else if (e.kind === 'handoff') out.push({ key: `e${e.id}`, kind: 'turn', text: `Hand-off: ${e.data.from} → ${e.data.to} (${e.data.reason})` });
      else if (e.kind === 'evidence') out.push({ key: `e${e.id}`, kind: 'evidence', text: `Evidence: ${e.data.kind}` });
    }
    return out.slice(-400);
  }, [events]);
  const box = useRef<HTMLDivElement>(null);
  // Keep the newest event in view by scrolling the stream itself, never the page.
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [items.length]);
  return (
    <section className="card pad">
      <div className="sec-h"><h2>What the agents did</h2><span className="faint" style={{ fontSize: 12 }}>{events.length} events</span></div>
      <div ref={box} className="stream" style={{ maxHeight: 520, overflow: 'auto' }} aria-live="polite" tabIndex={0} role="region" aria-label="What the agents did">
        {items.length === 0 ? <p className="faint">Nothing yet.</p> : items.map((x) => (
          <div key={x.key} className={`ev ${x.kind}`} style={{ whiteSpace: 'pre-wrap', padding: '4px 0', fontSize: x.kind === 'text' ? 14 : 13, color: x.kind === 'text' ? undefined : 'var(--text-3)', borderTop: x.kind === 'turn' ? '1px solid var(--line)' : undefined, marginTop: x.kind === 'turn' ? 8 : 0, paddingTop: x.kind === 'turn' ? 8 : 4 }}>
            {x.kind === 'turn' ? <b>{x.text}</b> : x.kind === 'blocked' ? <><St kind="warn" /> {x.text}</> : x.text}
          </div>
        ))}
      </div>
    </section>
  );
}
