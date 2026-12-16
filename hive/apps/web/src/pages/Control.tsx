import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useOutletContext, useSearchParams } from 'react-router';
import { api, del, get, ensureStepUp, message, patch, post, type Me } from '../api';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, Banner, bytes, CopyBox, Dialog, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { ActionTag, device, useLoad } from './Settings';
import '../styles/control.css';
import { Walkthrough } from '../ui/Walkthrough';
import { boxAppSteps, githubAppSteps } from '../guides/guides';
import { Logo } from '../ui/Logo';

const owner = (me: Me) => me.user.role === 'owner';

type Health = {
  version: string; node: string; uptimeS: number;
  cpu: { load: number; cores: number; alarm: boolean }; memory: { total: number; free: number; rss: number; used: number; alarm: boolean }; disk: { total: number; free: number; used: number; alarm: boolean };
  db: { bytes: number; users: number; sessions: number; events: number };
  hosting: { provider: string; endsOn: string; remindFrom: string; daysLeft: number | null; showReminder: boolean };
  cost: { allowPaid: boolean; paidSourcesOn: number; spentMonthUsd: number; spentMonthInr: number; fx: number; note: string };
};
const pct = (n: number) => `${Math.round(n * 100)}%`;
const up = (s: number) => s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`;

function Meter({ label, value, detail, alarm }: { label: string; value: number; detail: string; alarm: boolean }) {
  return (
    <div className="card pad meter-card">
      <div className="row between"><span className="l">{label}</span>{alarm ? <span className="chip warn"><St kind="warn" />Over 70%</span> : <span className="chip ok"><St kind="done" />OK</span>}</div>
      <div className="big num">{pct(value)}</div>
      <div className={`meter ${alarm ? 'hot' : ''}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><i style={{ width: pct(Math.min(1, value)) }} /></div>
      <small className="faint">{detail}</small>
    </div>
  );
}

export function Overview() {
  const { data, err } = useLoad<Health>('/api/admin/health');
  if (err) return <Banner kind="warn" title="Couldn’t load health">{err}</Banner>;
  if (!data) return <HexLoad label="Checking the server…" />;
  const h = data.hosting;
  return (
    <div className="vstack">
      {h.showReminder && <Banner kind="warn" title={`Free hosting ends in ${h.daysLeft} days`}>{h.provider} ends on {h.endsOn}. Plan the move before then (Instance tab has the date).</Banner>}
      <div className="grid3">
        <Meter label="CPU" value={data.cpu.load} detail={`${data.cpu.cores} cores · 1-min load`} alarm={data.cpu.alarm} />
        <Meter label="Memory" value={data.memory.used} detail={`${bytes(data.memory.total - data.memory.free)} of ${bytes(data.memory.total)} · Hive ${bytes(data.memory.rss)}`} alarm={data.memory.alarm} />
        <Meter label="Disk" value={data.disk.used} detail={`${bytes(data.disk.free)} free of ${bytes(data.disk.total)}`} alarm={data.disk.alarm} />
      </div>
      <div className="grid3">
        <div className="card pad"><div className="row between"><span className="l">₹0 guard</span>{data.cost.allowPaid ? <span className="chip warn"><St kind="warn" />Paid allowed</span> : <span className="chip ok"><St kind="done" />On</span>}</div><div className="big num">₹{data.cost.spentMonthInr.toLocaleString('en-IN')}</div><small className="faint">{data.cost.note} This month: ${data.cost.spentMonthUsd.toFixed(2)}.</small></div>
        <div className="card pad"><span className="l">Hosting</span>{h.daysLeft === null
          ? <><div className="big unset">Not set</div><small className="faint"><Link to="/admin#server">Add where Hive runs</Link> to get a reminder before free hosting ends.</small></>
          : <><div className="big num">{h.daysLeft} <small>days</small></div><small className="faint">{h.provider || 'Hosting'} · free until {h.endsOn}</small></>}</div>
        <div className="card pad"><span className="l">Database</span><div className="big num">{bytes(data.db.bytes)}</div><small className="faint">{data.db.users} people · {data.db.sessions} sessions · {data.db.events} events</small></div>
      </div>
      <VersionCard />
      <p className="faint mono" style={{ fontSize: 12 }}>Hive {data.version} · Node {data.node} · up {up(data.uptimeS)}</p>
    </div>
  );
}

type Ver = { version: string; running: string | null; branch: string | null; repo: string | null; newest: { sha: string; at: string | null; message: string } | null; state: 'current' | 'pending' | 'failed' | 'unknown' | 'unmanaged'; startedAt: number };
const short = (sha: string | null | undefined) => sha ? sha.slice(0, 7) : '—';
const VSTATE: Record<Ver['state'], { chip: string; st?: 'done' | 'live' | 'fail' | 'warn'; word: string; note: string }> = {
  current: { chip: 'ok', st: 'done', word: 'Up to date', note: 'The server runs the newest version on its branch.' },
  pending: { chip: '', st: 'live', word: 'Update coming', note: 'The server checks every 5 minutes, builds the new version next to the running one, then switches.' },
  failed: { chip: 'warn', st: 'fail', word: 'Update failed', note: 'The newest version didn’t build or start, so the server went back to the running one. It retries when a newer version lands.' },
  unknown: { chip: 'warn', st: 'warn', word: 'Can’t check', note: 'GitHub couldn’t be reached just now, so the newest version is unknown.' },
  unmanaged: { chip: '', word: 'Not managed', note: 'This server wasn’t installed with deploy/setup.sh, so it doesn’t update itself.' },
};
function VersionCard() {
  const { data, err } = useLoad<Ver>('/api/admin/version');
  if (err) return <Banner kind="warn" title="Couldn’t check the version">{err}</Banner>;
  if (!data) return <HexLoad label="Checking the version…" rows={2} />;
  const k = VSTATE[data.state];
  return (
    <section className="card pad">
      <div className="sec-h"><h2>Version</h2><span className={`chip ${k.chip}`}>{k.st && <St kind={k.st} />}{k.word}</span></div>
      <dl className="kv ver-kv">
        <dt>Running</dt><dd className="mono">{short(data.running)}{data.branch && <span className="faint"> · {data.branch}</span>} <small className="faint">· started <When ms={data.startedAt} /></small></dd>
        <dt>Newest</dt><dd className="mono">{data.newest ? (data.repo ? <a href={`https://github.com/${data.repo}/commit/${data.newest.sha}`} target="_blank" rel="noopener">{short(data.newest.sha)}</a> : short(data.newest.sha)) : '—'}{data.newest?.at && <small className="faint"> · <When ms={Date.parse(data.newest.at)} /></small>}</dd>
        {data.newest && <><dt>Change</dt><dd className="trunc" title={data.newest.message}>{data.newest.message}</dd></>}
      </dl>
      <small className="faint">{k.note}</small>
    </section>
  );
}

type User = { id: string; username: string; displayName: string; role: Me['user']['role']; createdAt: number; disabledAt: number | null; pendingAt?: number | null; bannedAt?: number | null; banReason?: string | null; passkeys: number; lastSeenAt: number | null };
type Inv = { id: string; role: string; note: string | null; createdBy: string; createdAt: number; expiresAt: number; status: string };
export function Members() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const users = useLoad<{ users: User[] }>('/api/admin/users');
  const invs = useLoad<{ invites: Inv[] }>('/api/invites');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ role: 'member', note: '', days: 7 });
  const [link, setLink] = useState<string>();
  const [manage, setManage] = useState<User>();
  useLive(useCallback((t) => { if (t === 'member.joined' || t === 'member.waiting') { users.reload(); invs.reload(); } }, [users.reload, invs.reload])); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); toast({ kind: 'done', title: done }); users.reload(); invs.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const roles = owner(me) ? ['admin', 'member', 'viewer'] : ['member', 'viewer'];
  const signup = useLoad<{ open: boolean; mode: 'invite' | 'open' | 'approval' }>('/api/signup');
  const waiting = users.data?.users.filter((u) => u.pendingAt) ?? [];
  const people = users.data?.users.filter((u) => !u.pendingAt) ?? [];
  const ban = (u: User) => { const reason = prompt(`Ban ${u.displayName}? They’re signed out everywhere, and their email can’t sign up again. Reason (optional, only admins see it):`, ''); if (reason !== null) void act(() => post(`/api/admin/users/${u.id}/ban`, { reason }), 'Banned'); };

  return (
    <div className="vstack">
      {signup.data && (
        <section className="card pad mem-join">
          <div><b>{signup.data.mode === 'open' ? 'Open sign-up' : signup.data.mode === 'approval' ? 'Open, with approval' : 'Invite only'}</b>
            <small className="faint">{signup.data.mode === 'open' ? 'Anyone can make a member account.' : signup.data.mode === 'approval' ? 'Anyone can ask; you approve each account below.' : 'People join with an invite link you send or a team join code.'}</small></div>
          <a className="btn quiet sm" href="#signin">Change</a>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="card mem-wait" aria-labelledby="mem-wait-h">
          <div className="sec-h pad-x"><h2 id="mem-wait-h">Waiting for approval <span className="faint">{waiting.length}</span></h2></div>
          <ul className="rows">{waiting.map((u) => (
            <li key={u.id}><Icon name="user" /><div className="grow"><b>{u.displayName}</b><small className="faint">@{u.username} · asked {ago(u.pendingAt)}</small></div>
              <button className="btn primary sm" onClick={() => void act(() => post(`/api/admin/users/${u.id}/approve`), `${u.displayName} can sign in now`)}>Approve</button>
              <button className="btn quiet sm" onClick={() => confirm(`Turn down ${u.displayName}? Their account is deleted.`) && void act(() => post(`/api/admin/users/${u.id}/decline`), 'Turned down')}>Turn down</button></li>
          ))}</ul>
        </section>
      )}
      <section className="card">
        <div className="sec-h pad-x"><h2>People</h2><button className="btn primary sm" onClick={() => { setLink(undefined); setF({ role: 'member', note: '', days: 7 }); setOpen(true); }}><Icon name="plus" />Invite</button></div>
        {!users.data ? <HexLoad label="Loading people…" /> : (
          <table className="tbl">
            <thead><tr><th>Person</th><th>Role</th><th>Passkeys</th><th>Last active</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{people.map((u) => {
              const self = u.id === me.user.id, locked = u.role === 'owner' || self;
              return (
                <tr key={u.id} className={u.disabledAt ? 'off' : ''}>
                  <td><b>{u.displayName}</b><small className="faint"> @{u.username}{self && ' · you'}</small></td>
                  <td>{locked ? <span className="chip" style={{ textTransform: 'capitalize' }}>{u.role}</span> : (
                    <select className="input sm" aria-label={`Role for ${u.displayName}`} value={u.role} onChange={(e) => void act(() => patch(`/api/admin/users/${u.id}`, { role: e.target.value }), 'Role changed')}>
                      {(owner(me) ? ['admin', 'member', 'viewer'] : u.role === 'admin' ? ['admin'] : ['member', 'viewer']).map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>)}</td>
                  <td className="num">{u.passkeys}</td>
                  <td className="faint">{u.bannedAt ? <span className="bad-t" title={u.banReason ?? undefined}>Banned</span> : u.disabledAt ? 'Disabled' : ago(u.lastSeenAt)}</td>
                  <td className="actions">{mayManage(me, u) && <button className="btn quiet sm" onClick={() => setManage(u)}>Manage</button>}{!locked && (u.bannedAt
                    ? <button className="btn quiet sm" onClick={() => void act(() => post(`/api/admin/users/${u.id}/unban`), 'Ban lifted')}>Lift ban</button>
                    : u.disabledAt
                    ? <button className="btn quiet sm" onClick={() => void act(() => post(`/api/admin/users/${u.id}/enable`), 'Enabled')}>Enable</button>
                    : <button className="btn quiet sm danger" onClick={() => confirm(`Disable ${u.displayName}? They’re signed out everywhere.`) && void act(() => post(`/api/admin/users/${u.id}/disable`), 'Disabled')}>Disable</button>)}{!locked && !u.bannedAt && <button className="btn quiet sm danger" onClick={() => ban(u)}>Ban</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </section>
      <section className="card">
        <div className="sec-h pad-x"><h2>Invites</h2></div>
        {!invs.data ? <HexLoad label="Loading invites…" /> : invs.data.invites.length === 0 ? <p className="empty pad">No invites yet.</p> : (
          <table className="tbl">
            <thead><tr><th>Role</th><th>Note</th><th>By</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{invs.data.invites.map((i) => (
              <tr key={i.id}><td style={{ textTransform: 'capitalize' }}>{i.role}</td><td>{i.note ?? <span className="faint">—</span>}</td><td className="faint">{i.createdBy}</td>
                <td><span className={`chip ${i.status === 'open' ? 'ok' : ''}`}>{i.status === 'open' ? `Open · ends ${new Date(i.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : i.status}</span></td>
                <td className="actions">{i.status === 'open' && <button className="btn quiet sm danger" onClick={() => void act(() => del(`/api/invites/${i.id}`), 'Invite revoked')}>Revoke</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
      {manage && users.data && <ManagePerson key={manage.id} person={manage} people={users.data.users} onClose={() => setManage(undefined)} onDeleted={() => { setManage(undefined); users.reload(); }} />}
      <Dialog open={open} title={link ? 'Send this link' : 'Invite someone'} onClose={() => setOpen(false)}
        footer={link ? <button className="btn primary" onClick={() => setOpen(false)}>Done</button> : <button className="btn primary" onClick={async () => { try { const r = await post<{ url: string }>('/api/invites', { role: f.role, note: f.note.trim() || undefined, days: f.days }); setLink(r.url); invs.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Create link</button>}>
        {link ? (<><p className="faint">Anyone with this link can join once, as <b>{f.role}</b>. It works for {f.days} days. Hive doesn’t send email, so share it yourself.</p><CopyBox value={link} label="invite link" /></>) : (
          <div className="col gap12">
            <Field id="ir" label="Role"><select id="ir" className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{r[0]!.toUpperCase() + r.slice(1)}</option>)}</select></Field>
            <Field id="in" label="Note (optional)" hint="Only admins see it, e.g. who it’s for."><input id="in" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={80} /></Field>
            <Field id="id" label="Works for"><select id="id" className="input" value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}</select></Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Who I may act on: nobody acts on the owner or themself here; only the owner acts on admins. */
const mayManage = (me: Me, u: User) => u.id !== me.user.id && u.role !== 'owner' && (u.role !== 'admin' || owner(me));

type PersonSession = { id: string; createdAt: number; lastSeenAt: number; method: string; userAgent: string | null; ip: string | null };
type Moved = { handedTo: string; projects: number; workOrders: number; runs: number; playbooks: number };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One person: their sessions, an export of their data, and deletion with a hand-over of their work. */
function ManagePerson({ person: u, people, onClose, onDeleted }: { person: User; people: User[]; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const ss = useLoad<{ sessions: PersonSession[] }>(`/api/admin/users/${u.id}/sessions`);
  const heirs = people.filter((p) => p.id !== u.id && !p.disabledAt && (p.role === 'member' || p.role === 'admin' || p.role === 'owner'));
  const [busy, setBusy] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [handTo, setHandTo] = useState('');
  const [typed, setTyped] = useState('');
  const [moved, setMoved] = useState<Moved>();
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); } };
  if (moved) return (
    <Dialog open title={`${u.displayName} was deleted`} onClose={onDeleted} footer={<button className="btn primary" onClick={onDeleted}>Done</button>}>
      <p>Their work now belongs to <b>@{moved.handedTo}</b>:</p>
      <ul className="moved-list num">
        <li>{plural(moved.projects, 'project')}</li><li>{plural(moved.workOrders, 'Work Order')}</li><li>{plural(moved.runs, 'run')}</li>
        <li>{plural(moved.playbooks, 'Playbook')}{moved.playbooks > 0 && <small className="faint"> · off until @{moved.handedTo} signs them</small>}</li>
      </ul>
      <p className="faint">Their sessions, passkeys, keys and personal settings are gone.</p>
    </Dialog>
  );
  if (deleting) return (
    <Dialog open title={`Delete ${u.displayName}?`} onClose={() => setDeleting(false)}
      footer={<><button className="btn ghost" onClick={() => setDeleting(false)}>Back</button>
        <button className="btn danger" disabled={!handTo || typed !== u.username || busy === 'del'} onClick={() => void run('del', async () => { setMoved(await api<Moved>('DELETE', `/api/admin/users/${u.id}`, { handTo })); })}>{busy === 'del' ? <Spinner /> : null}Delete for good</button></>}>
      <div className="col gap12">
        <p>Their active runs stop, they’re signed out everywhere, and their account, passkeys and keys are deleted. This can’t be undone. Export their data first if you may need it.</p>
        {heirs.length === 0 ? <Banner kind="warn" title="Nobody can take over">Their projects need a new owner: an active member or admin. Invite one first.</Banner> : (
          <Field id="heir" label="Hand their work to" hint="Projects, Work Orders and runs move to this person. Playbooks move too, switched off until they sign them.">
            <select id="heir" className="input" value={handTo} onChange={(e) => setHandTo(e.target.value)}>
              <option value="">Choose a person…</option>
              {heirs.map((p) => <option key={p.id} value={p.id}>{p.displayName} (@{p.username}, {p.role})</option>)}
            </select>
          </Field>
        )}
        <Field id="cfu" label={`Type ${u.username} to confirm`}><input id="cfu" className="input mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} autoCapitalize="none" /></Field>
      </div>
    </Dialog>
  );
  return (
    <Dialog open wide title={`Manage ${u.displayName}`} onClose={onClose}>
      <div className="col gap16">
        <p className="faint">@{u.username} · <span style={{ textTransform: 'capitalize' }}>{u.role}</span> · joined <When ms={u.createdAt} />{u.disabledAt ? ' · disabled' : ''}</p>
        <section>
          <div className="sec-h"><h2>Signed-in devices</h2>
            {(ss.data?.sessions.length ?? 0) > 1 && <button className="btn ghost sm" disabled={busy === 'all'} onClick={() => void run('all', async () => { const r = await post<{ ended: number }>(`/api/admin/users/${u.id}/sessions/end-all`); toast({ kind: 'done', title: `Signed out of ${r.ended} device${r.ended === 1 ? '' : 's'}` }); ss.reload(); })}>{busy === 'all' ? <Spinner /> : <Icon name="logout" />}Sign out everywhere</button>}
          </div>
          {ss.err ? <Banner kind="warn" title="Couldn’t load their devices">{ss.err}</Banner> : !ss.data ? <HexLoad label="Loading devices…" rows={2} /> : ss.data.sessions.length === 0 ? <p className="empty">Not signed in anywhere.</p> : (
            <ul className="rows">
              {ss.data.sessions.map((s) => (
                <li key={s.id}>
                  <St kind="done" />
                  <div className="grow"><b>{device(s.userAgent)}</b><small>{s.method} · {s.ip ?? 'unknown IP'} · active <When ms={s.lastSeenAt} /></small></div>
                  <button className="btn quiet sm" disabled={busy === s.id} onClick={() => void run(s.id, async () => { await del(`/api/admin/users/${u.id}/sessions/${s.id}`); toast({ kind: 'done', title: 'Signed out' }); ss.reload(); })}>{busy === s.id ? <Spinner /> : null}Sign out</button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <div className="sec-h"><h2>Their data</h2></div>
          <p className="faint" style={{ margin: '0 0 12px' }}>A JSON file of everything they own. Passwords, keys and tokens are listed but not included.</p>
          <button className="btn ghost sm" disabled={busy === 'exp'} onClick={() => void run('exp', async () => { if (await ensureStepUp()) location.href = `/api/admin/users/${u.id}/export`; })}><Icon name="download" />Export</button>
        </section>
        <section className="card pad danger-zone">
          <h3><St kind="fail" />Delete this person</h3>
          <p className="faint">Their shared work goes to someone you choose; everything personal is deleted.</p>
          <button className="btn danger sm" onClick={() => { setHandTo(''); setTyped(''); setDeleting(true); }}>Delete…</button>
        </section>
      </div>
    </Dialog>
  );
}

type Entry = { id: number; at: number; action: string; target: string | null; ip: string | null; actor: string | null; detail: string | null };
const KINDS: [string, string][] = [['', 'Everything'], ['auth.', 'Sign-ins'], ['user.', 'People'], ['admin.', 'Admin settings'], ['invite', 'Invites'], ['keyring.', 'Keys'], ['backup', 'Backups'], ['retention', 'Retention'], ['ext', 'Extensions']];
export function Audit() {
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [more, setMore] = useState<Entry[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const q = new URLSearchParams({ limit: '100', ...(action && { action }), ...(actor && { actor }), ...(day.test(from) && { from }), ...(day.test(to) && { to }) }).toString();
  const { data, reload } = useLoad<{ entries: Entry[]; next: number | null }>(`/api/admin/audit?${q}`);
  useEffect(() => { setMore([]); setNext(data?.next ?? null); }, [data]);
  useLive(useCallback((t) => { if (t === 'audit') reload(); }, [reload]));
  const loadMore = async () => { if (!next) return; setLoading(true); try { const r = await get<{ entries: Entry[]; next: number | null }>(`/api/admin/audit?${q}&before=${next}`); setMore((m) => [...m, ...r.entries]); setNext(r.next); } finally { setLoading(false); } };
  const rows = [...(data?.entries ?? []), ...more];
  const known = KINDS.some(([k]) => k === action);
  return (
    <section className="card">
      <div className="sec-h pad-x"><h2>Audit log</h2><span className="faint">Everything anyone did, newest first. It can’t be edited.</span></div>
      <div className="filters pad-x">
        <select className="input sm" aria-label="Kind of action" value={known ? action : '*'} onChange={(e) => setAction(e.target.value === '*' ? action : e.target.value)}>
          {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          {!known && <option value="*">Starts with “{action}”</option>}
        </select>
        <input className="input sm" placeholder="Action starts with…" aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)} />
        <input className="input sm" placeholder="Username" aria-label="Filter by person" value={actor} onChange={(e) => setActor(e.target.value)} autoCapitalize="none" spellCheck={false} />
        <span className="date-range">
        <label className="date-f"><span>From</span><input type="date" className="input sm" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="date-f"><span>To</span><input type="date" className="input sm" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        {(from || to || action || actor) && <button className="btn quiet sm" onClick={() => { setFrom(''); setTo(''); setAction(''); setActor(''); }}>Clear</button>}
        </span>
        <span className="grow" />
        <a className="btn ghost sm" href={`/api/admin/audit?${q.replace('limit=100', 'limit=1000')}&format=csv`}><Icon name="download" />Export CSV</a>
      </div>
      {!data ? <HexLoad label="Loading audit log…" /> : rows.length === 0 ? <p className="empty pad">Nothing matches.</p> : (<>
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>From</th></tr></thead>
          <tbody>{rows.map((e) => <tr key={e.id}><td className="faint" title={new Date(e.at).toLocaleString()}><When ms={e.at} /></td><td>{e.actor ? <button className="btn quiet sm" style={{ padding: '0 6px', margin: '-8px -6px', height: 'auto', minHeight: 40, minWidth: 40 }} title={`Only ${e.actor}`} onClick={() => setActor(e.actor!)}>{e.actor}</button> : <span className="faint">system</span>}</td><td><ActionTag a={e.action} /></td><td className="mono faint trunc">{e.target ?? '—'}</td><td className="mono faint">{e.ip ?? '—'}</td></tr>)}</tbody>
        </table>
        <div className="adm-foot"><span className="faint" style={{ fontSize: 13 }}>{rows.length} shown</span>{next && <button className="btn ghost sm" disabled={loading} onClick={() => void loadMore()}>{loading ? <Spinner /> : null}Load older</button>}</div>
      </>)}
    </section>
  );
}

type Backup = { id: string; at: number; file: string; bytes: number; sha256: string; kind: 'nightly' | 'manual'; verifiedAt: number | null };
export function Backups() {
  const toast = useToast();
  const { data, reload } = useLoad<{ backups: Backup[]; pullToken: boolean }>('/api/admin/backups');
  const [busy, setBusy] = useState<string>();
  const [secret, setSecret] = useState<{ title: string; value: string; note: string }>();
  useLive(useCallback((t) => { if (t.startsWith('backup.')) reload(); }, [reload]));
  const act = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); } };
  const last = data?.backups[0];
  return (
    <div className="vstack">
      {data && (!last || Date.now() - last.at > 36 * 3600e3) && <Banner kind="warn" title="No backup in the last day">Make one now. Nightly backups run at 02:30 server time.</Banner>}
      <section className="card">
        <div className="sec-h pad-x"><h2>Backups</h2>
          <button className="btn primary sm" disabled={busy === 'new'} onClick={() => void act('new', async () => { await post('/api/admin/backups'); toast({ kind: 'done', title: 'Backup made and encrypted' }); })}>{busy === 'new' ? <Spinner /> : <Icon name="plus" />}Back up now</button>
        </div>
        {!data ? <HexLoad label="Loading backups…" /> : data.backups.length === 0 ? <p className="empty pad">No backups yet.</p> : (
          <table className="tbl">
            <thead><tr><th>When</th><th>Kind</th><th>Size</th><th>Restore test</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{data.backups.map((b) => (
              <tr key={b.id}><td title={new Date(b.at).toLocaleString()}><When ms={b.at} /></td><td style={{ textTransform: 'capitalize' }}>{b.kind}</td><td className="num">{bytes(b.bytes)}</td>
                <td>{b.verifiedAt ? <span className="chip ok"><St kind="done" />Passed <When ms={b.verifiedAt} /></span> : <span className="faint">Not tested</span>}</td>
                <td className="actions">
                  <button className="btn quiet sm" disabled={busy === b.id} onClick={() => void act(b.id, async () => { const r = await post<{ ok: boolean; reason?: string }>(`/api/admin/backups/${b.id}/verify`); toast(r.ok ? { kind: 'done', title: 'Restore test passed' } : { kind: 'fail', title: 'Restore test failed', body: r.reason }); })}>{busy === b.id ? <Spinner /> : null}Test restore</button>
                  <button className="btn quiet sm" onClick={() => void act('dl' + b.id, async () => { if (await ensureStepUp()) location.href = `/api/admin/backups/${b.id}/download`; })}><Icon name="download" />Download</button>
                </td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <div className="grid2">
        <section className="card pad"><h3><Icon name="key" />Recovery kit</h3><p className="faint">The instance key opens your backups. Keep it somewhere safe, away from this server. Without it, backups can’t be read.</p>
          <button className="btn ghost sm" onClick={() => void act('kit', async () => { const r = await post<{ instanceKey: string; note: string }>('/api/admin/recovery-kit'); setSecret({ title: 'Instance key', value: r.instanceKey, note: r.note }); })}>Show instance key</button></section>
        <section className="card pad"><h3><Icon name="download" />Pull to your computer</h3><p className="faint">{data?.pullToken ? 'A pull token exists. Making a new one stops the old one.' : 'Make a token to fetch the newest backup with curl. Your Bridge will use it from phase 4.'}</p>
          <button className="btn ghost sm" onClick={() => void act('pull', async () => { const r = await post<{ token: string; example: string }>('/api/admin/backups/pull-token'); setSecret({ title: 'Backup pull command', value: r.example, note: 'Shown once. Run it on your computer to save the newest backup.' }); })}>{data?.pullToken ? 'Make a new token' : 'Make a pull token'}</button></section>
      </div>
      <Dialog open={!!secret} title={secret?.title ?? ''} onClose={() => setSecret(undefined)}>{secret && <><p className="faint">{secret.note}</p><CopyBox value={secret.value} label={secret.title} /></>}</Dialog>
    </div>
  );
}

type AddrCheck = { origin: string; checkedAt: number; webhook: 'ok' | 'fixed' | 'error'; was?: string; error?: string };
type Gh = { connected: false } | { connected: true; id: number; slug: string; owner: string; htmlUrl: string; installUrl: string; createdAt: number;
  settingsUrl: string; orgSettingsUrl: string | null; addresses: { webhook: string; setupUrl: string; callbackUrl: string }; check: AddrCheck | null };
export function GitHub() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const [params] = useSearchParams();
  const { data, reload } = useLoad<Gh>('/api/admin/github');
  const [org, setOrg] = useState('');
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      const r = await post<{ action: string; manifest: unknown }>('/api/admin/github/manifest', { org: org.trim() || undefined });
      // GitHub's manifest flow needs a real form POST to github.com.
      const form = Object.assign(document.createElement('form'), { method: 'post', action: r.action });
      form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: 'manifest', value: JSON.stringify(r.manifest) }));
      document.body.append(form); form.submit();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); setBusy(false); }
  };
  if (!data) return <HexLoad label="Checking GitHub…" />;
  return (
    <div className="vstack">
      {params.get('connected') && data.connected && <Banner kind="info" title="GitHub App created">Now install it on the repositories Hive may work on.</Banner>}
      <section className="card pad">
        <div className="sec-h"><h2><Icon name="github" />GitHub App</h2>{data.connected && <span className="chip ok"><St kind="done" />Connected</span>}</div>
        {data.connected ? (
          <>
            <dl className="kv"><dt>App</dt><dd><a href={data.htmlUrl} target="_blank" rel="noopener">{data.slug}</a></dd><dt>Owner</dt><dd>{data.owner}</dd><dt>Created</dt><dd><When ms={data.createdAt} /></dd></dl>
            <div className="row gap8">
              <a className="btn primary sm" href={data.installUrl} target="_blank" rel="noopener">Install on repositories<Icon name="arrow" /></a>
              {owner(me) && <button className="btn quiet sm danger" onClick={async () => { if (!confirm('Disconnect the GitHub App? Hive forgets its keys.')) return; try { const r = await del<{ note?: string }>('/api/admin/github'); toast({ kind: 'done', title: 'Disconnected', body: r.note }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Disconnect</button>}
            </div>
          </>
        ) : owner(me) ? (
          <>
            <p className="faint">Hive creates its own private GitHub App, owned by you. Its keys are sealed on this server. Nobody else’s app is involved. Runs use it from phase 5.</p>
            <div className="learn">
              <ol className="howto"><li>Click <b>Create on GitHub</b> and confirm on github.com.</li><li>GitHub sends you back here.</li><li>Install the app on the repositories you choose.</li></ol>
              <Walkthrough title="Create Hive’s GitHub App" steps={githubAppSteps()} />
            </div>
            <div className="form-row">
              <Field id="org" label="Organization (optional)" hint="Leave empty to create it under your own account."><input id="org" className="input" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="my-org" /></Field>
              <button className="btn primary" disabled={busy} onClick={() => void connect()}>{busy ? <Spinner /> : <Icon name="github" />}Create on GitHub</button>
            </div>
          </>
        ) : <p className="faint">Not connected. Ask the owner to connect GitHub.</p>}
      </section>
      {data.connected && <GhAddresses g={data} onCheck={reload} />}
      <BoxSetup canEdit={owner(me)} />
    </div>
  );
}

type BoxApp = { configured: boolean; clientId: string | null; repo: string | null; ref: string | null; savedAt: number | null; callback: string; homepage: string };
/** Cloud boxes: one GitHub OAuth app (free, registered once) lets each person make a Codespace in their own account. */
function BoxSetup({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const { data, reload } = useLoad<BoxApp>('/api/admin/box');
  const [f, setF] = useState<{ clientId: string; clientSecret: string; repo: string; ref: string }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !f) setF({ clientId: data.clientId ?? '', clientSecret: '', repo: data.repo ?? '', ref: data.ref ?? 'main' }); }, [data, f]);
  if (!data || !f) return null;
  const copy = (t: string) => void navigator.clipboard?.writeText(t).then(() => toast({ kind: 'done', title: 'Copied' }));
  const save = async () => {
    setBusy(true);
    try { await api('PUT', '/api/admin/box', { ...f, clientSecret: f.clientSecret || undefined }); toast({ kind: 'done', title: 'Cloud boxes are on' }); setF({ ...f, clientSecret: '' }); reload(); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const off = async () => {
    if (!confirm('Turn cloud boxes off? Boxes people already made stay in their GitHub accounts; Hive can’t make or wake them until this is set up again.')) return;
    try { await del('/api/admin/box'); toast({ kind: 'done', title: 'Cloud boxes are off' }); setF(undefined); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <section className="card pad">
      <div className="sec-h"><h2><Icon name="cloud" />Cloud boxes</h2>{data.configured ? <span className="chip ok"><St kind="done" />On</span> : <span className="chip"><St kind="need" />Off</span>}</div>
      <p className="faint">Lets each person make a free GitHub Codespace in their own GitHub account that runs their plan accounts with their laptop off. It needs one GitHub OAuth app (free, separate from the GitHub App above).</p>
      <div className="learn">
        <ol className="howto">
          <li>On GitHub: <b>Settings → Developer settings → OAuth Apps → New OAuth App</b>.</li>
          <li>Homepage URL and Authorization callback URL: copy them from below.</li>
          <li>Register it, then <b>Generate a new client secret</b>, and paste both here.</li>
        </ol>
        <Walkthrough title="Turn on cloud boxes" steps={boxAppSteps()} />
      </div>
      <dl className="kv">
        <dt>Homepage URL</dt><dd className="row gap8"><code className="mono">{data.homepage}</code><button className="btn quiet sm" onClick={() => copy(data.homepage)}>Copy</button></dd>
        <dt>Callback URL</dt><dd className="row gap8"><code className="mono">{data.callback}</code><button className="btn quiet sm" onClick={() => copy(data.callback)}>Copy</button></dd>
      </dl>
      {canEdit ? (
        <form className="col gap8" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="box-grid">
            <Field id="box-cid" label="Client ID"><input id="box-cid" className="input mono" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} autoComplete="off" /></Field>
            <Field id="box-sec" label="Client secret" hint={data.configured ? 'Leave empty to keep the saved one.' : 'Sealed on this server; never shown again.'}><input id="box-sec" className="input mono" type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="off" /></Field>
          </div>
          <div className="box-grid">
            <Field id="box-repo" label="Box template repository" hint="Public, with .devcontainer/hive-box. Usually this Hive’s own repository (owner/name)."><input id="box-repo" className="input mono" value={f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })} placeholder="owner/hivedev" autoComplete="off" /></Field>
            <Field id="box-ref" label="Branch"><input id="box-ref" className="input mono" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} autoComplete="off" /></Field>
          </div>
          <div className="row gap8">
            <button className="btn primary sm" disabled={busy || !f.clientId || !f.repo || !f.ref || (!data.configured && !f.clientSecret)}>{busy && <Spinner />}{data.configured ? 'Save' : 'Turn on cloud boxes'}</button>
            {data.configured && <button type="button" className="btn quiet sm danger" onClick={() => void off()}>Turn off</button>}
          </div>
        </form>
      ) : <p className="faint">{data.configured ? `On, using ${data.repo} (${data.ref}).` : 'Only the owner can turn this on.'}</p>}
    </section>
  );
}

/** The addresses GitHub must have for this Hive. Hive fixes the webhook itself; the two callbacks are changed on github.com. */
function GhAddresses({ g, onCheck }: { g: Extract<Gh, { connected: true }>; onCheck: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const c = g.check;
  const copy = (t: string) => void navigator.clipboard?.writeText(t).then(() => toast({ kind: 'done', title: 'Copied' }));
  const row = (label: string, v: string, state?: ReactNode) => <><dt>{label}</dt><dd className="row gap8"><code className="mono">{v}</code><button className="btn quiet sm" onClick={() => copy(v)}>Copy</button>{state}</dd></>;
  return (
    <section className="card pad">
      <div className="sec-h"><h2>GitHub App addresses</h2>
        <button className="btn ghost sm" disabled={busy} onClick={async () => { setBusy(true); try { await post('/api/admin/github/addresses'); onCheck(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); } }}>{busy ? <Spinner /> : null}Check now</button>
      </div>
      <p className="faint">If Hive moves to another address, GitHub has to know. Hive moves the webhook itself. Change the other two in the app’s settings on GitHub: <b>Setup URL</b> and <b>Callback URL</b>.</p>
      <dl className="kv">
        {row('Webhook', g.addresses.webhook, c ? (c.webhook === 'error' ? <span className="chip fail" title={c.error}><St kind="fail" />Couldn’t check</span> : <span className="chip ok"><St kind="done" />{c.webhook === 'fixed' ? 'Moved here' : 'Right'}</span>) : undefined)}
        {row('Setup URL', g.addresses.setupUrl)}
        {row('Callback URL', g.addresses.callbackUrl)}
      </dl>
      {c?.webhook === 'fixed' && c.was && <p className="note">Was {c.was}.</p>}
      <div className="row gap8">
        <a className="btn ghost sm" href={g.settingsUrl} target="_blank" rel="noopener">App settings on GitHub<Icon name="arrow" /></a>
        {g.orgSettingsUrl && <a className="btn quiet sm" href={g.orgSettingsUrl} target="_blank" rel="noopener">If an organization owns it</a>}
      </div>
    </section>
  );
}

type Glass = { sessionsEnded: number; runsStopped: number; pairingCodes: number; pullToken: number; pushSubscriptions: number };
type Inst = { instanceName: string; hosting: { provider: string; endsOn: string; remindFrom: string }; runsPaused: boolean; allowPaid: boolean; fxUsdInr: number };
export function Instance() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const { data, reload } = useLoad<Inst>('/api/admin/settings');
  const [draft, setDraft] = useState<Inst>();
  const [glass, setGlass] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [glassed, setGlassed] = useState<Glass>();
  if (!data) return <HexLoad label="Loading instance…" />;
  const d = draft ?? data, ro = !owner(me);
  const set = (h: Partial<Inst['hosting']>) => setDraft({ ...d, hosting: { ...d.hosting, ...h } });
  return (
    <div className="vstack">
      {data.runsPaused && <Banner kind="warn" title="Runs are paused (break-glass)" action={owner(me) && <button className="btn ghost sm" onClick={async () => { try { await post('/api/admin/resume'); toast({ kind: 'done', title: 'Runs resumed' }); setGlassed(undefined); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Resume</button>}>Everyone else was signed out. Resume when it’s safe.</Banner>}
      {glassed && (
        <section className="card pad" aria-live="polite">
          <div className="sec-h"><h2>What break-glass did</h2><span className="chip ok"><St kind="done" />Done</span></div>
          <ul className="moved-list num">
            <li>{plural(glassed.sessionsEnded, 'session')} ended (everyone but you)</li>
            <li>{plural(glassed.runsStopped, 'run')} stopped; new runs and Playbooks wait until you resume</li>
            <li>{plural(glassed.pairingCodes, 'Bridge pairing code')} deleted</li>
            <li>{glassed.pullToken ? 'Backup pull token revoked' : 'No backup pull token to revoke'}</li>
            <li>{plural(glassed.pushSubscriptions, 'push subscription')} of other people removed</li>
          </ul>
        </section>
      )}
      <section className="card pad">
        <div className="sec-h"><h2>Instance</h2></div>
        <div className="col gap12">
          <Field id="nm" label="Name"><input id="nm" className="input" disabled={ro} value={d.instanceName} onChange={(e) => setDraft({ ...d, instanceName: e.target.value })} /></Field>
          <div className="form-row">
            <Field id="hp" label="Hosting provider"><input id="hp" className="input" disabled={ro} value={d.hosting.provider} onChange={(e) => set({ provider: e.target.value })} /></Field>
            <Field id="he" label="Free until"><input id="he" type="date" className="input" disabled={ro} value={d.hosting.endsOn} onChange={(e) => set({ endsOn: e.target.value })} /></Field>
            <Field id="hr" label="Remind me from"><input id="hr" type="date" className="input" disabled={ro} value={d.hosting.remindFrom} onChange={(e) => set({ remindFrom: e.target.value })} /></Field>
          </div>
          <Field id="fx" label="₹ per US$ (approximate)" hint="Used to show costs in rupees, always marked ~."><input id="fx" className="input" inputMode="decimal" disabled={ro} value={d.fxUsdInr} onChange={(e) => setDraft({ ...d, fxUsdInr: Number(e.target.value.replace(/[^\d.]/g, '')) || d.fxUsdInr })} style={{ maxWidth: 160 }} /></Field>
          {!ro && <div><button className="btn primary sm" disabled={!draft} onClick={async () => { try { await patch('/api/admin/settings', { instanceName: d.instanceName, hosting: d.hosting, fxUsdInr: d.fxUsdInr }); toast({ kind: 'done', title: 'Saved' }); setDraft(undefined); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Save</button></div>}
        </div>
      </section>
      <Guard />
      {owner(me) && (
        <section className="card pad danger-zone">
          <h3><St kind="fail" />Break-glass</h3>
          <p className="faint">If you think someone got in: sign out everyone except you and pause all runs. Then remove what you don’t trust and resume.</p>
          <button className="btn danger sm" onClick={() => { setConfirmText(''); setGlass(true); }}>Use break-glass</button>
        </section>
      )}
      <Dialog open={glass} title="Use break-glass?" onClose={() => setGlass(false)} footer={<button className="btn danger" disabled={confirmText !== 'BREAK GLASS'} onClick={async () => { try { const r = await post<Glass>('/api/admin/break-glass'); toast({ kind: 'done', title: 'Break-glass done', body: `${plural(r.sessionsEnded, 'session')} ended. Runs paused.` }); setGlass(false); setGlassed(r); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Sign everyone out</button>}>
        <p>Everyone except you is signed out now, and runs pause until you resume.</p>
        <Field id="bg" label="Type BREAK GLASS to confirm"><input id="bg" className="input mono" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" /></Field>
      </Dialog>
    </div>
  );
}

type GuardData = { allowPaid: boolean; fx: number; spentMonthUsd: number; sources: { id: string; who: string; name: string; label: string; enabled: boolean; monthlyCapUsd: number | null; spentMonthUsd: number }[] };
function Guard() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const { data, reload } = useLoad<GuardData>('/api/admin/guard');
  const [ask, setAsk] = useState(false);
  if (!data) return <HexLoad label="Loading the ₹0 guard…" />;
  const flip = async (allowPaid: boolean) => {
    try { await patch('/api/admin/settings', { allowPaid }); toast({ kind: 'done', title: allowPaid ? 'Paid sources allowed' : '₹0 guard is on' }); setAsk(false); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <section className="card pad">
      <div className="sec-h"><h2>₹0 guard</h2>{data.allowPaid ? <span className="chip warn"><St kind="warn" />Paid sources allowed</span> : <span className="chip ok"><St kind="done" />On</span>}</div>
      <p className="faint">Nothing in Hive costs money unless it’s turned on here, and then only per source, with a monthly cap set by its owner. Subscriptions and free models are never affected.</p>
      {owner(me) && (data.allowPaid
        ? <button className="btn ghost sm" onClick={() => void flip(false)}>Turn the guard back on</button>
        : <button className="btn ghost sm" onClick={() => setAsk(true)}>Allow paid sources…</button>)}
      {data.sources.length > 0 && (
        <table className="tbl" style={{ marginTop: 16 }}>
          <thead><tr><th>Person</th><th>Source</th><th>State</th><th className="r">Spent / cap this month</th></tr></thead>
          <tbody>{data.sources.map((s) => <tr key={s.id}><td>{s.who}</td><td>{s.name} · {s.label}</td><td>{s.enabled ? 'On' : <span className="faint">Off</span>}</td><td className="r mono">${s.spentMonthUsd.toFixed(2)} / {s.monthlyCapUsd ? `$${s.monthlyCapUsd}` : 'no cap'}</td></tr>)}</tbody>
        </table>
      )}
      <Dialog open={ask} title="Allow paid sources?" onClose={() => setAsk(false)} footer={<button className="btn primary" onClick={() => void flip(true)}>Allow, with caps</button>}>
        <p>People on this Hive will be able to turn on paid APIs and OpenRouter paid models. Each needs its own monthly cap and a passkey check, and you’ll see them listed here.</p>
        <Banner kind="warn" title="This can add cost">Requests to paid sources are charged by the provider, up to each cap.</Banner>
      </Dialog>
    </section>
  );
}

type Card = { id: string; name: string; mono: string; terms: { status: string; checkedOn: string | null; stale: boolean; summary: string; sources: { label: string; url: string }[] } | null };
export function Terms() {
  const { data } = useLoad<{ providers: Card[] }>('/api/catalog');
  if (!data) return <HexLoad label="Loading terms cards…" />;
  const due = data.providers.filter((p) => p.terms?.stale).length;
  return (
    <div className="vstack">
      <Banner kind="info" title={`${data.providers.length} terms cards · ${due} need checking`}>Cards live in the repository (hive/terms). Anyone can correct one by pull request; a card older than 90 days, or never checked, shows “re-check”.</Banner>
      <section className="card">
        <table className="tbl">
          <thead><tr><th>Source</th><th>Status</th><th>Checked</th><th>Summary</th></tr></thead>
          <tbody>{data.providers.map((p) => (
            <tr key={p.id}><td><div className="row gap8 center-y"><Logo of={[p.id, p.name]} size={24} /><b>{p.name}</b></div></td>
              <td><span className={`chip ${p.terms?.status === 'ok' ? 'ok' : 'warn'}`}>{p.terms?.status ?? 'none'}</span></td>
              <td className="faint" style={{ whiteSpace: 'nowrap' }}>{p.terms?.checkedOn ?? 'Never'}{p.terms?.stale ? ' · re-check' : ''}</td>
              <td className="terms-sum">{p.terms?.summary}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </div>
  );
}
