import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useOutletContext, useRevalidator, useSearchParams } from 'react-router';
import { del, get, message, patch, post, type Me } from '../api';
import { addPasskey, passkeyError, passkeysSupported } from '../passkey';
import { setTheme, useTheme } from '../theme';
import { Icon, St } from '../ui/icons';
import { ago, Banner, CopyBox, Dialog, Field, HexLoad, Spinner, useToast } from '../ui/kit';
import { RecoveryCodes } from '../ui/RecoveryCodes';

export function SettingsLayout() {
  const me = useOutletContext<Me>();
  return (
    <>
      <div className="page-h"><div><h1>Settings</h1><p className="lede">Your sign-in, devices and private keyring.</p></div></div>
      <nav className="tabs" aria-label="Settings">
        <NavLink to="/settings" end>Account &amp; security</NavLink>
        <NavLink to="/settings/keys">Keyring</NavLink>
        <NavLink to="/settings/activity">Your activity</NavLink>
      </nav>
      <Outlet context={me} />
    </>
  );
}

function useLoad<T>(url: string) {
  const [data, setData] = useState<T>();
  const [err, setErr] = useState<string>();
  const reload = useCallback(() => { get<T>(url).then(setData, (e) => setErr(message(e))); }, [url]);
  useEffect(reload, [reload]);
  return { data, err, reload };
}
export { useLoad };

type Passkey = { id: string; name: string; createdAt: number; lastUsedAt: number | null; backedUp: boolean; deviceType: string };
type Sess = { id: string; current: boolean; createdAt: number; lastSeenAt: number; method: string; userAgent: string | null; ip: string | null };

const device = (ua: string | null) => {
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
  const pk = useLoad<{ passkeys: Passkey[] }>('/api/passkeys');
  const ss = useLoad<{ sessions: Sess[] }>('/api/sessions');
  const [busy, setBusy] = useState<string>();
  const [codes, setCodes] = useState<string[]>();
  const [name, setName] = useState(me.user.displayName);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const refresh = () => { pk.reload(); ss.reload(); revalidate(); };
  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { await fn(); if (done) toast({ kind: 'done', title: done }); refresh(); return true; } catch (e) { toast({ kind: 'fail', title: message(e) }); return false; } finally { setBusy(undefined); }
  };

  return (
    <div className="vstack">
      {params.get('recovered') && <Banner kind="warn" title="You signed in with a recovery code">Add a new passkey now and remove any you lost. {me.recoveryCodesLeft} codes left.</Banner>}

      <section className="card pad">
        <div className="sec-h"><h2>Profile</h2></div>
        <div className="form-row">
          <Field id="dn" label="Display name"><input id="dn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field id="un" label="Username"><input id="un" className="input" value={me.user.username} disabled /></Field>
          <button className="btn ghost" disabled={name.trim() === me.user.displayName || !name.trim() || busy === 'name'} onClick={() => void run('name', () => patch('/api/me', { displayName: name.trim() }), 'Name saved')}>Save</button>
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
        ) : (
          <ul className="rows">
            {pk.data.passkeys.map((p) => (
              <li key={p.id}>
                <Icon name="passkey" />
                <div className="grow"><b>{p.name}</b><small>{p.backedUp ? 'Synced' : 'This device only'} · added {ago(p.createdAt)} · used {ago(p.lastUsedAt)}</small></div>
                <button className="btn quiet sm" onClick={() => { const n = prompt('Name this passkey', p.name); if (n?.trim()) void run('rn', () => patch(`/api/passkeys/${p.id}`, { name: n.trim() }), 'Renamed'); }}>Rename</button>
                <button className="btn quiet sm danger" disabled={busy === p.id} onClick={() => confirm(`Remove “${p.name}”? You won’t be able to sign in with it.`) && void run(p.id, () => del(`/api/passkeys/${p.id}`), 'Passkey removed')}>Remove</button>
              </li>
            ))}
          </ul>
        )}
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

      <section className="card pad">
        <div className="sec-h"><h2>Signed-in devices</h2>
          <button className="btn quiet sm" disabled={busy === 'others' || (ss.data?.sessions.length ?? 0) < 2} onClick={() => void run('others', () => post('/api/sessions/revoke-others'), 'Other devices signed out')}>Sign out other devices</button>
        </div>
        {!ss.data ? <HexLoad label="Loading devices…" /> : (
          <ul className="rows">
            {ss.data.sessions.map((s) => (
              <li key={s.id}>
                <St kind={s.current ? 'live' : 'done'} />
                <div className="grow"><b>{device(s.userAgent)}{s.current && <span className="chip">This device</span>}</b><small>{s.method} · {s.ip ?? 'unknown IP'} · active {ago(s.lastSeenAt)}</small></div>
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

type Item = { id: string; name: string; kind: 'api-key' | 'token' | 'note'; hint: string | null; createdAt: number; updatedAt: number };
export function Keyring() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const { data, reload } = useLoad<{ items: Item[] }>('/api/vault');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', kind: 'api-key' as Item['kind'], secret: '' });
  const [shown, setShown] = useState<{ name: string; secret: string }>();
  const [busy, setBusy] = useState(false);
  const canAdd = me.user.role !== 'viewer';

  return (
    <div className="vstack">
      <Banner kind="info" title="Only you can open these">Each secret is sealed with your own key. Admins and the server operator see names, never values. Showing one again asks for your passkey.</Banner>
      <section className="card pad">
        <div className="sec-h"><h2>Keyring</h2>{canAdd && <button className="btn primary sm" onClick={() => { setF({ name: '', kind: 'api-key', secret: '' }); setOpen(true); }}><Icon name="plus" />Add a key</button>}</div>
        {!data ? <HexLoad label="Loading keyring…" /> : data.items.length === 0 ? <p className="empty">Nothing here yet. Agents will use keys from your keyring when runs arrive.</p> : (
          <ul className="rows">
            {data.items.map((i) => (
              <li key={i.id}>
                <Icon name="key" />
                <div className="grow"><b>{i.name}</b><small>{i.kind}{i.hint ? ` · ${i.hint}` : ''} · updated {ago(i.updatedAt)}</small></div>
                <button className="btn quiet sm" onClick={async () => { try { const r = await post<{ secret: string }>(`/api/vault/${i.id}/reveal`); setShown({ name: i.name, secret: r.secret }); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Show</button>
                <button className="btn quiet sm danger" onClick={async () => { if (!confirm(`Delete “${i.name}”? This can’t be undone.`)) return; await del(`/api/vault/${i.id}`); toast({ kind: 'done', title: 'Key deleted' }); reload(); }}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog open={open} title="Add a key" onClose={() => setOpen(false)} footer={<button className="btn primary" disabled={busy || !f.name.trim() || !f.secret} onClick={async () => {
        setBusy(true);
        try { await post('/api/vault', f); toast({ kind: 'done', title: 'Key sealed and saved' }); setOpen(false); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Save</button>}>
        <div className="col gap12">
          <Field id="kn" label="Name"><input id="kn" className="input" placeholder="OpenAI API key" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field id="kk" label="Type"><select id="kk" className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Item['kind'] })}><option value="api-key">API key</option><option value="token">Token</option><option value="note">Secure note</option></select></Field>
          <Field id="ks" label="Secret" hint="Sealed before it’s stored. You’ll see only the last 4 characters."><textarea id="ks" className="input mono" rows={3} value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} autoComplete="off" spellCheck={false} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!shown} title={shown?.name ?? ''} onClose={() => setShown(undefined)}>{shown && <CopyBox value={shown.secret} label={shown.name} />}</Dialog>
    </div>
  );
}

type Entry = { id: number; at: number; action: string; target: string | null; ip: string | null; actor: string | null };
export const actionText = (a: string) => a.replace(/[._]/g, ' ');
export function Activity() {
  const { data } = useLoad<{ entries: Entry[] }>('/api/audit/me?limit=100');
  return (
    <section className="card">
      {!data ? <HexLoad label="Loading activity…" /> : (
        <table className="tbl"><thead><tr><th>When</th><th>What</th><th>From</th></tr></thead>
          <tbody>{data.entries.map((e) => <tr key={e.id}><td className="faint">{ago(e.at)}</td><td>{actionText(e.action)}</td><td className="mono faint">{e.ip ?? '—'}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}
