import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useRevalidator } from 'react-router';
import { post, type Me } from '../api';
import { connectLive, disconnectLive, useLive } from '../live';
import { Icon, Mark, St } from './icons';
import { useToast } from './kit';
import { StepUpGate } from './StepUp';
import { setTheme, useTheme } from '../theme';

const TITLES: Record<string, string> = { '': 'Home', settings: 'Settings', control: 'Control room', keyring: 'Keyring', fuel: 'Fuel' };

export function Shell({ me }: { me: Me }) {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const theme = useTheme();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const [online, setOnline] = useState(true);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [loc.pathname]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    addEventListener('keydown', esc);
    document.querySelector<HTMLElement>('#side a, #side button')?.focus();
    return () => removeEventListener('keydown', esc);
  }, [menu]);

  useEffect(() => { connectLive(); return () => disconnectLive(); }, []);
  useEffect(() => { const on = () => setOnline(navigator.onLine); addEventListener('online', on); addEventListener('offline', on); return () => { removeEventListener('online', on); removeEventListener('offline', on); }; }, []);
  useLive(useCallback((type, p) => {
    if (type === 'member.joined') toast({ kind: 'done', title: `${p.data.displayName} joined`, body: `as ${p.data.role}` });
    if (type === 'break-glass') { toast({ kind: 'fail', title: 'Break-glass used', body: `by ${p.data.by}. Runs are paused.` }); revalidate(); }
    if (type === 'backup.verify_failed') toast({ kind: 'fail', title: 'A backup failed its restore test', body: 'Open Control room → Backups.' });
    if (type === 'fuel.alert') toast({ kind: p.data.threshold >= 100 ? 'fail' : 'need', title: `${p.data.label} passed ${p.data.threshold}%`, body: 'See Fuel for when it resets.' });
    if (type === 'security' && p.data.kind === 'recovery_used') toast({ kind: 'need', title: 'A recovery code was used', body: 'Make new codes in Settings.' });
  }, [toast, revalidate]));

  const signOut = async () => { await post('/api/auth/logout'); disconnectLive(); nav('/sign-in'); };
  const section = loc.pathname.split('/')[1] ?? '';
  const item = (to: string, icon: string, label: string, extra?: React.ReactNode, soon = false) => (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : undefined)} aria-disabled={soon || undefined} title={soon ? 'Arrives in a later phase' : undefined}>
      <Icon name={icon} />{label}{extra}{soon && <span className="count soon">soon</span>}
    </NavLink>
  );

  return (
    <div className="app">
      <aside id="side" className={`side${menu ? ' open' : ''}`} aria-label="Main">
        <button className="btn quiet icon-only side-close" aria-label="Close menu" onClick={() => setMenu(false)}><Icon name="x" /></button>
        <div className="ws"><Mark size={22} /><div><div className="ws-name">Hive</div><div className="ws-sub">{location.host}</div></div></div>
        <button className="search" disabled title="Search and ask arrive with runs (phase 5)"><Icon name="search" /><span>Search or ask</span><kbd>⌘K</kbd></button>
        <nav className="nav">
          {item('/', 'home', 'Home')}
          {item('/inbox', 'inbox', 'Inbox', null, true)}
          {item('/runs', 'runs', 'Runs', null, true)}
          {item('/projects', 'folder', 'Projects', null, true)}
          <div className="nav-label">Resources</div>
          {item('/fuel', 'fuel', 'Fuel')}
          {item('/agents', 'agents', 'Agents', null, true)}
          {item('/keyring', 'key', 'Keyring')}
          {item('/bridges', 'plug', 'Bridges', null, true)}
          <div className="nav-label">{admin ? 'Admin' : 'You'}</div>
          {admin && item('/control', 'shield', 'Control room')}
          <a href="/design/index.html?screen=design" target="_blank" rel="noopener"><Icon name="palette" />Design system</a>
          {item('/settings', 'gear', 'Settings')}
        </nav>
        <div className="side-foot">
          {!online && <div className="bridge-card"><b><St kind="warn" />Offline</b><span className="faint" style={{ fontSize: 12 }}>Changes wait until you’re back.</span></div>}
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
          <div className="crumbs">{location.host}<span>/</span><b>{TITLES[section] ?? section}</b></div>
          <div className="right">{me.passkeys === 0 && <NavLink to="/settings" className="pill need"><St kind="need" />Add a passkey</NavLink>}</div>
        </header>
        <div className="scroll"><main className="page" id="main"><Outlet context={me} /></main></div>
      </div>
      <StepUpGate hasPasskey={me.passkeys > 0} hasPassword={me.hasPassword} />
    </div>
  );
}
