import { BusyBees, HexSteps, RestingBee } from '../ui/Bees';
import { STAGES, STATE_TEXT, stateSt } from './Runs';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { del, get, message, patch, post, api, type Me } from '../api';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, Banner, Dialog, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { useLoad } from './Settings';

export type Rules = {
  allowedProviders: string[]; ciRequired: boolean; coverageFloor: number | null;
  merge: { mode: 'hold' } | { mode: 'auto'; maxLines: number }; healthUrl: string | null; maxWorkers: number; mergeMethod: 'squash' | 'merge' | 'rebase';
};
export type Project = {
  id: string; name: string; repo: string; defaultBranch: string; rules: Rules; sealedAt: number | null; createdAt: number; role: 'owner' | 'member' | 'viewer';
  myFolder: { bridgeId: string; folderId: string; label: string; bridge: string; online: boolean } | null;
};
type Repo = { installationId: number; account: string; fullName: string; defaultBranch: string; private: boolean };
type BridgeLite = { id: string; name: string; online: boolean; folders: { id: string; label: string }[] };

export function Projects() {
  const me = useOutletContext<Me>();
  const { data, err, reload } = useLoad<{ projects: Project[] }>('/api/projects');
  const [adding, setAdding] = useState(false);
  const canAdd = me.user.role !== 'viewer';
  if (err) return <Banner kind="warn" title="Couldn’t load projects">{err}</Banner>;
  const list = data?.projects ?? [];
  return (
    <>
      <div className="page-h">
        <div><h1>Projects</h1><p className="lede">A project is one GitHub repository and its rules. Your runs work in your own clone, through your own Bridge.</p></div>
        {canAdd && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />New project</button>}
      </div>
      {!data ? <HexLoad label="Loading projects…" /> : list.length === 0 ? (
        <section className="card pad empty-ring">
          <RestingBee />
          <b>No projects yet</b>
          <p className="faint">Install the Hive GitHub App on a repository (Admin panel → GitHub), share its clone on your Bridge, then make a project.</p>
          {canAdd && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />New project</button>}
        </section>
      ) : (
        <section className="card" style={{ padding: 0 }}>
          <div className="ledger-wrap"><table className="tbl">
            <thead><tr><th>Project</th><th>Repository</th><th>Your clone</th><th>Rules</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.id}>
                <td><Link to={`/projects/${p.id}`}><b>{p.name}</b></Link>{p.role !== 'owner' && <span className="chip">{p.role}</span>}</td>
                <td className="mono faint">{p.repo}</td>
                <td>{p.myFolder ? <><St kind={p.myFolder.online ? 'live' : 'warn'} /> {p.myFolder.label} <span className="faint">on {p.myFolder.bridge}</span></> : <span className="faint">Not set</span>}</td>
                <td className="faint">{p.rules.merge.mode === 'hold' ? 'You merge' : `Auto-merge ≤ ${p.rules.merge.maxLines} lines`}{p.sealedAt ? ' · sealed' : ''}</td>
                <td className="r"><Link className="btn quiet sm" to={`/projects/${p.id}`}>Open<Icon name="arrow" /></Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {adding && <NewProject onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </>
  );
}

export function NewProject({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const repos = useLoad<{ connected: boolean; repos: Repo[] }>('/api/github/repos');
  const br = useLoad<{ bridges: BridgeLite[] }>('/api/bridges');
  const [repo, setRepo] = useState('');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const r = repos.data?.repos.find((x) => x.fullName === repo);
  const folders = (br.data?.bridges ?? []).flatMap((b) => b.folders.map((f) => ({ key: `${b.id}:${f.id}`, label: `${f.label} on ${b.name}` })));
  const save = async () => {
    if (!r) return;
    setBusy(true);
    try {
      const [bridgeId, folderId] = folder ? folder.split(':') : [];
      const { id } = await post<{ id: string }>('/api/projects', { name: name.trim() || r.fullName.split('/')[1], repo: r.fullName, installationId: r.installationId, bridgeId, folderId });
      toast({ kind: 'done', title: 'Project created' }); onDone(); nav(`/projects/${id}`);
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  return (
    <Dialog open title="New project" onClose={onClose} footer={<button className="btn primary" disabled={!r || busy} onClick={() => void save()}>{busy && <Spinner />}Create project</button>}>
      {repos.err ? <Banner kind="warn" title="Couldn’t reach GitHub">{repos.err}</Banner>
        : !repos.data ? <HexLoad label="Asking GitHub for your repositories…" />
        : !repos.data.connected ? <Banner kind="info" title="Connect GitHub first">An owner connects the Hive GitHub App in <Link to="/settings/github">Admin panel → GitHub</Link>, then installs it on the repositories Hive may work on.</Banner>
        : repos.data.repos.length === 0 ? <Banner kind="info" title="No repositories yet">Install the Hive GitHub App on at least one repository, then come back.</Banner>
        : (
          <div className="col gap12">
            <Field id="np-repo" label="Repository"><select id="np-repo" className="input" value={repo} onChange={(e) => setRepo(e.target.value)}>
              <option value="">Choose…</option>
              {repos.data.repos.map((x) => <option key={x.fullName} value={x.fullName}>{x.fullName}{x.private ? ' (private)' : ''}</option>)}
            </select></Field>
            <Field id="np-name" label="Name" hint="Defaults to the repository’s name."><input id="np-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={r?.fullName.split('/')[1] ?? ''} /></Field>
            <Field id="np-folder" label="Your clone" hint="A folder shared on your Bridge that holds a clone of this repository. You can set it later."><select id="np-folder" className="input" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">Later</option>
              {folders.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select></Field>
          </div>
        )}
    </Dialog>
  );
}

const TABS = [['', 'Overview'], ['dossier', 'Dossier'], ['decisions', 'Decisions'], ['members', 'Members'], ['rules', 'Rules']] as const;

export function ProjectPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const tab = sp.get('tab') ?? '';
  const { data, err, reload } = useLoad<{ project: Project; members: { userId: string; role: string; username: string; displayName: string; hasFolder: boolean }[] }>(`/api/projects/${id}`);
  useCrumb(data?.project.name);
  if (err) return <Banner kind="warn" title="Couldn’t open this project">{err}</Banner>;
  if (!data) return <HexLoad label="Loading the project…" />;
  const p = data.project;
  return (
    <>
      <div className="page-h">
        <div><h1>{p.name}</h1><p className="lede"><span className="mono">{p.repo}</span> · {p.defaultBranch}{p.sealedAt ? <span className="chip ok"><Icon name="lock" size={12} />Sealed</span> : null}</p></div>
        {p.role !== 'viewer' && <Link className="btn primary" to={`/work/new?project=${p.id}`}><Icon name="plus" />New Work Order</Link>}
      </div>
      <nav className="tabs" aria-label="Project">
        {TABS.map(([k, label]) => <Link key={k} to={k ? `?tab=${k}` : '.'} className={tab === k ? 'active' : undefined} aria-current={tab === k ? 'page' : undefined}>{label}</Link>)}
      </nav>
      {tab === '' && <Overview p={p} reload={reload} />}
      {tab === 'dossier' && <Dossier p={p} />}
      {tab === 'decisions' && <Decisions p={p} />}
      {tab === 'members' && <Members p={p} members={data.members} reload={reload} />}
      {tab === 'rules' && <RulesTab p={p} reload={reload} />}
    </>
  );
}

function Overview({ p, reload }: { p: Project; reload: () => void }) {
  const toast = useToast();
  const br = useLoad<{ bridges: BridgeLite[] }>('/api/bridges');
  const [folder, setFolder] = useState('');
  const runs = useLoad<{ runs: { id: string; title: string; stage: string; state: string; startedAt: number; prNumber: number | null }[] }>(`/api/runs?project=${p.id}`);
  const folders = (br.data?.bridges ?? []).flatMap((b) => b.folders.map((f) => ({ key: `${b.id}:${f.id}`, label: `${f.label} on ${b.name}` })));
  const setIt = async () => {
    const [bridgeId, folderId] = folder.split(':');
    try { await api('PUT', `/api/projects/${p.id}/folder`, { bridgeId, folderId }); toast({ kind: 'done', title: 'Clone set' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <div className="vstack">
      <section className="card pad">
        <div className="sec-h"><h2>Your clone</h2></div>
        {p.myFolder
          ? <p style={{ margin: 0 }}><St kind={p.myFolder.online ? 'live' : 'warn'} /> <b>{p.myFolder.label}</b> on {p.myFolder.bridge} <span className="faint">· {p.myFolder.online ? 'online' : 'offline: run hive-bridge start'}</span></p>
          : <p className="faint" style={{ marginTop: 0 }}>Runs need a clone of {p.repo} shared on your Bridge.</p>}
        {p.role !== 'viewer' && (
          <div className="form-row" style={{ marginTop: 12 }}>
            <Field id="pf" label={p.myFolder ? 'Change clone' : 'Set clone'}><select id="pf" className="input" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">Choose a shared folder…</option>
              {folders.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select></Field>
            <button className="btn ghost" disabled={!folder} onClick={() => void setIt()}>Save</button>
          </div>
        )}
      </section>
      <section className="card" style={{ padding: 0 }}>
        <div className="card-h pad-x"><h2 className="h2">Runs</h2><Link className="faint" to={`/runs?project=${p.id}`} style={{ fontSize: 13 }}>All runs</Link></div>
        {!runs.data ? <HexLoad label="Loading runs…" /> : runs.data.runs.length === 0 ? <div className="pad"><p className="faint" style={{ margin: 0 }}>No runs yet. Write a Work Order to start one.</p></div> : (
          <div className="ledger-wrap"><table className="tbl runs-tbl proj-runs"><tbody>
            {runs.data.runs.slice(0, 8).map((r) => <tr key={r.id}><td><Link to={`/runs/${r.id}`}><b>{r.title}</b></Link></td><td><span className="stage-cell"><HexSteps at={STAGES.findIndex(([k]) => k === r.stage)} state={r.state} />{STAGES.find(([k]) => k === r.stage)?.[1] ?? r.stage}</span></td><td>{r.state === 'running' ? <BusyBees size={18} /> : <St kind={stateSt(r.state)} />} {STATE_TEXT[r.state] ?? r.state}</td><td className="faint mono">{r.prNumber ? `#${r.prNumber}` : ''}</td><td className="faint r"><When ms={r.startedAt} /></td></tr>)}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}

type Entry = { id: number; kind: string; text: string; runId: string | null; at: number };
function Dossier({ p }: { p: Project }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [entries, setEntries] = useState<Entry[]>();
  const load = useCallback(() => { get<{ entries: Entry[] }>(`/api/projects/${p.id}/dossier${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((r) => setEntries(r.entries), () => setEntries([])); }, [p.id, q]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useLive(useCallback((t) => { if (t.startsWith('run.')) load(); }, [load]));
  const add = async () => { try { await post(`/api/projects/${p.id}/dossier`, { text }); setText(''); load(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  return (
    <section className="card pad">
      <div className="form-row" style={{ marginBottom: 12 }}>
        <Field id="dq" label="Search the dossier"><input id="dq" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. cart, D-3, sealed" /></Field>
      </div>
      {p.role !== 'viewer' && <div className="form-row" style={{ marginBottom: 16 }}>
        <Field id="dn" label="Add a note"><input id="dn" className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} /></Field>
        <button className="btn ghost" disabled={!text.trim()} onClick={() => void add()}>Add</button>
      </div>}
      {!entries ? <HexLoad label="Loading…" /> : entries.length === 0 ? <p className="faint">Nothing here{q ? ' matches' : ' yet'}.</p> : (
        <ul className="rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {entries.map((e) => <li key={e.id}><span className="chip" style={{ marginLeft: 0 }}>{e.kind}</span><span style={{ flex: 1 }}>{e.text}{e.runId && <> · <Link to={`/runs/${e.runId}`}>run</Link></>}</span><span className="faint" style={{ fontSize: 12 }}><When ms={e.at} /></span></li>)}
        </ul>
      )}
    </section>
  );
}

type Decision = { id: number; number: number; title: string; body: string; runId: string | null; vetoedAt: number | null; vetoReason: string | null; at: number };
function Decisions({ p }: { p: Project }) {
  const toast = useToast();
  const d = useLoad<{ decisions: Decision[] }>(`/api/projects/${p.id}/decisions`);
  const [veto, setVeto] = useState<Decision>();
  const [reason, setReason] = useState('');
  const send = async () => {
    try { await post(`/api/projects/${p.id}/decisions/${veto!.number}/veto`, { reason }); toast({ kind: 'done', title: `D-${veto!.number} vetoed`, body: 'Runs built on it are flagged.' }); setVeto(undefined); setReason(''); d.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <section className="card pad">
      <p className="faint" style={{ marginTop: 0 }}>Numbered decisions the Master wrote while working. Veto one to flag the work built on it.</p>
      {!d.data ? <HexLoad label="Loading…" /> : d.data.decisions.length === 0 ? <p className="faint">No decisions yet.</p> : (
        <ul className="rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {d.data.decisions.map((x) => (
            <li key={x.id} style={{ alignItems: 'flex-start' }}>
              <b className="mono" style={{ minWidth: 40 }}>D-{x.number}</b>
              <div style={{ flex: 1 }}><b style={x.vetoedAt ? { textDecoration: 'line-through' } : undefined}>{x.title}</b><div className="faint" style={{ whiteSpace: 'pre-wrap' }}>{x.body}</div>{x.vetoedAt && <div className="chip warn" style={{ marginLeft: 0, marginTop: 6 }}>Vetoed: {x.vetoReason}</div>}</div>
              <span className="faint" style={{ fontSize: 12 }}><When ms={x.at} /></span>
              {p.role === 'owner' && !x.vetoedAt && <button className="btn quiet sm danger" onClick={() => setVeto(x)}>Veto</button>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!veto} title={`Veto D-${veto?.number ?? ''}`} onClose={() => setVeto(undefined)} footer={<button className="btn primary" disabled={!reason.trim()} onClick={() => void send()}>Veto</button>}>
        <Field id="vr" label="Why"><textarea id="vr" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Dialog>
    </section>
  );
}

function Members({ p, members, reload }: { p: Project; members: { userId: string; role: string; username: string; displayName: string; hasFolder: boolean }[]; reload: () => void }) {
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'member' | 'viewer'>('member');
  const add = async () => { try { await post(`/api/projects/${p.id}/members`, { username, role }); setUsername(''); toast({ kind: 'done', title: 'Added' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const remove = async (id: string) => { try { await del(`/api/projects/${p.id}/members/${id}`); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  return (
    <section className="card pad">
      <p className="faint" style={{ marginTop: 0 }}>Each member runs work with their own Bridge and their own memberships. Nobody uses anyone else’s.</p>
      <ul className="rows" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {members.map((m) => <li key={m.userId}><b style={{ flex: 1 }}>{m.displayName} <span className="faint mono">@{m.username}</span></b><span className="faint">{m.hasFolder ? 'clone set' : 'no clone yet'}</span><span className="chip">{m.role}</span>{p.role === 'owner' && m.role !== 'owner' && <button className="btn quiet sm danger" onClick={() => void remove(m.userId)}>Remove</button>}</li>)}
      </ul>
      {p.role === 'owner' && (
        <div className="form-row" style={{ marginTop: 16 }}>
          <Field id="mu" label="Username"><input id="mu" className="input" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field id="mr" label="Role"><select id="mr" className="input" value={role} onChange={(e) => setRole(e.target.value as 'member' | 'viewer')}><option value="member">Member</option><option value="viewer">Viewer</option></select></Field>
          <button className="btn ghost" disabled={!username.trim()} onClick={() => void add()}>Add</button>
        </div>
      )}
    </section>
  );
}

type Source = { id: string; provider: string; label: string; name: string };
function RulesTab({ p, reload }: { p: Project; reload: () => void }) {
  const toast = useToast();
  const kr = useLoad<{ entries: { id: string; provider: string; label: string; name?: string }[] }>('/api/keyring');
  const [r, setR] = useState<Rules>(p.rules);
  const [busy, setBusy] = useState(false);
  const owner = p.role === 'owner';
  useEffect(() => setR(p.rules), [p.rules]);
  const providers: Source[] = [...new Map((kr.data?.entries ?? []).map((e) => [e.provider, { id: e.id, provider: e.provider, label: e.label, name: e.name ?? e.provider }])).values()];
  const save = async () => {
    setBusy(true);
    try { await patch(`/api/projects/${p.id}`, { rules: r }); toast({ kind: 'done', title: 'Rules saved' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const seal = async (sealed: boolean) => { try { await post(`/api/projects/${p.id}/seal`, { sealed }); toast({ kind: 'done', title: sealed ? 'Sealed' : 'Unsealed' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const changed = JSON.stringify(r) !== JSON.stringify(p.rules);
  return (
    <div className="vstack">
      <section className="card pad">
        <div className="sec-h"><h2>Sources this project may use</h2></div>
        <p className="faint" style={{ marginTop: 0 }}>Work Orders on this project can only use these. Paid API sources still need the ₹0 guard’s permission.</p>
        {providers.length === 0 ? <p className="faint">Your Keyring is empty.</p> : providers.map((s) => (
          <label key={s.provider} className="row gap6" style={{ padding: '6px 0' }}>
            <input type="checkbox" disabled={!owner} checked={r.allowedProviders.includes(s.provider)} onChange={(e) => setR({ ...r, allowedProviders: e.target.checked ? [...r.allowedProviders, s.provider] : r.allowedProviders.filter((x) => x !== s.provider) })} />
            {s.name} <span className="faint">· {s.label}</span>
          </label>
        ))}
      </section>
      <section className="card pad">
        <div className="sec-h"><h2>Checks and merging</h2></div>
        <div className="col gap12">
          <Switch on={r.ciRequired} onChange={(v) => setR({ ...r, ciRequired: v })} label="CI must pass before review" disabled={!owner} />
          <Field id="cov" label="Coverage floor (%)" hint="Read from a CI check that reports “Coverage: 82%”. Empty = no floor."><input id="cov" className="input" type="number" min={0} max={100} disabled={!owner} value={r.coverageFloor ?? ''} onChange={(e) => setR({ ...r, coverageFloor: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <Field id="mm" label="Who merges"><select id="mm" className="input" disabled={!owner} value={r.merge.mode} onChange={(e) => setR({ ...r, merge: e.target.value === 'hold' ? { mode: 'hold' } : { mode: 'auto', maxLines: 200 } })}>
            <option value="hold">You, with hold-to-merge</option><option value="auto">Hive, when every check is clean (written rule)</option>
          </select></Field>
          {r.merge.mode === 'auto' && <Field id="ml" label="Auto-merge only under this many changed lines"><input id="ml" className="input" type="number" min={1} max={5000} disabled={!owner} value={r.merge.maxLines} onChange={(e) => setR({ ...r, merge: { mode: 'auto', maxLines: Number(e.target.value) || 1 } })} /></Field>}
          <Field id="mmeth" label="Merge method"><select id="mmeth" className="input" disabled={!owner} value={r.mergeMethod} onChange={(e) => setR({ ...r, mergeMethod: e.target.value as Rules['mergeMethod'] })}><option value="squash">Squash</option><option value="merge">Merge commit</option><option value="rebase">Rebase</option></select></Field>
          <Field id="hu" label="Health check after merge (optional)" hint="An https address Hive checks for 10 minutes after each merge."><input id="hu" className="input" disabled={!owner} value={r.healthUrl ?? ''} onChange={(e) => setR({ ...r, healthUrl: e.target.value.trim() || null })} placeholder="https://example.com/health" /></Field>
          <Field id="mw" label="Most workers per run"><select id="mw" className="input" disabled={!owner} value={r.maxWorkers} onChange={(e) => setR({ ...r, maxWorkers: Number(e.target.value) })}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? 'Master only' : n}</option>)}</select></Field>
        </div>
        {owner && <div className="row gap6" style={{ marginTop: 16 }}><button className="btn primary" disabled={!changed || busy} onClick={() => void save()}>{busy && <Spinner />}Save rules</button>{changed && <button className="btn quiet" onClick={() => setR(p.rules)}>Undo</button>}</div>}
      </section>
      {owner && (
        <section className="card pad">
          <div className="sec-h"><h2><Icon name="lock" />Seal</h2></div>
          <p className="faint" style={{ marginTop: 0 }}>{p.sealedAt ? `Sealed ${ago(p.sealedAt)}. Changing a rule asks you to confirm it’s you, and every change is written to the Dossier.` : 'Sealing makes rule changes ask you to confirm it’s you, and writes each change to the Dossier.'}</p>
          <button className="btn ghost" onClick={() => void seal(!p.sealedAt)}>{p.sealedAt ? 'Unseal' : 'Seal the rules'}</button>
        </section>
      )}
    </div>
  );
}
