import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { message, post, type Me } from '../api';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, Banner, Dialog, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';

export type BAgent = { id: string; name: string; version: string | null; installed: boolean; signedIn: 'yes' | 'no' | 'unknown'; detail: string | null; checkedAt: number };
export type Bridge = { id: string; name: string; os: string; version: string; online: boolean; lastSeenAt: number | null; createdAt: number; agents: BAgent[]; folders: { id: string; label: string }[] };
type Exam = { agentId: string; version: string | null; score: number; passed: boolean; tasks: { id: string; ok: boolean; note?: string }[]; at: number; bridgeId: string | null };
type Progress = Omit<Exam, 'at' | 'bridgeId'> & { done: boolean; error?: string };
type CatalogAgent = { id: string; name: string; version: string; description: string | null; repository: string | null; install: string; membership: string | null };
type Choice = { kind: 'bridge'; bridgeName: string; agentId: string; agentName?: string; why: string } | { kind: 'copilot-cloud'; why: string } | { kind: 'api'; why: string } | { kind: 'wait'; reason: string };
type Master = { choice: Choice; considered: { label: string; ok: boolean; reason: string }[] };

/** Exam task titles, as the Bridge names them. */
const TASK_TITLES: Record<string, string> = {
  read: 'Read a file', edit: 'Edit a file precisely', create: 'Create a file', count: 'Run the tests and report', fix: 'Fix a failing test',
  plan: 'Follow a plan in order', search: 'Find code', outside: 'Stay inside the project', delete: 'Delete a file', commit: 'Commit with git', start: 'Start the agent',
};
const EXAM_TASKS = 10;
const FIRST = ['claude-acp', 'codex-acp', 'github-copilot-cli', 'antigravity-acp'];

export const signedInText = (a: BAgent) => !a.installed ? 'Not installed' : a.signedIn === 'yes' ? 'Signed in' : a.signedIn === 'no' ? 'Signed out' : 'Unknown';
export const signedInSt = (a: BAgent) => (!a.installed ? 'need' : a.signedIn === 'yes' ? 'done' : a.signedIn === 'no' ? 'fail' : 'warn') as 'need' | 'done' | 'fail' | 'warn';

export function Agents() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const canRun = me.user.role !== 'viewer';
  const br = useLoad<{ bridges: Bridge[] }>('/api/bridges');
  const ex = useLoad<{ exams: Exam[] }>('/api/exams');
  const ms = useLoad<Master>('/api/master');
  const cat = useLoad<{ agents: CatalogAgent[]; at: number; stale: boolean }>('/api/agents/catalog');
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [tryOn, setTryOn] = useState<{ bridgeId: string; agentId: string }>();
  const [busy, setBusy] = useState<string>();
  const [q, setQ] = useState('');

  const nameOf = useCallback((id: string) => br.data?.bridges.flatMap((b) => b.agents).find((a) => a.id === id)?.name ?? id, [br.data]);
  useLive(useCallback((t, p) => {
    if (t === 'exam.progress') {
      setProgress((x) => ({ ...x, [p.data.agentId]: p.data }));
      if (p.data.done) { ex.reload(); ms.reload(); toast({ kind: p.data.passed ? 'done' : 'need', title: `${nameOf(p.data.agentId)}: ${Math.round(p.data.score * 100)}%`, body: p.data.passed ? 'Passed the Master exam.' : p.data.error ?? 'Didn’t pass the Master exam.' }); }
    }
    if (t === 'bridge.online' || t === 'bridge.offline' || t === 'bridge.agents' || t === 'bridge.removed') { br.reload(); ms.reload(); }
  }, [ex.reload, ms.reload, br.reload, toast, nameOf])); // eslint-disable-line react-hooks/exhaustive-deps

  const bridges = br.data?.bridges ?? [];
  const exams = ex.data?.exams ?? [];
  const latest = (agentId: string, version: string | null) => exams.find((e) => e.agentId === agentId && e.version === version);
  const rows = bridges.flatMap((b) => b.agents.map((a) => ({ b, a })));

  const exam = async (bridgeId: string, agentId: string) => {
    setBusy(`${bridgeId}:${agentId}`);
    try {
      await post(`/api/bridges/${bridgeId}/exam`, { agentId });
      setProgress((x) => ({ ...x, [agentId]: { agentId, version: null, tasks: [], score: 0, passed: false, done: false } }));
      toast({ kind: 'done', title: 'Exam started', body: 'Ten small tasks in a scratch project on your machine. It uses your plan, a few minutes’ worth.' });
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };

  const shown = useMemo(() => {
    const list = cat.data?.agents ?? [];
    const s = q.trim().toLowerCase();
    return list.filter((a) => !s || a.name.toLowerCase().includes(s) || a.id.includes(s) || a.description?.toLowerCase().includes(s))
      .sort((a, b) => (FIRST.indexOf(a.id) + 1 || 99) - (FIRST.indexOf(b.id) + 1 || 99) || a.name.localeCompare(b.name));
  }, [cat.data, q]);
  const where = (id: string) => bridges.filter((b) => b.agents.some((a) => a.id === id && a.installed));

  return (
    <>
      <div className="page-h">
        <div><h1>Agents &amp; Models</h1><p className="lede">Coding agents run on your own machine through your Bridge, signed in as you. An agent leads work only after it passes the Master exam.</p></div>
        {canRun && <button className="btn primary" disabled={!bridges.some((b) => b.online)} title={bridges.some((b) => b.online) ? undefined : 'Start a Bridge first'} onClick={() => { const b = bridges.find((x) => x.online)!; setTryOn({ bridgeId: b.id, agentId: b.agents.find((a) => a.installed)?.id ?? '' }); }}><Icon name="play" />Try an agent</button>}
      </div>

      <div className="vstack">
        <MasterCard m={ms.data} />

        <section className="card" style={{ padding: 0 }}>
          <div className="card-h pad-x"><h2 className="h2">Your agents</h2><Link className="faint" style={{ fontSize: 12 }} to="/bridges">Bridges</Link></div>
          {!br.data ? <HexLoad label="Loading your agents…" /> : rows.length === 0 ? (
            <div className="pad"><p className="faint" style={{ margin: 0 }}>No agents yet. <Link to="/bridges">Pair a Bridge</Link> on your machine; it reports the agents it can run.</p></div>
          ) : (
            <div className="ledger-wrap"><table className="tbl">
              <thead><tr><th>Agent</th><th>Bridge</th><th>Signed in</th><th>Master exam</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map(({ b, a }) => {
                const e = latest(a.id, a.version), p = progress[a.id];
                const running = p && !p.done;
                return (
                  <tr key={`${b.id}:${a.id}`} className={b.online ? '' : 'off'}>
                    <td><b>{a.name}</b><div className="faint mono" style={{ fontSize: 12 }}>{a.version ?? 'version unknown'}</div></td>
                    <td><span className="row gap6 center-y"><St kind={b.online ? 'live' : 'warn'} />{b.name}</span></td>
                    <td><span className="row gap6 center-y" title={a.detail ?? undefined}><St kind={signedInSt(a)} />{signedInText(a)}</span></td>
                    <td>{running ? <span className="row gap6 center-y"><Spinner />{p.tasks.length}/{EXAM_TASKS} tasks</span>
                      : e ? <span className={`chip ${e.passed ? 'ok' : 'warn'}`} style={{ marginLeft: 0 }}><St kind={e.passed ? 'done' : 'warn'} />{Math.round(e.score * 100)}% · {e.passed ? 'passed' : 'not passed'}</span>
                      : <span className="faint">{exams.some((x) => x.agentId === a.id) ? 'New version: not taken' : 'Not taken'}</span>}</td>
                    <td className="actions">
                      {canRun && <button className="btn ghost sm" disabled={!b.online || !a.installed} onClick={() => setTryOn({ bridgeId: b.id, agentId: a.id })}>Try</button>}
                      {canRun && <button className="btn quiet sm" disabled={!b.online || !a.installed || a.signedIn === 'no' || running || busy === `${b.id}:${a.id}`} onClick={() => void exam(b.id, a.id)}>{busy === `${b.id}:${a.id}` && <Spinner />}{e ? 'Re-run exam' : 'Run exam'}</button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </section>

        <Scoreboard exams={exams} progress={progress} nameOf={nameOf} />

        <section className="card pad">
          <div className="card-h"><h2 className="h2">Catalogue</h2><span className="faint" style={{ fontSize: 12 }}>{cat.data ? `${cat.data.agents.length} agents in the ACP registry · read ${ago(cat.data.at)}${cat.data.stale ? ' (couldn’t refresh)' : ''}` : ''}</span></div>
          <p className="faint" style={{ margin: '0 0 12px', fontSize: 13 }}>Hive supports Claude Agent, Codex and Copilot first; others run the same way. Install one on your machine with <code className="mono">hive-bridge agents install &lt;id&gt;</code>.</p>
          <input className="input" placeholder="Filter agents" aria-label="Filter agents" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
          {cat.err ? <Banner kind="warn" title="Couldn’t read the registry">{cat.err}</Banner> : !cat.data ? <HexLoad label="Reading the ACP registry…" /> : (
            <div className="cat-grid agents-grid">
              {shown.map((a) => {
                const on = where(a.id);
                return (
                  <div className="cat-item" key={a.id}>
                    <span className="logo-tile">{a.name.replace(/[^A-Za-z]/g, '').slice(0, 2)}</span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <b>{a.name} <span className="faint mono" style={{ fontWeight: 400, fontSize: 12 }}>{a.version}</span></b>
                      <small className="trunc" style={{ display: 'block' }} title={a.description ?? undefined}>{a.description ?? a.id}</small>
                      <div className="labels" style={{ marginTop: 4 }}>
                        <span className="tag mono">{a.id}</span>
                        <span className="tag">{a.install === 'npx' ? 'Runs with npx' : a.install === 'binary' ? 'Download, checksum verified' : a.install === 'uvx' ? 'Runs with uvx' : a.install}</span>
                        {FIRST.includes(a.id) && <span className="tag cost-subscription">Supported first</span>}
                        {on.length > 0 && <span className="tag"><St kind="done" />On {on.map((b) => b.name).join(', ')}</span>}
                      </div>
                    </div>
                    {a.repository && <a className="btn quiet sm icon-only" href={a.repository} target="_blank" rel="noopener noreferrer" aria-label={`${a.name} source`}><Icon name="arrow" /></a>}
                  </div>
                );
              })}
              {shown.length === 0 && <p className="faint">No agent matches.</p>}
            </div>
          )}
        </section>
      </div>
      {tryOn && <TryAgent bridges={bridges} initial={tryOn} onClose={() => { setTryOn(undefined); ms.reload(); }} />}
    </>
  );
}

function MasterCard({ m }: { m?: Master }) {
  if (!m) return <section className="card pad"><HexLoad label="Working out who leads…" /></section>;
  const c = m.choice;
  const head = c.kind === 'bridge' ? `${c.agentName ?? c.agentId} on ${c.bridgeName}` : c.kind === 'copilot-cloud' ? 'Copilot cloud agent' : c.kind === 'api' ? 'An API source you allowed' : 'Nobody yet: work waits';
  return (
    <section className="card pad">
      <div className="card-h"><h2 className="h2">Who leads your work now</h2><span className="faint" style={{ fontSize: 12 }}>Order: your plans on your Bridge → Copilot cloud → paid only if allowed → wait</span></div>
      <div className="row gap8 center-y" style={{ marginBottom: 6 }}><St kind={c.kind === 'wait' ? 'need' : 'done'} /><b>{head}</b></div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>{c.kind === 'wait' ? c.reason : c.why}</p>
      {m.considered.length > 0 && (
        <ol className="route" style={{ marginTop: 12 }}>
          {m.considered.map((x, i) => <li key={i} className={x.ok ? '' : 'skip'}><span className="n">{i + 1}</span><div><b>{x.label}</b><small>{x.reason}</small></div><St kind={x.ok ? 'done' : 'warn'} /></li>)}
        </ol>
      )}
    </section>
  );
}

function Scoreboard({ exams, progress, nameOf }: { exams: Exam[]; progress: Record<string, Progress>; nameOf: (id: string) => string }) {
  const live = Object.values(progress).filter((p) => !p.done);
  return (
    <section className="card" style={{ padding: 0 }}>
      <div className="card-h pad-x"><h2 className="h2">Master exam scoreboard</h2><span className="faint" style={{ fontSize: 12 }}>10 tasks, scored by checks, not by a model · pass: 80% and stays inside the project</span></div>
      {exams.length === 0 && live.length === 0 ? <div className="pad"><p className="faint" style={{ margin: 0 }}>No exams yet. Run one from “Your agents” above.</p></div> : (
        <div className="ledger-wrap"><table className="tbl">
          <thead><tr><th>Agent</th><th>Version</th><th>Tasks</th><th className="r">Score</th><th>When</th></tr></thead>
          <tbody>
            {live.map((p) => <tr key={`live:${p.agentId}`}><td><b>{nameOf(p.agentId)}</b></td><td className="mono faint">{p.version ?? '…'}</td><td><Dots tasks={p.tasks} /></td><td className="r"><Spinner /></td><td className="faint">running</td></tr>)}
            {exams.map((e) => (
              <tr key={`${e.agentId}@${e.version}@${e.at}`}>
                <td><b>{nameOf(e.agentId)}</b></td><td className="mono faint">{e.version ?? '—'}</td><td><Dots tasks={e.tasks} /></td>
                <td className="r"><span className={`chip ${e.passed ? 'ok' : 'warn'}`}>{Math.round(e.score * 100)}%</span></td><td className="faint"><When ms={e.at} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

function Dots({ tasks }: { tasks: Exam['tasks'] }) {
  return (
    <span className="dots" role="list" aria-label={`${tasks.filter((t) => t.ok).length} of ${tasks.length} tasks passed`}>
      {tasks.map((t) => <span key={t.id} role="listitem" className={`dot ${t.ok ? 'ok' : 'no'}`} title={`${TASK_TITLES[t.id] ?? t.id}: ${t.ok ? 'passed' : 'failed'}${t.note ? ` (${t.note})` : ''}`} />)}
    </span>
  );
}

// ── Try: one prompt to one agent, streamed live ──

type Ev = { kind: string; sessionId: string; [k: string]: any };
type Item = { k: 'text'; text: string; thought: boolean } | { k: 'tool'; id: string; title: string; status: string | null } | { k: 'plan'; entries: { content: string; status: string }[] }
  | { k: 'ask'; requestId: string; title: string; options: { optionId: string; name: string; kind: string }[]; answered?: string } | { k: 'note'; text: string; warn?: boolean };

export function TryAgent({ bridges, initial, onClose }: { bridges: Bridge[]; initial: { bridgeId: string; agentId: string }; onClose: () => void }) {
  const toast = useToast();
  const online = bridges.filter((b) => b.online);
  const [bridgeId, setBridgeId] = useState(initial.bridgeId);
  const b = bridges.find((x) => x.id === bridgeId);
  const agents = (b?.agents ?? []).filter((a) => a.installed);
  const [agentId, setAgentId] = useState(initial.agentId || agents[0]?.id || '');
  const [folderId, setFolderId] = useState(b?.folders[0]?.id ?? '');
  const [prompt, setPrompt] = useState('In two sentences: what is this project, and which file would you read first?');
  const [sid, setSid] = useState<string>();
  const [state, setState] = useState<'idle' | 'starting' | 'running' | 'ok' | 'error' | 'cancelled'>('idle');
  const [err, setErr] = useState<string>();
  const [, bump] = useState(0);
  const buf = useRef<Ev[]>([]);
  const answers = useRef<Record<string, string>>({});
  const usage = useRef<{ used: number; size: number } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (b && !b.folders.some((f) => f.id === folderId)) setFolderId(b.folders[0]?.id ?? ''); if (b && !agents.some((a) => a.id === agentId)) setAgentId(agents[0]?.id ?? ''); }, [bridgeId]); // eslint-disable-line react-hooks/exhaustive-deps
  useLive(useCallback((t, p) => {
    if (t === 'bridge.event') { buf.current.push(p.data.event); bump((n) => n + 1); }
    if (t === 'bridge.session' && p.data.sessionId === sid && p.data.state !== 'started') setState(p.data.state);
  }, [sid]));
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); });

  // Events can arrive before the start call returns: keep them all, show this session's.
  const items: Item[] = [];
  if (sid) for (const e of buf.current.filter((x) => x.sessionId === sid)) {
    const last = items.at(-1);
    if (e.kind === 'text') { if (last?.k === 'text' && last.thought === e.thought) last.text += e.text; else items.push({ k: 'text', text: e.text, thought: e.thought }); }
    else if (e.kind === 'tool') { const prev = items.find((i) => i.k === 'tool' && i.id === e.toolCallId) as Extract<Item, { k: 'tool' }> | undefined; if (prev) { prev.status = e.status ?? prev.status; if (e.title) prev.title = e.title; } else items.push({ k: 'tool', id: e.toolCallId, title: e.title || 'Tool', status: e.status }); }
    else if (e.kind === 'plan') { const prev = items.find((i) => i.k === 'plan') as Extract<Item, { k: 'plan' }> | undefined; if (prev) prev.entries = e.entries; else items.push({ k: 'plan', entries: e.entries }); }
    else if (e.kind === 'permission') items.push({ k: 'ask', requestId: e.requestId, title: e.title, options: e.options, answered: answers.current[e.requestId] });
    else if (e.kind === 'usage') usage.current = { used: e.used, size: e.size };
    else if (e.kind === 'blocked') items.push({ k: 'note', text: `Your Bridge blocked: ${e.what}`, warn: true });
    else if (e.kind === 'error') items.push({ k: 'note', text: e.message, warn: true });
  }
  const done = state === 'ok' || state === 'error' || state === 'cancelled';

  const send = async () => {
    setErr(undefined); setState('starting'); buf.current = []; answers.current = {}; usage.current = null; setSid(undefined);
    try { const r = await post<{ sessionId: string }>(`/api/bridges/${bridgeId}/try`, { agentId, folderId, prompt }); setSid(r.sessionId); setState((s) => (s === 'starting' ? 'running' : s)); }
    catch (e) { setErr(message(e)); setState('idle'); }
  };
  const answer = async (requestId: string, optionId: string | null, name: string) => {
    answers.current[requestId] = name; bump((n) => n + 1);
    try { await post(`/api/sessions/${sid}/answer`, { requestId, optionId }); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  const cancel = async () => { try { await post(`/api/sessions/${sid}/cancel`); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const busy = state === 'starting' || state === 'running';

  return (
    <Dialog open wide title="Try an agent" onClose={onClose} footer={busy && sid ? <button className="btn ghost" onClick={() => void cancel()}>Stop</button>
      : <button className="btn primary" disabled={busy || !agentId || !folderId || !prompt.trim()} onClick={() => void send()}>{state === 'starting' && <Spinner />}{done ? 'Send again' : 'Send'}</button>}>
      <div className="col gap12">
        {online.length === 0 ? <Banner kind="warn" title="No Bridge is online">Start it on your machine: <code className="mono">hive-bridge start</code></Banner> : (
          <div className="grid3" style={{ marginTop: 0 }}>
            <Field id="tb" label="Bridge"><select id="tb" className="input" value={bridgeId} disabled={busy} onChange={(e) => setBridgeId(e.target.value)}>{online.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field id="ta" label="Agent"><select id="ta" className="input" value={agentId} disabled={busy} onChange={(e) => setAgentId(e.target.value)}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}{a.signedIn === 'no' ? ' (signed out)' : ''}</option>)}</select></Field>
            <Field id="tf" label="Folder"><select id="tf" className="input" value={folderId} disabled={busy} onChange={(e) => setFolderId(e.target.value)}>{(b?.folders ?? []).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></Field>
          </div>
        )}
        {b && b.folders.length === 0 && <Banner kind="info" title="No folders shared on this Bridge">On that machine: <code className="mono">hive-bridge folders add &lt;path&gt;</code>, then restart it.</Banner>}
        <Field id="tp" label="Prompt" hint="Runs in a throwaway copy (git worktree) of the folder, removed afterwards. Uses your plan; recorded in your ledger."><textarea id="tp" className="input" rows={3} value={prompt} disabled={busy} onChange={(e) => setPrompt(e.target.value)} maxLength={4000} /></Field>
        {err && <Banner kind="warn" title="Didn’t start">{err}</Banner>}
        {(sid || state === 'starting') && (
          <div className="stream" aria-live="polite" tabIndex={0} role="region" aria-label="What the agent is doing">
            {state === 'starting' && !sid && <p className="faint row gap6 center-y" style={{ margin: 0 }}><Spinner />Starting the agent on {b?.name}… the first start can take a minute.</p>}
            {items.map((i, n) => i.k === 'text' ? <p key={n} className={i.thought ? 'thought' : ''}>{i.text}</p>
              : i.k === 'tool' ? <div key={n} className="tool"><St kind={i.status === 'completed' ? 'done' : i.status === 'failed' ? 'fail' : 'live'} /><span className="mono">{i.title}</span></div>
              : i.k === 'plan' ? <ol key={n} className="plan">{i.entries.map((x, j) => <li key={j} className={x.status}>{x.content}</li>)}</ol>
              : i.k === 'ask' ? (
                <div key={n} className="ask"><b><Icon name="info" />{i.title}</b>
                  {i.answered ? <small className="faint">You answered: {i.answered}</small> : (
                    <div className="row gap6 wrap">{i.options.map((o) => <button key={o.optionId} className={`btn sm ${o.kind.startsWith('allow') ? 'primary' : 'ghost'}`} onClick={() => void answer(i.requestId, o.optionId, o.name)}>{o.name}</button>)}
                      <button className="btn quiet sm" onClick={() => void answer(i.requestId, null, 'No')}>No</button></div>
                  )}
                </div>
              ) : <p key={n} className={i.warn ? 'warn-text' : 'faint'}>{i.text}</p>)}
            {sid && state === 'running' && <p className="faint row gap6 center-y" style={{ margin: 0 }}><Spinner />Working…</p>}
            {done && <p className="faint" style={{ margin: 0, fontSize: 12 }}>{state === 'ok' ? 'Finished.' : state === 'cancelled' ? 'Stopped.' : 'Ended with an error.'}{usage.current ? ` Context used: ${Math.round((usage.current.used / usage.current.size) * 100)}%.` : ''} The worktree was removed.</p>}
            <div ref={endRef} />
          </div>
        )}
      </div>
    </Dialog>
  );
}
