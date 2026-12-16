import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useOutletContext } from 'react-router';
import type { Me } from '../api';
import { Icon, St } from '../ui/icons';
import { bytes, HexLoad } from '../ui/kit';
import { Audit, Backups, GitHub, Instance, Members, Overview, Terms } from './Control';
import { SignInSettings } from './SignInSettings';
import { Catalogs } from './AdminCatalogs';
import { Attention, UsageSection } from './AdminUsage';
import { AdminAccess, Announce, Limits, Reports, Retention } from './AdminPolicy';
import { useLoad } from './Settings';
import '../styles/admin.css';

/*
 * The Admin panel: one column, five tabs (Overview, People, AI & usage, Data & safety, Server), each holding a few
 * sections. A search finds a setting in any tab. Old links to a section (/admin#signin) open its tab.
 */

type Group = 'overview' | 'people' | 'ai' | 'data' | 'server';
type Sec = { id: string; group: Group; title: string; icon: string; blurb: string; words: string; owner?: boolean; body: (me: Me) => ReactNode };
const GROUPS: { id: Group; title: string; icon: string; lede: string }[] = [
  { id: 'overview', title: 'Overview', icon: 'radar', lede: 'How the server is doing, what needs you, and a message for everyone.' },
  { id: 'people', title: 'People', icon: 'agents', lede: 'Who is on this Hive, their limits, the teams they’re in and how they sign in.' },
  { id: 'ai', title: 'AI & usage', icon: 'chart', lede: 'What people use, reports to download, where the lists of AIs come from and each provider’s terms.' },
  { id: 'data', title: 'Data & safety', icon: 'lock', lede: 'Backups, a record of every change, how long data is kept and who may use admin tools.' },
  { id: 'server', title: 'Server', icon: 'gear', lede: 'This Hive’s name, address and hosting, and its GitHub App.' },
];
const SECTIONS: Sec[] = [
  { id: 'overview', group: 'overview', title: 'Server health', icon: 'radar', blurb: 'CPU, memory, disk, the ₹0 guard, hosting and the running version.', words: 'cpu memory ram disk storage cost rupees guard hosting version update uptime database', body: () => <Overview /> },
  { id: 'people', group: 'people', title: 'People & invites', icon: 'agents', blurb: 'Who is on this Hive, their roles, invite links, requests to join and bans.', words: 'members users roles invite link signup sign-up disable passkeys admin viewer', body: () => <Members /> },
  { id: 'announce', group: 'overview', title: 'Announcement', icon: 'info', blurb: 'One message at the top of every page for everyone, such as planned downtime.', words: 'announcement banner message notice maintenance downtime broadcast everyone', body: () => <Announce /> },
  { id: 'limits', group: 'people', title: 'Limits', icon: 'chart', blurb: 'How many requests members can make a day, and which AIs they can use. For everyone or one person.', words: 'limit cap quota daily requests allow block ais models restrict per person', body: () => <Limits /> },
  { id: 'usage', group: 'ai', title: 'Usage', icon: 'chart', blurb: 'Requests and failures over 30 days, by AI and by person. Counts only, never what anyone asked.', words: 'usage requests errors failed activity last seen active people chart stats analytics ais bridges', body: () => <UsageSection /> },
  { id: 'reports', group: 'ai', title: 'Reports', icon: 'download', blurb: 'Usage as spreadsheet files, and a weekly summary in your Inbox.', words: 'report export csv download spreadsheet weekly summary inbox email', body: () => <Reports /> },
  { id: 'teams', group: 'people', title: 'Teams', icon: 'team', blurb: 'Groups with their own sign-in address, join code and Google domain.', words: 'team group join code domain workspace', body: () => <TeamsBrief /> },
  { id: 'signin', group: 'people', title: 'Sign-in', icon: 'passkey', blurb: 'Who can join, Google and GitHub sign-in, the bot check and limits for new accounts.', words: 'google github oauth login client id secret redirect sso signup sign-up approval invite open turnstile bot captcha throwaway disposable email ban new account limit', body: () => <SignInSettings /> },
  { id: 'github', group: 'server', title: 'GitHub', icon: 'github', blurb: 'The Hive GitHub App, the repositories it can reach and the cloud box.', words: 'github app repository repo install codespace cloud box copilot', body: () => <GitHub /> },
  { id: 'catalogs', group: 'ai', title: 'Catalogs', icon: 'library', blurb: 'Where Hive’s lists of AIs, free models, extensions, agents and skills come from, and what’s new.', words: 'catalog models providers free openrouter extensions mcp registry agents skills sync refresh new updates models.dev', body: () => <Catalogs /> },
  { id: 'backups', group: 'data', title: 'Backups', icon: 'download', blurb: 'Encrypted backups of the database, with a restore test.', words: 'backup restore download export database', owner: true, body: () => <Backups /> },
  { id: 'retention', group: 'data', title: 'Data retention', icon: 'trash', blurb: 'Delete old chats and long-disabled accounts by themselves, once a day.', words: 'retention delete old chats purge cleanup disabled accounts keep days privacy gdpr', body: (me) => <Retention me={me} /> },
  { id: 'access', group: 'data', title: 'Admin access', icon: 'passkey', blurb: 'Require a passkey sign-in for admin tools.', words: 'passkey only admin security sign-in mfa 2fa require', body: (me) => <AdminAccess me={me} /> },
  { id: 'audit', group: 'data', title: 'Audit log', icon: 'lock', blurb: 'Every sign-in and every change anyone made, newest first.', words: 'audit log history events security who changed', body: () => <Audit /> },
  { id: 'terms', group: 'ai', title: 'Terms cards', icon: 'info', blurb: 'What each AI provider’s terms allow, shown before people connect them.', words: 'terms tos provider rules cards policy', body: () => <Terms /> },
  { id: 'server', group: 'server', title: 'Server', icon: 'gear', blurb: 'This Hive’s name, address, hosting provider and free-hosting reminder.', words: 'instance name origin address hosting provider azure reminder settings', body: () => <Instance /> },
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

/** Which tab a #hash opens: a tab's own name, or any section in it. */
const groupOf = (h: string): Group => (GROUPS.find((g) => g.id === h)?.id ?? SECTIONS.find((s) => s.id === h)?.group ?? 'overview');

export function Admin() {
  const me = useOutletContext<Me>();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Group>(groupOf(loc.hash.slice(1)));
  const search = useRef<HTMLInputElement>(null);
  const list = useMemo(() => SECTIONS.filter((s) => !s.owner || me.user.role === 'owner'), [me.user.role]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? list.filter((s) => words.every((w) => `${s.title} ${s.blurb} ${s.words}`.toLowerCase().includes(w))) : null;
  }, [q, list]);
  const shown = found ?? list.filter((s) => s.group === tab);
  const g = GROUPS.find((x) => x.id === tab)!;

  useEffect(() => { document.title = `${found ? 'Admin panel' : g.title} · Admin · Hive`; }, [g.title, found]);
  // On a phone the tab row scrolls sideways: keep the open tab in sight.
  useEffect(() => { document.querySelector('.adm-pills a.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);
  // "/" jumps to the search, as on most admin consoles.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/input|textarea|select/i.test((e.target as HTMLElement).tagName) && !(e.target as HTMLElement).isContentEditable) { e.preventDefault(); e.stopPropagation(); search.current?.focus(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, []);
  // /admin#signin opens People and scrolls to Sign-in; the back button moves between tabs too.
  // Sections above it load their data after the jump and grow, so keep it in place for a moment unless you scroll yourself.
  const reach = (id: string) => {
    if (!SECTIONS.some((s) => s.id === id && s.group !== id)) return;
    let moved = false;
    const mine = () => { moved = true; };
    const opts = { once: true, passive: true } as const;
    addEventListener('wheel', mine, opts); addEventListener('touchstart', mine, opts); addEventListener('keydown', mine, opts);
    for (const ms of [0, 250, 700, 1500]) setTimeout(() => { if (!moved) document.getElementById(`adm-${id}`)?.scrollIntoView({ block: 'start' }); }, ms);
  };
  useEffect(() => { reach(loc.hash.slice(1)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = () => { const id = location.hash.slice(1); setQ(''); setTab(groupOf(id)); reach(id); };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);

  /** Open a tab or a section in it (from the status strip, the attention list or a search result). */
  const go = (id: string) => {
    setQ(''); setTab(groupOf(id));
    history.pushState(null, '', `#${id}`);
    reach(id);
    if (GROUPS.some((x) => x.id === id)) scrollTo({ top: 0 });
  };

  return (
    <div className="adm">
      <header className="adm-head">
        <div>
          <h1>Admin panel</h1>
          <p className="lede">Everything about running this Hive. Press <kbd>/</kbd> to find a setting.</p>
        </div>
        <Link className="btn quiet sm" to="/settings"><Icon name="user" />Your settings</Link>
      </header>

      <div className="adm-bar" role="navigation" aria-label="Admin tabs">
        <label className="adm-find">
          <Icon name="search" size={16} />
          <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting" aria-label="Find a setting"
            onKeyDown={(e) => { if (e.key === 'Enter' && found?.[0]) go(found[0].id); if (e.key === 'Escape') setQ(''); }} />
          {!q && <kbd aria-hidden="true">/</kbd>}
        </label>
        <div className="adm-pills">
          {GROUPS.map((x) => {
            const n = found?.filter((s) => s.group === x.id).length;
            const on = !found && tab === x.id;
            return <a key={x.id} href={`#${x.id}`} className={`${on ? 'on' : ''}${found && !n ? ' dim' : ''}` || undefined} aria-current={on ? 'page' : undefined}
              onClick={(e) => { e.preventDefault(); go(x.id); }}><Icon name={x.icon} size={15} />{x.title}{found && n ? <span className="n">{n}</span> : null}</a>;
          })}
        </div>
      </div>

      {found
        ? <p className="adm-lede faint" role="status">{found.length ? `${found.length} ${found.length === 1 ? 'setting matches' : 'settings match'} “${q}”` : ''}</p>
        : <p className="adm-lede faint">{g.lede}</p>}

      {!found && tab === 'overview' && <><Status go={go} /><Attention go={go} /></>}

      {found?.length === 0 && <div className="card pad adm-none"><b>No setting matches “{q}”</b><p className="faint">Try “google”, “backup”, “invite” or “disk”.</p><button className="btn ghost sm" onClick={() => setQ('')}>Clear the search</button></div>}

      {shown.map((s) => (
        <section key={s.id} id={`adm-${s.id}`} className="adm-sec" aria-labelledby={`adm-${s.id}-h`}>
          <header className="adm-sec-h">
            <span className="adm-ic"><Icon name={s.icon} size={18} /></span>
            <div><h2 id={`adm-${s.id}-h`}>{s.title}{found && <span className="chip">{GROUPS.find((x) => x.id === s.group)!.title}</span>}</h2><p>{s.blurb}</p></div>
          </header>
          <div className="adm-body">{s.body(me)}</div>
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
