import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useRevalidator, useSearchParams } from 'react-router';
import '../styles/admin.css';
import { del, get, message, patch, post, put, type Me } from '../api';
import { addPasskey, passkeyError, passkeysSupported } from '../passkey';
import { getLook, setLook, setTheme, themePref, type Look, type ThemePref } from '../theme';
import { Icon, St } from '../ui/icons';
import { ago, Banner, Dialog, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { RecoveryCodes } from '../ui/RecoveryCodes';
import { GoogleMark } from '../ui/GoogleMark';
import { LINK_RESULT } from '../signin-errors';

type Tab = { to: string; label: string; icon: string; words: string };
const TABS: Tab[] = [
  { to: '/settings', label: 'Account', icon: 'user', words: 'profile name display username time zone github copilot connect' },
  { to: '/settings/security', label: 'Security', icon: 'passkey', words: 'passkey password recovery codes google github sign-in login devices sessions sign out' },
  { to: '/settings/chat', label: 'Chat & AI', icon: 'chat', words: 'default ai model auto instructions custom answer length short detailed language hindi web search send enter ctrl' },
  { to: '/settings/appearance', label: 'Appearance', icon: 'sun', words: 'theme dark light system text size font width wide motion animation reduce' },
  { to: '/settings/memory', label: 'Memory', icon: 'brain', words: 'memory remember facts forget' },
  { to: '/settings/scout', label: 'Scout', icon: 'agents', words: 'scout assistant conversation clear' },
  { to: '/settings/notifications', label: 'Notifications', icon: 'inbox', words: 'notifications push quiet hours devices alerts' },
  { to: '/settings/activity', label: 'Your activity', icon: 'runs', words: 'activity history sign-ins changes log' },
  { to: '/settings/advanced', label: 'Advanced', icon: 'menu', words: 'advanced pages menu every page build' },
];

/*
 * Settings: one column. A search box and a row of tabs on top (as in the Admin panel), one tab's settings below.
 */
export function SettingsLayout() {
  const me = useOutletContext<Me>();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [q, setQ] = useState('');
  const find = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? TABS.filter((t) => words.every((w) => `${t.label} ${t.words}`.toLowerCase().includes(w))) : TABS;
  }, [q]);
  const here = TABS.find((t) => t.to === pathname.replace(/\/$/, '')) ?? TABS[0]!;
  useEffect(() => { document.title = `${here.label} · Settings · Hive`; }, [here]);
  // "/" jumps to the search, as in the Admin panel.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/input|textarea|select/i.test((e.target as HTMLElement).tagName) && !(e.target as HTMLElement).isContentEditable) { e.preventDefault(); e.stopPropagation(); find.current?.focus(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, []);
  return (
    <div className="adm set">
      <header className="adm-head">
        <div><h1>Settings</h1><p className="lede">Your account, how Hive answers and how it looks. Press <kbd>/</kbd> to find a setting.</p></div>
        {admin && <Link className="btn quiet sm" to="/admin"><Icon name="shield" />Admin panel</Link>}
      </header>
      <div className="adm-bar" role="navigation" aria-label="Settings sections">
        <label className="adm-find">
          <Icon name="search" size={16} />
          <input ref={find} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a setting" aria-label="Find a setting"
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { nav(shown[0].to); setQ(''); } if (e.key === 'Escape') setQ(''); }} />
          {!q && <kbd aria-hidden="true">/</kbd>}
        </label>
        <div className="adm-pills">
          {shown.map((t) => <NavLink key={t.to} to={t.to} end className={({ isActive }) => (isActive ? 'on' : undefined)} onClick={() => setQ('')}>{t.label}</NavLink>)}
          {shown.length === 0 && <span className="faint">No setting matches “{q}”</span>}
        </div>
      </div>
      <div className="set-body"><Outlet context={me} /></div>
    </div>
  );
}

/** Load JSON from url; pass null while there is nothing to load yet (no request is made). */
function useLoad<T>(url: string | null) {
  const [data, setData] = useState<T>();
  const [err, setErr] = useState<string>();
  const reload = useCallback(() => { if (url) get<T>(url).then(setData, (e) => setErr(message(e))); }, [url]);
  useEffect(reload, [reload]);
  return { data, err, reload };
}
export { useLoad };

const ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return ['UTC']; } })();

type Passkey = { id: string; name: string; createdAt: number; lastUsedAt: number | null; backedUp: boolean; deviceType: string; site?: string; here?: boolean };
type Ident = { id: string; provider: string; email: string | null; createdAt: number; lastUsedAt: number | null };
type Sess = { id: string; current: boolean; createdAt: number; lastSeenAt: number; method: string; userAgent: string | null; ip: string | null };

export const device = (ua: string | null) => {
  if (!ua) return 'Unknown device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|node/i.test(ua) ? 'Script' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
};

export const Account = () => <AccountPage part="account" />;
export const Security = () => <AccountPage part="security" />;

function AccountPage({ part }: { part: 'account' | 'security' }) {
  const sec = part === 'security';
  const me = useOutletContext<Me>();
  const { revalidate } = useRevalidator();
  const toast = useToast();
  const [params] = useSearchParams();
  const pk = useLoad<{ passkeys: Passkey[]; site?: string }>('/api/passkeys');
  const ss = useLoad<{ sessions: Sess[] }>('/api/sessions');
  const gha = useLoad<{ account: { login: string; connectedAt: number } | null; available: boolean }>('/api/github/account');
  const ids = useLoad<{ google: boolean; github?: boolean; identities: Ident[] }>('/api/auth/identities');
  const [busy, setBusy] = useState<string>();
  const [codes, setCodes] = useState<string[]>();
  const [name, setName] = useState(me.user.displayName);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const refresh = () => { pk.reload(); ss.reload(); gha.reload(); ids.reload(); revalidate(); };
  const gcode = params.get('google');
  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { await fn(); if (done) toast({ kind: 'done', title: done }); refresh(); return true; } catch (e) { toast({ kind: 'fail', title: message(e) }); return false; } finally { setBusy(undefined); }
  };

  return (
    <div className="vstack">
      {!sec && params.get('github') === 'connected' && <Banner kind="info" title="GitHub account connected">Copilot’s cloud agent can now work for you on runs you allow it to lead.</Banner>}
      {sec && params.get('github') === 'linked' && <Banner kind="info" title="GitHub sign-in connected">You can now sign in with GitHub on the sign-in page.</Banner>}
      {sec && params.get('github') && !['connected', 'linked'].includes(params.get('github')!) && <Banner kind="warn" title="GitHub didn’t connect">{LINK_RESULT(params.get('github')!, 'GitHub')}</Banner>}
      {sec && gcode && (gcode === 'linked'
        ? <Banner kind="info" title="Google account connected">You can now sign in with Google on the sign-in page.</Banner>
        : <Banner kind="warn" title="Google didn’t connect">{LINK_RESULT(gcode)}</Banner>)}
      {sec && params.get('recovered') && <Banner kind="warn" title="You signed in with a recovery code">Add a new passkey now and remove any you lost. {me.recoveryCodesLeft} codes left.</Banner>}

      {!sec && <section className="card pad">
        <div className="sec-h"><h2>Profile</h2></div>
        <div className="form-row">
          <Field id="dn" label="Display name"><input id="dn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field id="un" label="Username"><input id="un" className="input" value={me.user.username} disabled /></Field>
          <button className="btn ghost" disabled={name.trim() === me.user.displayName || !name.trim() || busy === 'name'} onClick={() => void run('name', () => patch('/api/me', { displayName: name.trim() }), 'Name saved')}>Save</button>
        </div>
        <div className="form-row" style={{ marginTop: 16 }}>
          <Field id="tz" label="Time zone" hint="Resets and schedules are shown in this zone.">
            <select id="tz" className="input" value={me.user.timeZone ?? ''} onChange={(e) => void run('tz', () => patch('/api/me', { timeZone: e.target.value || null }), 'Time zone saved')}>
              <option value="">Use this browser’s ({Intl.DateTimeFormat().resolvedOptions().timeZone})</option>
              {ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
          </Field>
        </div>
      </section>}

      {sec && <section className="card pad">
        <div className="sec-h"><h2>Passkeys</h2>
          <button className="btn primary sm" disabled={!passkeysSupported() || busy === 'add'} onClick={async () => { setBusy('add'); try { await addPasskey(); toast({ kind: 'done', title: 'Passkey added' }); refresh(); } catch (e) { toast({ kind: 'fail', title: passkeyError(e) }); } finally { setBusy(undefined); } }}>{busy === 'add' ? <Spinner /> : <Icon name="plus" />}Add passkey</button>
        </div>
        {!pk.data ? <HexLoad label="Loading passkeys…" /> : pk.data.passkeys.length === 0 ? (
          <p className="empty">No passkeys yet. Add one to sign in without a password.</p>
        ) : (<>
          {pk.data.passkeys.some((p) => p.here === false) && <div className="banner warn" role="status"><St kind="warn" /><div><b>Hive moved to {pk.data.site}</b><p>Passkeys made for the old address can’t sign in here. Add a passkey for {pk.data.site}, then remove the old ones.</p></div></div>}
          <ul className="rows">
            {pk.data.passkeys.map((p) => (
              <li key={p.id}>
                <Icon name="passkey" />
                <div className="grow"><b>{p.name}</b><small>{p.here === false ? <>Made for {p.site}: can’t be used here · </> : null}{p.backedUp ? 'Synced' : 'This device only'} · added <When ms={p.createdAt} /> · used <When ms={p.lastUsedAt} /></small></div>
                <button className="btn quiet sm" onClick={() => { const n = prompt('Name this passkey', p.name); if (n?.trim()) void run('rn', () => patch(`/api/passkeys/${p.id}`, { name: n.trim() }), 'Renamed'); }}>Rename</button>
                <button className="btn quiet sm danger" disabled={busy === p.id} onClick={() => confirm(`Remove “${p.name}”? You won’t be able to sign in with it.`) && void run(p.id, () => del(`/api/passkeys/${p.id}`), 'Passkey removed')}>Remove</button>
              </li>
            ))}
          </ul>
        </>)}
      </section>}

      {sec && <section className="card pad">
        <div className="sec-h"><h2>Password &amp; recovery</h2></div>
        <ul className="rows">
          <li><Icon name="lock" /><div className="grow"><b>Password</b><small>{me.hasPassword ? 'Set. Used as a backup way in.' : 'Not set. You sign in with passkeys only.'}</small></div>
            <button className="btn ghost sm" onClick={() => { setPw(''); setPwOpen(true); }}>{me.hasPassword ? 'Change' : 'Set password'}</button>
            {me.hasPassword && me.passkeys > 0 && <button className="btn quiet sm danger" onClick={() => confirm('Remove your password? You’ll sign in with passkeys only.') && void run('rmpw', () => del('/api/auth/password'), 'Password removed')}>Remove</button>}
          </li>
          <li><Icon name="key" /><div className="grow"><b>Recovery codes</b><small>{me.recoveryCodesLeft} of 10 left</small></div>
            <button className="btn ghost sm" disabled={busy === 'codes'} onClick={() => void run('codes', async () => { const r = await post<{ recoveryCodes: string[] }>('/api/auth/recovery-codes'); setCodes(r.recoveryCodes); })}>Make new codes</button>
          </li>
        </ul>
      </section>}

      {sec && <section className="card pad" aria-label="Sign-in accounts">
        <div className="sec-h"><h2>Google and GitHub sign-in</h2>
          <div className="row gap8">
            {ids.data?.google && <a className="btn ghost sm g-connect" href="/api/auth/google/start?link=1&next=%2Fsettings%2Fsecurity"><GoogleMark />{ids.data.identities.some((i) => i.provider === 'google') ? 'Connect another' : 'Connect Google'}</a>}
            {ids.data?.github && <a className="btn ghost sm g-connect" href="/api/auth/github/start?link=1&next=%2Fsettings%2Fsecurity"><Icon name="github" size={15} />Connect GitHub</a>}
          </div>
        </div>
        {!ids.data ? <HexLoad label="Loading linked accounts…" rows={1} /> : ids.data.identities.length === 0 ? (
          <p className="empty">{ids.data.google || ids.data.github ? 'Not connected. Connect an account to sign in with it.' : <>Google sign-in is off on this Hive.{me.user.role === 'owner' || me.user.role === 'admin' ? <> Turn it on in <NavLink to="/admin#signin">Settings → Sign-in</NavLink>.</> : ' The owner can turn it on.'}</>}</p>
        ) : (
          <ul className="rows">
            {ids.data.identities.map((i) => (
              <li key={i.id}>
                <span className="g-ic">{i.provider === 'github' ? <Icon name="github" size={16} /> : <GoogleMark />}</span>
                <div className="grow"><b>{i.email ?? (i.provider === 'github' ? 'GitHub account' : 'Google account')}</b><small>Connected <When ms={i.createdAt} /> · last used <When ms={i.lastUsedAt} /></small></div>
                <button className="btn quiet sm danger" disabled={busy === i.id} onClick={() => confirm(`Disconnect ${i.email ?? 'this account'}? You won’t be able to sign in with it.`) && void run(i.id, () => del(`/api/auth/identities/${i.id}`), 'Disconnected')}>Disconnect</button>
              </li>
            ))}
          </ul>
        )}
      </section>}

      {!sec && <section className="card pad" aria-label="GitHub account">
        <div className="sec-h"><h2>GitHub account</h2></div>
        <ul className="rows">
          <li><Icon name="github" /><div className="grow"><b>{gha.data?.account ? `Connected as ${gha.data.account.login}` : 'Not connected'}</b>
            <small>{gha.data?.account ? `Since ${ago(gha.data.account.connectedAt)}. Copilot’s cloud agent works as you, on your Copilot plan. The sign-in stays on this server, sealed.`
              : gha.data && !gha.data.available ? 'An owner has to connect the GitHub App first (Admin panel → GitHub).'
              : 'Needed for runs led by Copilot’s cloud agent: Copilot works for people, not apps. You sign in on github.com through Hive’s GitHub App.'}</small></div>
            {gha.data?.account
              ? <button className="btn quiet sm danger" disabled={busy === 'gh'} onClick={() => confirm('Disconnect your GitHub account? Copilot-led runs will wait until you connect it again.') && void run('gh', () => del('/api/github/account'), 'GitHub account disconnected')}>Disconnect</button>
              : <button className="btn ghost sm" disabled={!gha.data?.available || busy === 'gh'} onClick={() => void run('gh', async () => { const r = await post<{ url: string }>('/api/github/account/connect'); location.href = r.url; })}>{busy === 'gh' && <Spinner />}Connect</button>}
          </li>
        </ul>
      </section>}

      {sec && <section className="card pad">
        <div className="sec-h"><h2>Signed-in devices</h2>
          <button className="btn quiet sm" disabled={busy === 'others' || (ss.data?.sessions.length ?? 0) < 2} onClick={() => void run('others', () => post('/api/sessions/revoke-others'), 'Other devices signed out')}>Sign out other devices</button>
        </div>
        {!ss.data ? <HexLoad label="Loading devices…" /> : (
          <ul className="rows">
            {ss.data.sessions.map((s) => (
              <li key={s.id}>
                <St kind={s.current ? 'live' : 'done'} />
                <div className="grow"><b>{device(s.userAgent)}{s.current && <span className="chip">This device</span>}</b><small>{s.method} · {s.ip ?? 'unknown IP'} · active <When ms={s.lastSeenAt} /></small></div>
                {!s.current && <button className="btn quiet sm" onClick={() => void run(s.id, () => del(`/api/sessions/${s.id}`), 'Signed out')}>Sign out</button>}
              </li>
            ))}
          </ul>
        )}
      </section>}

      <Dialog open={!!codes} title="Your new recovery codes" onClose={() => setCodes(undefined)} footer={<button className="btn primary" onClick={() => setCodes(undefined)}>I saved them</button>}>
        <p className="faint">Your old codes no longer work. These won’t be shown again.</p>
        {codes && <RecoveryCodes codes={codes} />}
      </Dialog>
      <Dialog open={pwOpen} title={me.hasPassword ? 'Change password' : 'Set a password'} onClose={() => setPwOpen(false)}
        footer={<button className="btn primary" disabled={pw.length < 12 || busy === 'pw'} onClick={async () => { if (await run('pw', () => post('/api/auth/password', { password: pw }), 'Password saved')) setPwOpen(false); }}>Save</button>}>
        <Field id="npw" label="New password" hint="At least 12 characters. Other devices stay signed in."><input id="npw" className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>
      </Dialog>
    </div>
  );
}

type Entry = { id: number; at: number; action: string; target: string | null; ip: string | null; actor: string | null };
export const actionText = (a: string) => a.replace(/[._]/g, ' ');
/** An audit action as a small tag: the area in mono, then what happened. */
export function ActionTag({ a }: { a: string }) {
  const [area, ...rest] = a.split('.');
  return <span className={`act a-${area}`}><i />{area}<span>{rest.join(' ').replace(/_/g, ' ') || ''}</span></span>;
}
export function Activity() {
  const { data } = useLoad<{ entries: Entry[] }>('/api/audit/me?limit=100');
  return (
    <section className="card">
      <div className="sec-h pad-x"><h2>Your activity</h2><span className="faint">Your last 100 sign-ins and changes</span></div>
      {!data ? <HexLoad label="Loading activity…" /> : (
        <table className="tbl"><thead><tr><th>When</th><th>What</th><th>From</th></tr></thead>
          <tbody>{data.entries.map((e) => <tr key={e.id}><td className="faint"><When ms={e.at} /></td><td><ActionTag a={e.action} /></td><td className="mono faint">{e.ip ?? '—'}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}

/** A small set of buttons where one is chosen. */
export function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string, string?][]; onPick: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text, icon]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>{icon && <Icon name={icon} />}{text}</button>)}
    </div>
  );
}
/** One setting: what it is on the left, its control on the right. */
export function Row({ icon, title, hint, children }: { icon: string; title: string; hint: string; children: React.ReactNode }) {
  return <li><Icon name={icon} /><div className="grow"><b>{title}</b><small>{hint}</small></div>{children}</li>;
}

type Prefs = { source: string; instructions: string; length: 'short' | 'normal' | 'detailed'; language: string; web: boolean; send: 'enter' | 'ctrl'; auto: 'best' | 'picks' };
type Src = { id: string; name: string; model: string; free: boolean };
const LANGS = ['English', 'Hindi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Urdu', 'Odia', 'Spanish', 'French', 'German', 'Japanese'];
const EXAMPLE = 'I’m a final-year CS student. Explain with short examples, use metric units and Indian rupees, and say when you’re not sure.';

/** Settings → Chat & AI: how Hive answers you, in every chat. Saved on the server, so it follows you to every device. */
export function ChatAI() {
  const toast = useToast();
  const p = useLoad<Prefs>('/api/chat/prefs');
  const src = useLoad<{ sources: Src[] }>('/api/chat/sources');
  const [f, setF] = useState<Prefs>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (p.data) setF(p.data); }, [p.data]);
  if (p.err) return <Banner kind="warn" title="Couldn’t load your chat settings">{p.err}</Banner>;
  if (!f || !p.data) return <HexLoad label="Loading your chat settings…" rows={3} />;
  const saved = p.data;
  const save = async (part: Partial<Prefs>, done = 'Saved') => {
    setBusy(true);
    try { const r = await put<Prefs>('/api/chat/prefs', part); setF(r); p.reload(); toast({ kind: 'done', title: done }); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const textDirty = f.instructions !== saved.instructions || f.language !== saved.language;
  return (
    <div className="vstack">
      <section className="card pad" aria-labelledby="ca-ans">
        <div className="sec-h"><h2 id="ca-ans">How Hive answers</h2><span className="faint">Every chat, on every device</span></div>
        <ul className="rows">
          <Row icon="agents" title="Default AI" hint="Which AI new chats start with. Auto picks a free one that has room, then the next.">
            <select className="input set-ctl" aria-label="Default AI" value={src.data?.sources.some((x) => x.id === f.source) || f.source === 'auto' ? f.source : 'auto'} disabled={busy} onChange={(e) => void save({ source: e.target.value }, 'Default AI saved')}>
              <option value="auto">Auto · free first</option>
              {src.data?.sources.map((x) => <option key={x.id} value={x.id}>{x.name}{x.free ? ' · free' : ''}</option>)}
            </select>
          </Row>
          <Row icon="wand" title="What Auto uses" hint={f.auto === 'picks' ? 'Only the one model you set on each key, free keys first.' : 'Every free model your keys reach, ranked by public scores for each kind of ask: code, maths, writing or quick questions.'}>
            <Seg label="What Auto uses" value={f.auto} options={[['best', 'Best possible'], ['picks', 'Only my picks']]} onPick={(v) => void save({ auto: v }, v === 'best' ? 'Auto now uses the best free model for each ask' : 'Auto now uses only your picks')} />
          </Row>
          <Row icon="doc" title="Answer length" hint="Short for quick facts, Detailed for steps and examples. You can always ask for more.">
            <Seg label="Answer length" value={f.length} options={[['short', 'Short'], ['normal', 'Normal'], ['detailed', 'Detailed']]} onPick={(v) => void save({ length: v }, 'Answer length saved')} />
          </Row>
          <Row icon="globe" title="Search the web by default" hint="New chats start with Search on and show their sources. Slower, but up to date.">
            <Switch on={f.web} label={f.web ? 'On' : 'Off'} disabled={busy} onChange={(v) => void save({ web: v }, v ? 'Search is on for new chats' : 'Search is off for new chats')} />
          </Row>
          <Row icon="send" title="Send with" hint={f.send === 'ctrl' ? 'Enter adds a new line; Ctrl + Enter (⌘ + Enter on a Mac) sends.' : 'Enter sends; Shift + Enter adds a new line.'}>
            <Seg label="Send with" value={f.send} options={[['enter', 'Enter'], ['ctrl', 'Ctrl + Enter']]} onPick={(v) => void save({ send: v }, 'Saved')} />
          </Row>
        </ul>
      </section>

      <section className="card pad" aria-labelledby="ca-you">
        <div className="sec-h"><h2 id="ca-you">Your instructions</h2><span className="faint">Added to every chat</span></div>
        <form className="col gap12" onSubmit={(e) => { e.preventDefault(); if (textDirty) void save({ instructions: f.instructions, language: f.language.trim() }, 'Instructions saved'); }}>
          <Field id="ca-lang" label="Answer in" hint="Leave empty to answer in the language you write in.">
            <input id="ca-lang" className="input set-lang" list="ca-langs" value={f.language} maxLength={40} placeholder="Same as I write" onChange={(e) => setF({ ...f, language: e.target.value })} />
            <datalist id="ca-langs">{LANGS.map((l) => <option key={l} value={l} />)}</datalist>
          </Field>
          <Field id="ca-ins" label="What should Hive know, and how should it answer?" hint={`${f.instructions.length} / 3000 · Memory still adds what Hive learns in chats.`}>
            <textarea id="ca-ins" className="input set-ins" rows={5} maxLength={3000} value={f.instructions} placeholder={EXAMPLE} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
          </Field>
          <div className="row gap8">
            <button className="btn primary sm" disabled={!textDirty || busy}>{busy && <Spinner />}Save</button>
            {textDirty && <button type="button" className="btn quiet sm" onClick={() => setF({ ...f, instructions: saved.instructions, language: saved.language })}>Undo changes</button>}
          </div>
        </form>
      </section>
      <Schedules />
    </div>
  );
}

type Sched = { id: string; text: string; every: 'daily' | 'weekly'; minute: number; weekday: number | null; enabled: boolean; nextAt: number; lastAt: number | null; lastOk: boolean | null; chatId: string | null };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Scheduled asks: a question Hive asks for you every day or week. Answers land in a chat, the Inbox and a push. */
function Schedules() {
  const toast = useToast();
  const l = useLoad<{ schedules: Sched[]; zone: string | null }>('/api/chat/schedules');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ text: '', every: 'daily' as 'daily' | 'weekly', time: '08:00', weekday: 1 });
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (id: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await fn(); toast({ kind: 'done', title: done }); l.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(null); }
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const [h, m] = f.time.split(':').map(Number);
    void act('new', () => post('/api/chat/schedules', { text: f.text, every: f.every, minute: (h ?? 8) * 60 + (m ?? 0), weekday: f.every === 'weekly' ? f.weekday : null }), 'Scheduled').then(() => { setAdding(false); setF({ ...f, text: '' }); });
  };
  const list = l.data?.schedules ?? [];
  return (
    <section className="card pad" aria-labelledby="ca-sch" id="schedules">
      <div className="sec-h"><h2 id="ca-sch">Scheduled asks</h2><span className="faint">{l.data?.zone ? `Times in ${l.data.zone}` : 'Times in UTC · set your time zone in Account'}</span></div>
      <p className="faint">Hive asks for you every day or week. The answer lands in its own chat, in your Inbox and as a push.</p>
      {list.length > 0 && (
        <ul className="rows">
          {list.map((s) => (
            <li key={s.id}>
              <Icon name="clock" />
              <div className="grow"><b>{s.text}</b><small>{s.every === 'daily' ? 'Every day' : `Every ${DAYS[s.weekday ?? 1]}`} at {hm(s.minute)}{s.enabled ? ` · next ${new Date(s.nextAt).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ' · paused'}{s.lastAt ? ` · last ${s.lastOk ? 'answered' : 'failed'} ${ago(s.lastAt)}` : ''}</small></div>
              {s.chatId && <Link className="btn ghost sm" to={`/c/${s.chatId}`}>Open chat</Link>}
              <button className="btn ghost sm" disabled={busy === s.id} onClick={() => void act(s.id, () => post(`/api/chat/schedules/${s.id}/run`), 'Asked now: see the Inbox')}>{busy === s.id ? <Spinner /> : null}Ask now</button>
              <Switch label={`${s.enabled ? 'Pause' : 'Resume'} “${s.text.slice(0, 40)}”`} on={s.enabled} onChange={(on) => void act(s.id, () => patch(`/api/chat/schedules/${s.id}`, { enabled: on }), on ? 'Resumed' : 'Paused')} />
              <button className="btn quiet icon-only" aria-label={`Delete “${s.text.slice(0, 40)}”`} onClick={() => void act(s.id, () => del(`/api/chat/schedules/${s.id}`), 'Deleted')}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form className="stack16" onSubmit={add}>
          <Field id="sch-text" label="What should Hive ask?" hint="Write it as you would in a chat."><textarea id="sch-text" className="input" rows={3} maxLength={2000} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="e.g. Give me one new GATE question on DBMS with the answer hidden at the end." autoFocus /></Field>
          <div className="row gap8" style={{ flexWrap: "wrap" }}>
            <Seg label="How often" value={f.every} options={[['daily', 'Every day'], ['weekly', 'Every week']]} onPick={(v) => setF({ ...f, every: v })} />
            {f.every === 'weekly' && <select className="input set-ctl" aria-label="Day" value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}
            <input className="input set-ctl" type="time" aria-label="Time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required />
          </div>
          <div className="row gap8"><button className="btn primary sm" disabled={f.text.trim().length < 3 || busy === 'new'}>{busy === 'new' && <Spinner />}Schedule</button><button type="button" className="btn quiet sm" onClick={() => setAdding(false)}>Cancel</button></div>
        </form>
      ) : list.length < 10 && <button className="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" />Add a scheduled ask</button>}
    </section>
  );
}

/** Settings → Appearance: theme follows your account; text size, width and motion are for this device. */
export function Appearance() {
  const [t, setT] = useState<ThemePref>(themePref);
  const [l, setL] = useState<Look>(getLook);
  const look = (part: Partial<Look>) => { const n = { ...l, ...part }; setL(n); setLook(n); };
  return (
    <div className="vstack">
      <section className="card pad" aria-labelledby="ap-theme">
        <div className="sec-h"><h2 id="ap-theme">Theme</h2></div>
        <ul className="rows">
          <Row icon="moon" title="Colour theme" hint="System follows your device and switches with it.">
            <Seg label="Colour theme" value={t} options={[['dark', 'Dark', 'moon'], ['light', 'Light', 'sun'], ['system', 'System', 'gear']]} onPick={(v) => { setT(v); setTheme(v); void patch('/api/me', { theme: v }); }} />
          </Row>
        </ul>
      </section>
      <section className="card pad" aria-labelledby="ap-dev">
        <div className="sec-h"><h2 id="ap-dev">On this device</h2><span className="faint">Saved in this browser</span></div>
        <ul className="rows">
          <Row icon="doc" title="Chat text size" hint="The size of messages and answers in chats.">
            <Seg label="Chat text size" value={l.text} options={[['s', 'Small'], ['m', 'Normal'], ['l', 'Large']]} onPick={(v) => look({ text: v })} />
          </Row>
          <Row icon="expand" title="Chat width" hint="Wide fits more of a table or code on a big screen.">
            <Seg label="Chat width" value={l.width} options={[['normal', 'Normal'], ['wide', 'Wide']]} onPick={(v) => look({ width: v })} />
          </Row>
          <Row icon="play" title="Motion" hint="Reduce turns off animations, as the device setting does.">
            <Seg label="Motion" value={l.motion} options={[['auto', 'Follow device'], ['reduce', 'Reduce']]} onPick={(v) => look({ motion: v })} />
          </Row>
        </ul>
        <div className="set-preview" aria-label="Preview">
          <div className="msg you"><div className="bubble">How do bees find flowers?</div></div>
          <div className="md"><p>Foragers dance to show the <b>direction</b> and <b>distance</b>; the others follow the scent they carry.</p></div>
        </div>
      </section>
    </div>
  );
}
