import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { fieldError, get, message, post } from '../api';
import { addPasskey, passkeyError } from '../passkey';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';
import { Field, HexLoad, Spinner } from '../ui/kit';

/** Sign up: open only when the owner allows it. Otherwise, paste the invite link you were sent. */
export function SignUp() {
  useEffect(() => { document.title = 'Sign up · Hive'; }, []);
  const nav = useNavigate();
  const [open, setOpen] = useState<boolean>();
  const [f, setF] = useState({ displayName: '', username: '', password: '' });
  const [link, setLink] = useState('');
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  useEffect(() => { get<{ open: boolean }>('/api/signup').then((r) => setOpen(r.open), () => setOpen(false)); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const token = /\/invite\/([\w-]+)/.exec(link)?.[1] ?? (/^[\w-]{20,}$/.test(link.trim()) ? link.trim() : '');

  return (
    <AuthLayout>
      <div className="form">
        <Mark size={40} />
        {open === undefined ? <HexLoad label="One moment…" /> : joined ? (
          <>
            <h1>Welcome to Hive</h1>
            <p className="sub">Add a passkey so you can sign in with your fingerprint or face next time.</p>
            <button className="btn primary lg" disabled={busy} onClick={async () => { setBusy(true); try { await addPasskey(); nav('/'); } catch (e) { setErr(new Error(passkeyError(e))); } finally { setBusy(false); } }}><Icon name="passkey" />Add passkey</button>
            <button className="btn quiet" onClick={() => nav('/')}>Later</button>
            {err != null && <p className="err" role="alert">{message(err)}</p>}
          </>
        ) : open ? (
          <form className="col gap12" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setErr(undefined);
            try { await post('/api/signup', f); setJoined(true); } catch (e2) { setErr(e2); } finally { setBusy(false); }
          }}>
            <h1>Sign up</h1>
            <p className="sub">You bring your own AI subscriptions; Hive puts them to work.</p>
            <Field id="dn" label="Your name" error={fieldError(err, 'displayName')}><input id="dn" className="input" value={f.displayName} onChange={set('displayName')} required autoFocus autoComplete="name" /></Field>
            <Field id="un" label="Username" error={fieldError(err, 'username')}><input id="un" className="input" value={f.username} onChange={set('username')} required autoComplete="username" /></Field>
            <Field id="pw" label="Password" error={fieldError(err, 'password')} hint="At least 12 characters. You can add a passkey next."><input id="pw" className="input" type="password" value={f.password} onChange={set('password')} required autoComplete="new-password" /></Field>
            <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Create account</button>
            {err != null && !fieldError(err, 'username') && !fieldError(err, 'password') && <p className="err" role="alert">{message(err)}</p>}
          </form>
        ) : (
          <form className="col gap12" onSubmit={(e) => { e.preventDefault(); if (token) nav(`/invite/${token}`); }}>
            <h1>Join this Hive</h1>
            <p className="sub">This Hive is invite only. Paste the invite link the owner sent you.</p>
            <Field id="inv" label="Invite link"><input id="inv" className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder={`https://${location.host}/invite/…`} autoFocus /></Field>
            <button className="btn primary lg" disabled={!token}>Continue</button>
          </form>
        )}
        <p className="fine">Already have an account? <Link to="/sign-in">Sign in</Link> · <Link to="/">About Hive</Link></p>
      </div>
    </AuthLayout>
  );
}
