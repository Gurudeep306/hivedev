import { Palette } from './Palette';
import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useRevalidator } from 'react-router';
import { get, post, type Me } from '../api';
import { connectLive, disconnectLive, useLive } from '../live';
import { Icon, Mark, St } from './icons';
import { Dialog, useToast } from './kit';
import { useCrumbLabel } from './crumb';
import { StepUpGate } from './StepUp';
import { setTheme, useTheme } from '../theme';
import { LATEST, markSeen, RELEASES, seenLatest } from '../whatsnew';
import { DEMO } from '../demo/flag';
import { ChatList } from '../chat/ChatList';

const GROUPS: Record<string, string> = { '': 'Chat', c: 'Chat', build: 'Build', library: 'Chat', radar: 'Chat', inbox: 'Today', runs: 'Work', projects: 'Work', work: 'Work', playbooks: 'Work', review: 'Work', bridges: 'Your AI', agents: 'Your AI', keyring: 'Your AI', fuel: 'Your AI', settings: 'Account', control: 'Admin' };
const SUB: Record<string, string> = { memory: 'Memory', scout: 'Scout', notifications: 'Notifications', activity: 'Your activity', advanced: 'Advanced', members: 'Members', github: 'GitHub', backups: 'Backups', audit: 'Audit log', terms: 'Terms cards', instance: 'Server', new: 'New' };
/** g then a key: jump anywhere, like Linear and GitHub. */
const GO: Record<string, [string, string]> = { h: ['/', 'New chat'], y: ['/library', 'Library'], m: ['/radar', 'Free-limit radar'], d: ['/build', 'Build'], i: ['/inbox', 'Inbox'], r: ['/runs', 'Runs'], p: ['/projects', 'Projects'], w: ['/work', 'Work Orders'], l: ['/playbooks', 'Playbooks'], b: ['/bridges', 'Bridge'], a: ['/agents', 'Agents & Models'], k: ['/keyring', 'Keyring'], f: ['/fuel', 'Fuel'], s: ['/settings', 'Settings'] };
const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], dialog[open]');
const TITLES: Record<string, string> = { '': 'Chat', c: 'Chat', build: 'Build', library: 'Library', radar: 'Free-limit radar', settings: 'Settings', control: 'Admin panel', keyring: 'Keyring', fuel: 'Fuel', agents: 'Agents & Models', bridges: 'Bridges', projects: 'Projects', work: 'Work Orders', runs: 'Runs', inbox: 'Inbox', review: 'Review Deck', playbooks: 'Playbooks' };

export function Shell({ me }: { me: Me }) {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const theme = useTheme();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const [online, setOnline] = useState(true);
  const [menu, setMenu] = useState(false);
  const [pal, setPal] = useState(false);
  const [keys, setKeys] = useState(false);
  const [news, setNews] = useState(false);
  const [newSeen, setNewSeen] = useState(seenLatest);
  const crumb = useCrumbLabel();
  useEffect(() => {
    let g = 0;
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setMenu(false); setPal((x) => !x); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === '?') { e.preventDefault(); setKeys(true); return; }
      if (e.key === '/') { e.preventDefault(); setPal(true); return; }
      if (e.key === 'c') { nav('/work/new'); return; }
      if (e.key === 'g') { g = Date.now(); return; }
      const to = GO[e.key.toLowerCase()];
      if (to && Date.now() - g < 1200) { g = 0; nav(to[0]); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [nav]);
  useEffect(() => setMenu(false), [loc.pathname]);
  // Accurate tab titles: the page, then Hive
  useEffect(() => {
    const sec = loc.pathname.split('/')[1] ?? '';
    const admin = /^\/settings\/(admin|members|github|backups|audit|terms|instance)/.test(loc.pathname);
    const sub = SUB[loc.pathname.split('/')[2] ?? ''];
    document.title = `${crumb ?? (sub && sub !== 'New' ? sub : null) ?? (admin ? 'Admin panel' : TITLES[sec] ?? 'Hive')} · Hive`;
  }, [loc.pathname, crumb]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    addEventListener('keydown', esc);
    document.querySelector<HTMLElement>('#side a, #side button')?.focus();
    return () => removeEventListener('keydown', esc);
  }, [menu]);

  useEffect(() => { connectLive(); return () => disconnectLive(); }, []);
  type MiniBridge = { id: string; name: string; online: boolean; lastSeenAt: number | null; agents: { name: string; installed: boolean; signedIn: string }[] };
  const [bridges, setBridges] = useState<MiniBridge[]>([]);
  const loadBridges = useCallback(() => { get<{ bridges: MiniBridge[] }>('/api/bridges').then((r) => setBridges(r.bridges), () => undefined); }, []);
  useEffect(loadBridges, [loadBridges]);
  const bridge = bridges.find((b) => b.online) ?? bridges[0];
  const [needs, setNeeds] = useState(0);
  const loadInbox = useCallback(() => { get<{ counts: { needsYou: number } }>('/api/inbox').then((r) => setNeeds(r.counts.needsYou), () => undefined); }, []);
  useEffect(loadInbox, [loadInbox]);
  useEffect(() => { const on = () => setOnline(navigator.onLine); addEventListener('online', on); addEventListener('offline', on); return () => { removeEventListener('online', on); removeEventListener('offline', on); }; }, []);
  useLive(useCallback((type, p) => {
    if (type === 'bridge.online' || type === 'bridge.offline' || type === 'bridge.agents' || type === 'bridge.removed' || type === 'bridge.paired') loadBridges();
    if (type === 'inbox.new' || type === 'inbox.answered') loadInbox();
    if (type === 'inbox.new' && p.data.kind !== 'notify') toast({ kind: 'need', title: p.data.title, body: 'In your Inbox.' });
    if (type === 'run.done') toast({ kind: 'done', title: `Run finished: ${p.data.title}` });
    if (type === 'run.failed') toast({ kind: 'fail', title: `Run stopped: ${p.data.title}`, body: p.data.note });
    if (type === 'member.joined') toast({ kind: 'done', title: `${p.data.displayName} joined`, body: `as ${p.data.role}` });
    if (type === 'break-glass') { toast({ kind: 'fail', title: 'Break-glass used', body: `by ${p.data.by}. Runs are paused.` }); revalidate(); }
    if (type === 'backup.verify_failed') toast({ kind: 'fail', title: 'A backup failed its restore test', body: 'Open Admin panel → Backups.' });
    if (type === 'fuel.alert') toast({ kind: p.data.threshold >= 100 ? 'fail' : 'need', title: `${p.data.label} passed ${p.data.threshold}%`, body: 'See Fuel for when it resets.' });
    if (type === 'security' && p.data.kind === 'recovery_used') toast({ kind: 'need', title: 'A recovery code was used', body: 'Make new codes in Settings.' });
  }, [toast, revalidate, loadBridges, loadInbox]));

  const signOut = async () => { await post('/api/auth/logout'); disconnectLive(); nav('/sign-in'); };
  const section = loc.pathname.split('/')[1] ?? '';
  const chatMode = section === '' || section === 'c' || section === 'library' || section === 'radar';
  const adminPage = /^\/settings\/(admin|members|github|backups|audit|terms|instance)/.test(loc.pathname);
  const item = (to: string, icon: string, label: string, extra?: React.ReactNode, soon = false) => (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => ((to === '/settings' ? isActive && !adminPage : isActive || (to === '/runs' && section === 'review')) ? 'on' : undefined)} aria-disabled={soon || undefined} title={soon ? 'Arrives in a later phase' : undefined}>
      <Icon name={icon} />{label}{extra}{soon && <span className="count soon">soon</span>}
    </NavLink>
  );

  return (
    <div className={chatMode ? 'app chat-mode' : 'app'}>
      <aside id="side" className={`side${menu ? ' open' : ''}`} aria-label="Main">
        <button className="btn quiet icon-only side-close" aria-label="Close menu" onClick={() => setMenu(false)}><Icon name="x" /></button>
        <div className="ws" title={location.host}><Mark size={24} build /><div className="ws-name">Hive</div>{chatMode && <Link to="/" className="btn quiet icon-only ws-new" aria-label="New chat" onClick={() => setMenu(false)}><Icon name="edit" /></Link>}</div>
        {!chatMode && <button className="search" onClick={() => { setMenu(false); setPal(true); }}><Icon name="search" /><span>Search or ask</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button>}
        {chatMode ? (
          <>
            <Link to="/" className="btn ghost new-chat" onClick={() => setMenu(false)}><Icon name="plus" />New chat<kbd>G H</kbd></Link>
            <ChatList onNavigate={() => setMenu(false)} />
            <nav className="nav nav-chat" aria-label="More">
              {item('/library', 'library', 'Library')}
              {item('/radar', 'radar', 'Free limits')}
              {item('/build', 'build', 'Build', needs > 0 ? <span className="count" title="Needs you">{needs}</span> : null)}
              {item('/keyring', 'key', 'Your AIs')}
              {item('/settings', 'gear', 'Settings')}
              {admin && item('/settings/admin', 'shield', 'Admin panel')}
            </nav>
          </>
        ) : (
        <nav className="nav">
          <NavLink to="/" className="back-chat"><Icon name="chat" />Chats</NavLink>
          <div className="nav-label">Build</div>
          {item('/build', 'home', 'Overview')}
          {item('/inbox', 'inbox', 'Inbox', needs > 0 ? <span className="count" title="Needs you">{needs}</span> : null)}
          <div className="nav-label">Work</div>
          {item('/runs', 'runs', 'Runs')}
          {item('/projects', 'folder', 'Projects')}
          {item('/work', 'plus', 'Work Orders')}
          {item('/playbooks', 'refresh', 'Playbooks')}
          <div className="nav-label">Your AI</div>
          {item('/bridges', 'plug', 'Bridge')}
          {item('/agents', 'agents', 'Agents & Models')}
          {item('/keyring', 'key', 'Keyring')}
          {item('/fuel', 'fuel', 'Fuel')}
          <div className="nav-label">{admin ? 'Account & admin' : 'Account'}</div>
          {item('/settings', 'gear', 'Settings')}
          {admin && item('/settings/admin', 'shield', 'Admin panel')}
        </nav>
        )}
        <div className="side-foot">
          {bridge && (
            <NavLink to="/bridges" className="bridge-card" aria-label={`Bridge ${bridge.name}: ${bridge.online ? 'online' : 'offline'}`}>
              <b><St kind={bridge.online ? 'live' : 'warn'} />{bridge.name}</b>
              <span className="faint" style={{ fontSize: 12 }}>{bridge.online ? `Online · ${bridge.agents.filter((a) => a.installed && a.signedIn === 'yes').map((a) => a.name).join(', ') || 'no agents signed in'}` : 'Offline: run hive-bridge start'}</span>
            </NavLink>
          )}
          {!online && <div className="bridge-card"><b><St kind="warn" />Offline</b><span className="faint" style={{ fontSize: 12 }}>Changes wait until you’re back.</span></div>}
          <button className="whatsnew" onClick={() => { setNews(true); markSeen(); setNewSeen(true); }}>
            {!newSeen && <St kind="need" />}<span className="wn-l">What’s new{!newSeen && <span className="sr-only"> (unread)</span>}</span><span className="mono faint">{LATEST}</span>
          </button>
          <div className="me">
            <span className="avatar">{me.user.displayName.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
            <div style={{ minWidth: 0, flex: 1 }}><b>{me.user.displayName}</b><small style={{ textTransform: 'capitalize' }}>{me.user.role}</small></div>
            <button className="btn quiet icon-only" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
            <button className="btn quiet icon-only" aria-label="Sign out" onClick={() => void signOut()}><Icon name="logout" /></button>
          </div>
        </div>
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} aria-hidden="true" />}
      <div className="panel">
        <header className="bar">
          <button className="btn quiet icon-only menu-btn" aria-label="Open menu" aria-expanded={menu} aria-controls="side" onClick={() => setMenu(true)}><Icon name="menu" size={18} /></button>
          <div className="crumbs">{loc.pathname === '/' ? null : (() => {
            // host / section / the thing you're looking at. Every crumb but the last is a link.
            const top = chatMode && section !== 'library' && section !== 'radar' ? ['/', 'Chat'] : adminPage ? ['/settings/admin', 'Admin panel'] : section === 'review' ? ['/runs', 'Runs'] : [`/${section}`, TITLES[section] ?? section];
            const seg = loc.pathname.split('/')[2];
            const leaf = crumb ?? (seg === 'new' ? `New ${top[1] === 'Work Orders' ? 'Work Order' : top[1] === 'Playbooks' ? 'Playbook' : ''}`.trim() : seg && seg !== 'admin' ? SUB[seg] : undefined);
            if (!adminPage && section !== 'review' && !TITLES[section]) return <b>{leaf ?? 'Hive'}</b>;
            return leaf ? <><Link to={top[0]!}>{top[1]}</Link><span className="crumb-sep">/</span><b title={leaf}>{leaf}</b></> : <b>{top[1]}</b>;
          })()}</div>
          <div className="right"><button className="btn quiet icon-only pal-btn" aria-label="Search or ask" title="Search or ask (Ctrl K)" onClick={() => setPal(true)}><Icon name="search" size={18} /></button>{DEMO ? <a className="pill demo-pill" href="https://github.com/gurudeep306/hivedev/tree/claude/youthful-darwin-wijb7u/hive#run-it" title="Sample data recorded from a real Hive. Nothing you do here is saved."><span className="pill-long">Demo · sample data · Install Hive</span><span className="pill-short">Demo</span></a> : me.passkeys === 0 && <NavLink to="/settings" className="pill need quiet"><St kind="need" /><span className="pill-long">{me.oldPasskeys ? `Add a passkey for ${me.site}` : 'Add a passkey'}</span><span className="pill-short">Passkey</span></NavLink>}</div>
        </header>
        <div className={chatMode && section !== 'library' && section !== 'radar' ? 'scroll chat-host' : 'scroll'}><main className={chatMode && section !== 'library' && section !== 'radar' ? 'page chat-page' : 'page'} id="main" key={chatMode && section !== 'library' && section !== 'radar' ? 'chat' : section} style={{ '--eyebrow': `"${GROUPS[section] ?? 'Hive'}"` } as React.CSSProperties}><Outlet context={me} /></main></div>
        <nav className="tabbar" aria-label="Quick">
          {([['/', 'chat', 'Chat'], ['/build', 'build', 'Build'], ['/inbox', 'inbox', 'Inbox'], ['/settings', 'gear', 'Settings']] as const).map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : undefined)}>
              <Icon name={icon} size={20} />{label}{to === '/inbox' && needs > 0 && <span className="badge">{needs}</span>}
            </NavLink>
          ))}
        </nav>
      </div>
      <Palette open={pal} onClose={() => setPal(false)} />
      <Dialog open={keys} title="Keyboard shortcuts" wide onClose={() => setKeys(false)}>
        <div className="keys-grid">
          <section><h3>Anywhere</h3><dl>
            <div><dt>Search or ask</dt><dd><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}</kbd><kbd>K</kbd> or <kbd>/</kbd></dd></div>
            <div><dt>New Work Order</dt><dd><kbd>C</kbd></dd></div>
            <div><dt>This list</dt><dd><kbd>?</kbd></dd></div>
            <div><dt>Close a dialog</dt><dd><kbd>Esc</kbd></dd></div>
          </dl><h3>Review Deck</h3><dl>
            <div><dt>Next / previous file</dt><dd><kbd>J</kbd><kbd>K</kbd></dd></div>
          </dl></section>
          <section><h3>Go to</h3><dl>
            {Object.entries(GO).map(([k, [, label]]) => <div key={k}><dt>{label}</dt><dd><kbd>G</kbd><kbd>{k.toUpperCase()}</kbd></dd></div>)}
          </dl></section>
        </div>
      </Dialog>
      <Dialog open={news} title="What’s new" wide onClose={() => setNews(false)}>
        {RELEASES.map((r) => (
          <section key={r.version} className="release">
            <h3><span className="mono">{r.version}</span> {r.title}</h3>
            <p className="faint"><time dateTime={r.date}>{new Date(r.date + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</time></p>
            <ul>{r.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </section>
        ))}
        <p className="faint release-more">Every change is in <a href="https://github.com/gurudeep306/hivedev/blob/claude/youthful-darwin-wijb7u/hive/CHANGELOG.md" target="_blank" rel="noopener">the changelog</a>.</p>
      </Dialog>
      <StepUpGate hasPasskey={me.passkeys > 0} hasPassword={me.hasPassword} />
    </div>
  );
}
