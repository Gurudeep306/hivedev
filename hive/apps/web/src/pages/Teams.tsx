import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { del, get, message, patch, post, type Me } from '../api';
import { RestingBee } from '../ui/Bees';
import { useCrumb } from '../ui/crumb';
import { HoldButton } from '../ui/Hold';
import { Icon, St } from '../ui/icons';
import { Banner, CopyBox, Dialog, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';
import '../styles/teams.css';

type Role = 'owner' | 'admin' | 'member';
type TeamRow = { slug: string; name: string; role: Role; members: number; googleDomain: string | null; createdAt: number };
type Member = { id: string; username: string; displayName: string; email: string | null; role: Role; joinedVia: string; joinedAt: number };
type Team = {
  slug: string; name: string; googleDomain: string | null; createdAt: number; role: Role | null; manage: boolean; me: string;
  canSetDomain: boolean; google: boolean; joinCode: string | null; joinByCode: boolean; signInUrl: string; members: Member[];
  pool: { entryId: string; provider: string; name: string; label: string; by: string; byId: string; enabled: boolean; status: string; usable: boolean }[];
};

const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };
const ROLE_TEXT: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const VIA: Record<string, string> = { created: 'made the team', code: 'join code', google: 'Google', added: 'added', domain: 'Google domain' };
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const toSlug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

/** A team's monogram on a small honey hex. */
function Mono({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <span className={`tm-mono ${size}`} aria-hidden="true">
      <svg viewBox="-50 -50 100 100"><polygon points="0,-48 41.6,-24 41.6,24 0,48 -41.6,24 -41.6,-24" /></svg>
      <b>{initials(name)}</b>
    </span>
  );
}

export function Teams() {
  const me = useOutletContext<Me>();
  const [params, setParams] = useSearchParams();
  const { data, err, reload } = useLoad<{ teams: TeamRow[]; canSetDomain: boolean }>('/api/teams');
  const [making, setMaking] = useState(false);
  const [joining, setJoining] = useState(!!params.get('join'));
  const canMake = me.user.role !== 'viewer';
  if (err) return <Banner kind="warn" title="Couldn’t load your teams">{err}</Banner>;
  const list = data?.teams ?? [];
  return (
    <>
      <div className="page-h">
        <div><h1>Teams</h1><p className="lede">A team is a group of people on this Hive with its own sign-in address, a join code and, if you like, sign-in with your company’s Google accounts.</p></div>
        <div className="row gap8">
          <button className="btn ghost" onClick={() => setJoining(true)}><Icon name="key" />Join with a code</button>
          {canMake && <button className="btn primary" onClick={() => setMaking(true)}><Icon name="plus" />New team</button>}
        </div>
      </div>
      {!data ? <HexLoad label="Loading your teams…" /> : list.length === 0 ? (
        <section className="card pad empty-ring">
          <RestingBee />
          <b>You’re not in a team yet</b>
          <p className="faint">Make one for the people you work with, or join one with the code a teammate sent you.</p>
          <div className="row gap8">
            {canMake && <button className="btn primary" onClick={() => setMaking(true)}><Icon name="plus" />New team</button>}
            <button className="btn ghost" onClick={() => setJoining(true)}>Join with a code</button>
          </div>
        </section>
      ) : (
        <ul className="tm-grid" aria-label="Your teams">
          {list.map((t) => (
            <li key={t.slug} className="tm-card">
              <Mono name={t.name} />
              <div className="tm-card-body">
                <Link to={`/teams/${t.slug}`} className="tm-card-link"><b>{t.name}</b></Link>
                <small className="mono">{location.host}/{t.slug}</small>
              </div>
              <div className="tm-card-foot">
                <span><Icon name="team" size={14} />{t.members} {t.members === 1 ? 'person' : 'people'}</span>
                {t.googleDomain && <span><Icon name="globe" size={14} />@{t.googleDomain}</span>}
                <span className={`chip${t.role === 'owner' ? ' honey' : ''}`}>{ROLE_TEXT[t.role]}</span>
              </div>
            </li>
          ))}
          {canMake && (
            <li className="tm-card tm-new">
              <button onClick={() => setMaking(true)}><Icon name="plus" size={18} /><b>New team</b><small>Name it, pick its address, share the code.</small></button>
            </li>
          )}
        </ul>
      )}
      {making && <NewTeam onClose={() => setMaking(false)} />}
      {joining && <JoinTeam initial={params.get('join') ?? ''} onClose={() => { setJoining(false); if (params.get('join')) { params.delete('join'); setParams(params, { replace: true }); } reload(); }} />}
    </>
  );
}

function NewTeam({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [edited, setEdited] = useState(false);
  const [taken, setTaken] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ slug: string; joinCode: string }>();
  const addr = edited ? slug : toSlug(name);
  const valid = SLUG.test(addr) && name.trim().length >= 2;

  // Tell people while they type whether the address is free (the public look-up answers found: true or false).
  useEffect(() => {
    setTaken(undefined);
    if (!SLUG.test(addr)) return;
    let live = true;
    const t = setTimeout(() => { get<{ found: boolean }>(`/api/teams/lookup/${addr}`).then((r) => live && setTaken(r.found), () => {}); }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [addr]);

  const save = async () => {
    setBusy(true);
    try { setMade(await post<{ slug: string; joinCode: string }>('/api/teams', { name: name.trim(), slug: addr })); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  if (made) {
    return (
      <Dialog open title="Your team is ready" onClose={() => nav(`/teams/${made.slug}`)} footer={<button className="btn primary" onClick={() => nav(`/teams/${made.slug}`)}>Open the team<Icon name="arrow" /></button>}>
        <p className="faint">Send people the sign-in address and the join code. Anyone with the code can join until you make a new one.</p>
        <div className="col gap12">
          <Field id="nt-link" label="Sign-in address"><CopyBox value={`${location.origin}/sign-in?team=${made.slug}`} label="sign-in address" /></Field>
          <Field id="nt-code" label="Join code"><CopyBox value={made.joinCode} label="join code" /></Field>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open title="New team" onClose={onClose}
      footer={<><button className="btn quiet" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!valid || taken || busy} onClick={() => void save()}>{busy && <Spinner />}Make team</button></>}>
      <form className="col gap12" onSubmit={(e) => { e.preventDefault(); if (valid && !taken) void save(); }}>
        <Field id="nt-name" label="Team name"><input id="nt-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Acme design" autoFocus /></Field>
        <Field id="nt-slug" label="Sign-in address" hint={!addr ? 'Letters, numbers and dashes.' : !SLUG.test(addr) ? 'Use 1–32 letters, numbers or dashes; start and end with a letter or number.' : undefined}>
          <div className="team-addr tm-addr">
            <span aria-hidden="true">{location.host}/</span>
            <input id="nt-slug" value={addr} onChange={(e) => { setEdited(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32)); }} placeholder="acme" autoCapitalize="none" spellCheck={false} aria-describedby="nt-free" />
            {SLUG.test(addr) && <em id="nt-free" className={taken ? 'no' : taken === false ? 'ok' : ''} role="status">{taken === undefined ? <Spinner /> : taken ? 'Taken' : <><Icon name="check" size={14} />Free</>}</em>}
          </div>
        </Field>
        <button hidden />
      </form>
    </Dialog>
  );
}

function JoinTeam({ initial, onClose }: { initial: string; onClose: () => void }) {
  const nav = useNavigate();
  const [code, setCode] = useState(initial);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const join = async () => {
    setBusy(true); setErr(undefined);
    try { const r = await post<{ slug: string }>('/api/teams/join', { code: code.trim() }); nav(`/teams/${r.slug}?welcome=1`); } catch (e) { setErr(message(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open title="Join a team" onClose={onClose}
      footer={<><button className="btn quiet" onClick={onClose}>Cancel</button><button className="btn primary" disabled={code.trim().length < 4 || busy} onClick={() => void join()}>{busy && <Spinner />}Join</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void join(); }}>
        <Field id="jt-code" label="Join code" hint="Ask someone in the team for it." error={err}>
          <input id="jt-code" className="input mono tm-code-in" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} placeholder="ABCD-1234" autoCapitalize="characters" spellCheck={false} autoFocus />
        </Field>
      </form>
    </Dialog>
  );
}

export function TeamPage() {
  const me = useOutletContext<Me>();
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const { data: t, err, reload } = useLoad<Team>(`/api/teams/${slug}`);
  useCrumb(t?.name);
  const [busy, setBusy] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [q, setQ] = useState('');
  const act = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { await fn(); if (done) toast({ kind: 'done', title: done }); reload(); return true; } catch (e) { toast({ kind: 'fail', title: message(e) }); return false; } finally { setBusy(undefined); }
  };
  const shown = useMemo(() => (t?.members ?? []).filter((m) => !q || `${m.displayName} ${m.username} ${m.email ?? ''}`.toLowerCase().includes(q.toLowerCase())), [t, q]);

  if (err) return <Banner kind="warn" title="Couldn’t open this team" action={<Link className="btn ghost sm" to="/teams">All teams</Link>}>{err}</Banner>;
  if (!t) return <HexLoad label="Loading the team…" />;
  const mine = t.role ? RANK[t.role] : -1;
  const owners = t.members.filter((m) => m.role === 'owner').length;
  const canRole = (m: Member) => m.id !== t.me && mine >= RANK.admin && (mine === RANK.owner || RANK[m.role] < RANK.admin);
  const rolesFor = () => (mine === RANK.owner ? (['owner', 'admin', 'member'] as Role[]) : (['member'] as Role[]));
  const canRemove = (m: Member) => m.id !== t.me && mine >= RANK.admin && RANK[m.role] < mine;
  const welcome = params.get('welcome');

  return (
    <div className="tm-page">
      {welcome && (
        <div className="banner info tm-welcome" role="status">
          <St kind="done" />
          <div><b>Welcome to {t.name}</b><p>You’re in. {me.passkeys === 0 ? <>Add a passkey so you can sign in quickly and safely next time: <Link to="/settings/security">Settings → Security</Link>.</> : 'Your teammates can see you in the list below.'}</p></div>
          <button className="btn quiet sm icon-only" aria-label="Close" onClick={() => { params.delete('welcome'); setParams(params, { replace: true }); }}><Icon name="x" /></button>
        </div>
      )}
      <header className="tm-hero">
        <Mono name={t.name} size="lg" />
        <div className="grow">
          <h1>{t.name}</h1>
          <p className="faint"><span className="mono">{location.host}/{t.slug}</span> · made <When ms={t.createdAt} />{t.role && <> · you’re {t.role === 'admin' ? 'an admin' : t.role === 'owner' ? 'an owner' : 'a member'}</>}</p>
        </div>
        <div className="row gap8">
          {t.manage && <button className="btn ghost sm" onClick={() => setRenaming(true)}><Icon name="edit" />Rename</button>}
          <Link className="btn quiet sm" to="/teams"><Icon name="left" />All teams</Link>
        </div>
      </header>

      <div className="tm-stats" role="list">
        <div role="listitem"><b>{t.members.length}</b><span>{t.members.length === 1 ? 'person' : 'people'}</span></div>
        <div role="listitem"><b>{t.members.filter((m) => m.role !== 'member').length}</b><span>owners &amp; admins</span></div>
        <div role="listitem"><b>{t.joinByCode ? 'On' : 'Off'}</b><span>join code</span></div>
        <div role="listitem"><b className={t.googleDomain ? '' : 'faint'}>{t.googleDomain ? `@${t.googleDomain}` : 'None'}</b><span>Google domain</span></div>
      </div>

      <div className="tm-cols">
        <section className="card tm-people" aria-labelledby="tm-people-h">
          <div className="sec-h pad-x">
            <h2 id="tm-people-h">People</h2>
            <div className="row gap8">
              {t.members.length > 6 && <input className="input sm" type="search" placeholder="Find someone" aria-label="Find someone" value={q} onChange={(e) => setQ(e.target.value)} />}
              {t.manage && <button className="btn primary sm" onClick={() => setAdding(true)}><Icon name="plus" />Add</button>}
            </div>
          </div>
          <ul className="tm-members">
            {shown.map((m) => (
              <li key={m.id}>
                <span className={`tm-av r-${m.role}`} aria-hidden="true">{initials(m.displayName)}</span>
                <div className="grow">
                  <b>{m.displayName}{m.id === t.me && <span className="chip">You</span>}</b>
                  <small>@{m.username}{m.email && <> · {m.email}</>} · {VIA[m.joinedVia] ?? m.joinedVia} · <When ms={m.joinedAt} /></small>
                </div>
                {canRole(m) ? (
                  <select className="input sm" aria-label={`Role for ${m.displayName}`} value={m.role} disabled={busy === m.id}
                    onChange={(e) => void act(m.id, () => patch(`/api/teams/${t.slug}/members/${m.id}`, { role: e.target.value }), 'Role changed')}>
                    {[...new Set([m.role, ...rolesFor()])].map((r) => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}
                  </select>
                ) : <span className={`chip${m.role === 'owner' ? ' honey' : ''}`}>{ROLE_TEXT[m.role]}</span>}
                {canRemove(m) && <button className="btn quiet sm danger" disabled={busy === m.id} onClick={() => confirm(`Remove ${m.displayName} from ${t.name}? Their Hive account stays.`) && void act(m.id, () => del(`/api/teams/${t.slug}/members/${m.id}`), 'Removed from the team')}>Remove</button>}
              </li>
            ))}
            {shown.length === 0 && <li className="faint">No one matches “{q}”.</li>}
          </ul>
        </section>

        <aside className="tm-side">
          <section className="card pad tm-invite">
            <div className="sec-h"><h2>Invite people</h2></div>
            <Field id="tm-url" label="Sign-in address" hint="Opens the Team side of the sign-in page with this team filled in."><CopyBox value={t.signInUrl} label="sign-in address" /></Field>
            {t.manage ? (
              <>
                {t.joinCode ? (
                  <div className="tm-code">
                    <span className="l">Join code</span>
                    <code aria-label={`Join code ${t.joinCode.split('').join(' ')}`}>{t.joinCode}</code>
                    <div className="row gap8">
                      <CopyInline value={t.joinCode} />
                      <button className="btn ghost sm" disabled={busy === 'code'} onClick={() => confirm('Make a new join code? The old one stops working right away.') && void act('code', () => post(`/api/teams/${t.slug}/code`), 'New join code made')}><Icon name="refresh" />New code</button>
                      <button className="btn quiet sm" disabled={busy === 'code'} onClick={() => void act('code', () => del(`/api/teams/${t.slug}/code`), 'Join code turned off')}>Turn off</button>
                    </div>
                    <small className="faint">Anyone with the code can join as a member: with Google, a new account, or the account they have.</small>
                  </div>
                ) : (
                  <div className="tm-code off">
                    <span className="l">Join code</span>
                    <p className="faint">Off. People join only when an admin adds them.</p>
                    <button className="btn ghost sm" disabled={busy === 'code'} onClick={() => void act('code', () => post(`/api/teams/${t.slug}/code`), 'Join code turned on')}><Icon name="key" />Turn on</button>
                  </div>
                )}
              </>
            ) : <p className="faint">Ask a team admin for the join code.</p>}
          </section>

          <section className="card pad tm-pool">
            <div className="sec-h"><h2>Shared AIs</h2><span className="faint">{t.pool.length}</span></div>
            {t.pool.length === 0
              ? <p className="faint">No one has shared an AI with this team yet. Share one of yours from <Link to="/keyring">Your AIs</Link> → Settings; teammates can then chat with it, and its limits stay yours.</p>
              : (
                <ul className="tm-pool-list">
                  {t.pool.map((k) => (
                    <li key={k.entryId}>
                      <span className="tm-pool-ico" aria-hidden="true"><Icon name="key" size={14} /></span>
                      <span className="grow"><b>{k.name}</b><small className="faint">{k.label} · shared by {k.byId === t.me ? 'you' : k.by}</small></span>
                      {k.usable ? <span className="chip honey">In use</span> : <span className="chip">Paused</span>}
                    </li>
                  ))}
                </ul>
              )}
          </section>

          {(t.canSetDomain || t.googleDomain) && <DomainCard t={t} busy={busy} act={act} />}

          <section className="card pad tm-danger">
            <div className="sec-h"><h2>Leave or delete</h2></div>
            {t.role && (t.role !== 'owner' || owners > 1) && (
              <div className="tm-row">
                <p className="faint">Leave {t.name}. Your Hive account stays.</p>
                <button className="btn ghost sm danger" disabled={busy === 'leave'} onClick={() => confirm(`Leave ${t.name}?`) && void act('leave', () => del(`/api/teams/${t.slug}/members/${t.me}`)).then((ok) => ok && nav('/teams'))}>Leave team</button>
              </div>
            )}
            {t.role === 'owner' && (
              <div className="tm-row">
                <p className="faint">Delete the team for everyone. Accounts stay; only the team goes.{owners <= 1 && ' To leave instead, make someone else owner first.'}</p>
                <HoldButton danger label="Hold to delete" onConfirm={() => void act('delete', () => del(`/api/teams/${t.slug}`), 'Team deleted').then((ok) => ok && nav('/teams'))} />
              </div>
            )}
            {!t.role && <p className="faint">You can see this team because you’re a Hive admin. Only its owners can delete it.</p>}
          </section>
        </aside>
      </div>

      {adding && <AddPerson slug={t.slug} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
      {renaming && <Rename t={t} onClose={() => setRenaming(false)} onDone={() => { setRenaming(false); reload(); }} />}
    </div>
  );
}

function CopyInline({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return <button className="btn ghost sm" onClick={() => void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}><Icon name={done ? 'check' : 'copy'} />{done ? 'Copied' : 'Copy'}</button>;
}

function DomainCard({ t, busy, act }: { t: Team; busy?: string; act: (k: string, fn: () => Promise<unknown>, done?: string) => Promise<boolean> }) {
  const [v, setV] = useState(t.googleDomain ?? '');
  return (
    <section className="card pad">
      <div className="sec-h"><h2>Google domain</h2></div>
      <p className="faint tm-p">People with a verified Google account at this domain can sign in to {t.name} and join it on their first sign-in, without a code.</p>
      {!t.google && <p className="tm-note"><St kind="warn" /><span>Google sign-in is off for this Hive. {t.canSetDomain ? <>Turn it on in <Link to="/admin#signin">Admin panel → Sign-in</Link>.</> : 'Ask the owner to turn it on.'}</span></p>}
      {t.canSetDomain ? (
        <form className="tm-domain" onSubmit={(e) => { e.preventDefault(); void act('dom', () => patch(`/api/teams/${t.slug}`, { googleDomain: v.trim() || null }), v.trim() ? 'Google domain saved' : 'Google domain removed'); }}>
          <div className="team-addr"><span aria-hidden="true">@</span><input aria-label="Google domain" value={v} onChange={(e) => setV(e.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="acme.com" spellCheck={false} autoCapitalize="none" /></div>
          <button className="btn ghost sm" disabled={busy === 'dom' || v.trim() === (t.googleDomain ?? '')}>{busy === 'dom' && <Spinner />}Save</button>
        </form>
      ) : <p><b>@{t.googleDomain}</b> <span className="faint">· a Hive admin can change it</span></p>}
    </section>
  );
}

function AddPerson({ slug, onClose, onDone }: { slug: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [u, setU] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await post(`/api/teams/${slug}/members`, { username: u.trim().replace(/^@/, '') }); toast({ kind: 'done', title: 'Added to the team' }); onDone(); } catch (e) { setErr(message(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open title="Add someone" onClose={onClose} footer={<><button className="btn quiet" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!u.trim() || busy} onClick={() => void save()}>{busy && <Spinner />}Add</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field id="ap-u" label="Their username on this Hive" hint="For people without an account, share the join code instead." error={err}>
          <div className="ic-wrap tm-ic"><Icon name="user" size={16} /><input id="ap-u" className="input" value={u} onChange={(e) => setU(e.target.value)} placeholder="jane" autoCapitalize="none" spellCheck={false} autoFocus /></div>
        </Field>
      </form>
    </Dialog>
  );
}

function Rename({ t, onClose, onDone }: { t: Team; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [n, setN] = useState(t.name);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await patch(`/api/teams/${t.slug}`, { name: n.trim() }); toast({ kind: 'done', title: 'Team renamed' }); onDone(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  return (
    <Dialog open title="Rename team" onClose={onClose} footer={<><button className="btn quiet" onClick={onClose}>Cancel</button><button className="btn primary" disabled={n.trim().length < 2 || n.trim() === t.name || busy} onClick={() => void save()}>{busy && <Spinner />}Save</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field id="rn-n" label="Team name" hint="The sign-in address stays the same."><input id="rn-n" className="input" value={n} onChange={(e) => setN(e.target.value)} maxLength={60} autoFocus /></Field>
      </form>
    </Dialog>
  );
}
