import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useOutletContext, useRevalidator, useSearchParams } from 'react-router';
import { del, get, message, patch, post, type Me } from '../api';
import { addPasskey, passkeyError, passkeysSupported } from '../passkey';
import { setTheme, useTheme } from '../theme';
import { Icon, St } from '../ui/icons';
import { ago, Banner, CopyBox, Dialog, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { RecoveryCodes } from '../ui/RecoveryCodes';
import { GoogleMark } from '../ui/GoogleMark';
import { LINK_RESULT } from '../signin-errors';

export function SettingsLayout() {
  const me = useOutletContext<Me>();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const link = (to: string, icon: string, label: string, end = false) => (
    <NavLink to={to} end={end}><Icon name={icon} size={16} />{label}</NavLink>
  );
  return (
    <>
      <div className="page-h"><div><h1>Settings</h1><p className="lede">Your sign-in, Scout and notifications.</p></div></div>
      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          <div className="set-label">You</div>
          {link('/settings', 'passkey', 'Account & security', true)}
          {link('/settings/memory', 'brain', 'Memory')}
          {link('/settings/scout', 'agents', 'Scout')}
          {link('/settings/notifications', 'inbox', 'Notifications')}
          {link('/settings/activity', 'runs', 'Your activity')}
          {link('/settings/advanced', 'menu', 'Advanced')}
          {admin && (
            <>
              <div className="set-label">Admin</div>
              <NavLink to="/admin" className="set-admin"><Icon name="shield" size={16} />Admin panel<Icon name="arrow" size={14} /></NavLink>
            </>
          )}
        </nav>
        <div className="set-body"><Outlet context={me} /></div>
      </div>
    </>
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

export function Account() {
  const me = useOutletContext<Me>();
  const { revalidate } = useRevalidator();
  const toast = useToast();
  const theme = useTheme();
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
      {params.get('github') === 'connected' && <Banner kind="info" title="GitHub account connected">Copilot’s cloud agent can now work for you on runs you allow it to lead.</Banner>}
      {params.get('github') === 'linked' && <Banner kind="info" title="GitHub sign-in connected">You can now sign in with GitHub on the sign-in page.</Banner>}
      {params.get('github') && !['connected', 'linked'].includes(params.get('github')!) && <Banner kind="warn" title="GitHub didn’t connect">{LINK_RESULT(params.get('github')!, 'GitHub')}</Banner>}
      {gcode && (gcode === 'linked'
        ? <Banner kind="info" title="Google account connected">You can now sign in with Google on the sign-in page.</Banner>
        : <Banner kind="warn" title="Google didn’t connect">{LINK_RESULT(gcode)}</Banner>)}
      {params.get('recovered') && <Banner kind="warn" title="You signed in with a recovery code">Add a new passkey now and remove any you lost. {me.recoveryCodesLeft} codes left.</Banner>}

      <section className="card pad">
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
        <div className="row gap12" style={{ marginTop: 16 }}>
          <span className="l">Theme</span>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(['dark', 'light'] as const).map((t) => <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? 'on' : ''} onClick={() => { setTheme(t); void patch('/api/me', { theme: t }); }}><Icon name={t === 'dark' ? 'moon' : 'sun'} />{t === 'dark' ? 'Dark' : 'Light'}</button>)}
          </div>
        </div>
      </section>

      <section className="card pad">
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
      </section>

      <section className="card pad">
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
      </section>

      <section className="card pad" aria-label="Sign-in accounts">
        <div className="sec-h"><h2>Google and GitHub sign-in</h2>
          <div className="row gap8">
            {ids.data?.google && <a className="btn ghost sm g-connect" href="/api/auth/google/start?link=1&next=%2Fsettings"><GoogleMark />{ids.data.identities.some((i) => i.provider === 'google') ? 'Connect another' : 'Connect Google'}</a>}
            {ids.data?.github && <a className="btn ghost sm g-connect" href="/api/auth/github/start?link=1&next=%2Fsettings"><Icon name="github" size={15} />Connect GitHub</a>}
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
      </section>

      <section className="card pad" aria-label="GitHub account">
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
      </section>

      <section className="card pad">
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
      </section>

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
