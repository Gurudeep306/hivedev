import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useOutletContext } from 'react-router';
import type { Me } from '../api';
import { Icon, St } from '../ui/icons';
import { bytes, HexLoad } from '../ui/kit';
import { Audit, Backups, GitHub, Instance, Members, Overview, Terms } from './Control';
import { SignInSettings } from './SignInSettings';
import { Catalogs } from './AdminCatalogs';
import { Attention, UsageSection } from './AdminUsage';
import { useLoad } from './Settings';
import '../styles/admin.css';

/*
 * The Admin panel: one page, one column. A live status strip on top, a sticky bar to jump between sections
 * (it follows your scroll) and a search that narrows the page to the settings you're after. Each section loads
 * when you come near it, so the page opens fast however much is on it.
 */

type Sec = { id: string; title: string; icon: string; blurb: string; words: string; owner?: boolean; body: () => ReactNode };
const SECTIONS: Sec[] = [
  { id: 'overview', title: 'Server health', icon: 'radar', blurb: 'CPU, memory, disk, the ₹0 guard, hosting and the running version.', words: 'cpu memory ram disk storage cost rupees guard hosting version update uptime database', body: () => <Overview /> },
  { id: 'people', title: 'People & invites', icon: 'agents', blurb: 'Who is on this Hive, their roles, invite links, requests to join and bans.', words: 'members users roles invite link signup sign-up disable passkeys admin viewer', body: () => <Members /> },
  { id: 'usage', title: 'Usage', icon: 'chart', blurb: 'Requests and failures over 30 days, by AI and by person. Counts only, never what anyone asked.', words: 'usage requests errors failed activity last seen active people chart stats analytics ais bridges', body: () => <UsageSection /> },
  { id: 'teams', title: 'Teams', icon: 'team', blurb: 'Groups with their own sign-in address, join code and Google domain.', words: 'team group join code domain workspace', body: () => <TeamsBrief /> },
  { id: 'signin', title: 'Sign-in', icon: 'passkey', blurb: 'Who can join, Google and GitHub sign-in, the bot check and limits for new accounts.', words: 'google github oauth login client id secret redirect sso signup sign-up approval invite open turnstile bot captcha throwaway disposable email ban new account limit', body: () => <SignInSettings /> },
  { id: 'github', title: 'GitHub', icon: 'github', blurb: 'The Hive GitHub App, the repositories it can reach and the cloud box.', words: 'github app repository repo install codespace cloud box copilot', body: () => <GitHub /> },
  { id: 'catalogs', title: 'Catalogs', icon: 'library', blurb: 'Where Hive’s lists of AIs, free models, extensions, agents and skills come from, and what’s new.', words: 'catalog models providers free openrouter extensions mcp registry agents skills sync refresh new updates models.dev', body: () => <Catalogs /> },
  { id: 'backups', title: 'Backups', icon: 'download', blurb: 'Encrypted backups of the database, with a restore test.', words: 'backup restore download export database', owner: true, body: () => <Backups /> },
  { id: 'audit', title: 'Audit log', icon: 'lock', blurb: 'Every sign-in and every change anyone made, newest first.', words: 'audit log history events security who changed', body: () => <Audit /> },
  { id: 'terms', title: 'Terms cards', icon: 'info', blurb: 'What each AI provider’s terms allow, shown before people connect them.', words: 'terms tos provider rules cards policy', body: () => <Terms /> },
  { id: 'server', title: 'Server', icon: 'gear', blurb: 'This Hive’s name, address, hosting provider and free-hosting reminder.', words: 'instance name origin address hosting provider azure reminder settings', body: () => <Instance /> },
];

type Health = { cpu: { load: number; alarm: boolean }; memory: { used: number; alarm: boolean }; disk: { used: number; free: number; alarm: boolean }; db: { users: number; sessions: number }; cost: { allowPaid: boolean; spentMonthInr: number }; uptimeS: number };
type Ver = { state: 'current' | 'pending' | 'failed' | 'unknown' | 'unmanaged'; running: string | null };
const pct = (n: number) => `${Math.round(n * 100)}%`;
const up = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} d`);

/** The live strip at the top: the few numbers an admin checks first, each a jump to its section. */
function Status({ go }: { go: (id: string) => void }) {
  const h = useLoad<Health>('/api/admin/health');
  const v = useLoad<Ver>('/api/admin/version');
  const d = h.data;
  const tile = (id: string, label: string, value: ReactNode, note: ReactNode, alarm = false) => (
    <button className={`adm-tile${alarm ? ' hot' : ''}`} onClick={() => go(id)}>
      <span className="l">{label}</span><b className="num">{value}</b><small>{note}</small>
    </button>
  );
  if (!d) return <div className="adm-status loading" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <span key={i} className="adm-tile skel" />)}</div>;
  const ver = v.data?.state;
  return (
    <div className="adm-status" aria-label="At a glance">
      {tile('overview', 'Server', <><St kind={d.cpu.alarm || d.memory.alarm ? 'warn' : 'live'} />{d.cpu.alarm || d.memory.alarm ? 'Busy' : 'Healthy'}</>, <>CPU {pct(d.cpu.load)} · RAM {pct(d.memory.used)} · up {up(d.uptimeS)}</>, d.cpu.alarm || d.memory.alarm)}
      {tile('overview', 'Disk', pct(d.disk.used), `${bytes(d.disk.free)} free`, d.disk.alarm)}
      {tile('people', 'People', d.db.users, `${d.db.sessions} signed-in sessions`)}
      {tile('overview', '₹0 guard', d.cost.allowPaid ? 'Paid on' : 'On', `₹${d.cost.spentMonthInr.toLocaleString('en-IN')} this month`, d.cost.allowPaid)}
      {tile('overview', 'Version', ver === 'current' ? 'Up to date' : ver === 'pending' ? 'Updating' : ver === 'failed' ? 'Failed' : ver === 'unmanaged' ? 'Manual' : '…', v.data?.running ? <span className="mono">{v.data.running.slice(0, 7)}</span> : 'checks every 5 min', ver === 'failed')}
    </div>
  );
}

/** A section's body mounts when it comes near the screen (or straight away when you jump or search to it). */
function Lazy({ on, children }: { on: boolean; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(on);
  useEffect(() => { if (on) setSeen(true); }, [on]);
  useEffect(() => {
    const el = ref.current; if (!el || seen) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return <div ref={ref} className="adm-body">{seen ? children() : <HexLoad label="Loading…" rows={2} />}</div>;
}

export function Admin() {
  const me = useOutletContext<Me>();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [now, setNow] = useState(loc.hash.slice(1) || 'overview');
  const [forced, setForced] = useState<string | null>(loc.hash.slice(1) || null);
  const search = useRef<HTMLInputElement>(null);
  const list = useMemo(() => SECTIONS.filter((s) => !s.owner || me.user.role === 'owner'), [me.user.role]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? list.filter((s) => words.every((w) => `${s.title} ${s.blurb} ${s.words}`.toLowerCase().includes(w))) : list;
  }, [q, list]);

  useEffect(() => { document.title = 'Admin panel · Hive'; }, []);
  // "/" jumps to the search, as on most admin consoles.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/input|textarea|select/i.test((e.target as HTMLElement).tagName) && !(e.target as HTMLElement).isContentEditable) { e.preventDefault(); e.stopPropagation(); search.current?.focus(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, []);
  // Follow the scroll: the bar marks the section you're reading.
  useEffect(() => {
    const els = shown.map((s) => document.getElementById(`adm-${s.id}`)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setNow(vis.target.id.slice(4));
    }, { rootMargin: '-120px 0px -60% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [shown]);
  // Opening /admin#people goes to People once the page is drawn.
  useEffect(() => { if (forced) requestAnimationFrame(() => document.getElementById(`adm-${forced}`)?.scrollIntoView({ block: 'start' })); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A link or the back button that changes only #section moves within the page.
  useEffect(() => {
    const h = () => { const id = location.hash.slice(1); if (id) { setForced(id); setNow(id); requestAnimationFrame(() => document.getElementById(`adm-${id}`)?.scrollIntoView({ block: 'start' })); } };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);

  const go = (id: string) => {
    setForced(id); setNow(id);
    history.replaceState(null, '', `#${id}`);
    requestAnimationFrame(() => document.getElementById(`adm-${id}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
  };

  return (
    <div className="adm">
      <header className="adm-head">
        <div>
          <h1>Admin panel</h1>
          <p className="lede">Everything about running this Hive, on one page. Press <kbd>/</kbd> to find a setting.</p>
        </div>
        <Link className="btn quiet sm" to="/settings"><Icon name="user" />Your settings</Link>
      </header>

      <Status go={go} />
      <Attention go={go} />

      <div className="adm-bar" role="navigation" aria-label="Admin sections">
        <label className="adm-find">
          <Icon name="search" size={16} />
          <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting" aria-label="Find a setting"
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) go(shown[0].id); if (e.key === 'Escape') setQ(''); }} />
          {!q && <kbd aria-hidden="true">/</kbd>}
        </label>
        <div className="adm-pills">
          {shown.map((s) => <a key={s.id} href={`#${s.id}`} className={now === s.id ? 'on' : undefined} aria-current={now === s.id ? 'location' : undefined} onClick={(e) => { e.preventDefault(); go(s.id); }}>{s.title}</a>)}
        </div>
      </div>

      {shown.length === 0 && <div className="card pad adm-none"><b>No setting matches “{q}”</b><p className="faint">Try “google”, “backup”, “invite” or “disk”.</p><button className="btn ghost sm" onClick={() => setQ('')}>Show everything</button></div>}

      {shown.map((s) => (
        <section key={s.id} id={`adm-${s.id}`} className="adm-sec" aria-labelledby={`adm-${s.id}-h`}>
          <header className="adm-sec-h">
            <span className="adm-ic"><Icon name={s.icon} size={18} /></span>
            <div><h2 id={`adm-${s.id}-h`}>{s.title}</h2><p>{s.blurb}</p></div>
          </header>
          <Lazy on={forced === s.id || !!q}>{s.body}</Lazy>
        </section>
      ))}
    </div>
  );
}

type TeamRow = { slug: string; name: string; role: string; members: number; googleDomain: string | null };
/** Admin's short view of teams: the ones you're in, and where to make or manage them. */
function TeamsBrief() {
  const { data } = useLoad<{ teams: TeamRow[] }>('/api/teams');
  if (!data) return <HexLoad label="Loading teams…" rows={2} />;
  return (
    <div className="card">
      {data.teams.length === 0 ? <p className="empty pad">No teams yet. <Link to="/teams">Make one</Link> for a group that signs in together.</p> : (
        <ul className="rows pad-x">
          {data.teams.map((t) => (
            <li key={t.slug}><Icon name="team" /><div className="grow"><b>{t.name}</b><small className="mono">{location.host}/{t.slug} · {t.members} {t.members === 1 ? 'person' : 'people'}{t.googleDomain ? ` · @${t.googleDomain}` : ''}</small></div><Link className="btn quiet sm" to={`/teams/${t.slug}`}>Manage<Icon name="arrow" /></Link></li>
          ))}
        </ul>
      )}
      <div className="adm-foot"><Link className="btn ghost sm" to="/teams"><Icon name="plus" />All teams and new team</Link></div>
    </div>
  );
}
