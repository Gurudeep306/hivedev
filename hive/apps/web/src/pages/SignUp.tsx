import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { fieldError, get, message, post } from '../api';
import { addPasskey, passkeyError } from '../passkey';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';
import { Field, HexLoad, Spinner } from '../ui/kit';
import { Turnstile } from '../ui/Turnstile';
import { GoogleMark } from '../ui/GoogleMark';
import { GitHubButton } from './SignIn';

/** Sign up: open only when the owner allows it. Otherwise, paste the invite link you were sent. */
export function SignUp() {
  useEffect(() => { document.title = 'Sign up · Hive'; }, []);
  const nav = useNavigate();
  const [open, setOpen] = useState<boolean>();
  const [info, setInfo] = useState<{ mode: 'invite' | 'open' | 'approval'; turnstile: string | null; google: boolean; github: boolean }>();
  const [human, setHuman] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [f, setF] = useState({ displayName: '', username: '', password: '' });
  const [link, setLink] = useState('');
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    get<{ open: boolean; mode: 'invite' | 'open' | 'approval'; turnstile: string | null }>('/api/signup').then((r) => { setOpen(r.open); setInfo((i) => ({ google: false, github: false, ...i, mode: r.mode, turnstile: r.turnstile })); }, () => setOpen(false));
    get<{ google: boolean; github?: boolean }>('/api/auth/options').then((o) => setInfo((i) => ({ mode: 'invite', turnstile: null, ...i, google: o.google, github: !!o.github })), () => undefined);
  }, []);
  const approval = info?.mode === 'approval';
  const needHuman = !!info?.turnstile && !human;
  const hq = human ? `&human=${encodeURIComponent(human)}` : '';
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const token = /\/invite\/([\w-]+)/.exec(link)?.[1] ?? (/^[\w-]{20,}$/.test(link.trim()) ? link.trim() : '');

  return (
    <AuthLayout>
      <div className="form">
        <Mark size={40} />
        {open === undefined ? <HexLoad label="One moment…" /> : asked ? (
          <>
            <h1>Request sent</h1>
            <p className="sub">An admin of this Hive will look at your request. Once they approve it, sign in with the username and password you chose.</p>
            <Link className="btn primary lg" to="/sign-in">Go to sign in</Link>
          </>
        ) : joined ? (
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
            try { const r = await post<{ pending?: boolean }>('/api/signup', { ...f, turnstile: human ?? undefined }); if (r.pending) setAsked(true); else setJoined(true); } catch (e2) { setErr(e2); } finally { setBusy(false); }
          }}>
            <h1>{approval ? 'Ask for an account' : 'Sign up'}</h1>
            <p className="sub">{approval ? 'An admin of this Hive approves each new account. You’ll sign in once they do.' : 'You bring your own AI subscriptions; Hive puts them to work.'}</p>
            {(info?.google || info?.github) && <>
              {info.google && <a className={`btn lg google${needHuman ? ' wait' : ''}`} aria-disabled={needHuman || undefined} href={needHuman ? undefined : `/api/auth/google/start?next=%2F${hq}`}><GoogleMark />Continue with Google</a>}
              {info.github && (needHuman ? <a className="btn lg google gh wait" aria-disabled="true"><Icon name="github" size={18} />Continue with GitHub</a> : <GitHubButton href={`/api/auth/github/start?next=%2F${hq}`} />)}
              <div className="or">or make a username and password</div>
            </>}
            <Field id="dn" label="Your name" error={fieldError(err, 'displayName')}><input id="dn" className="input" value={f.displayName} onChange={set('displayName')} required autoFocus autoComplete="name" /></Field>
            <Field id="un" label="Username" error={fieldError(err, 'username')}><input id="un" className="input" value={f.username} onChange={set('username')} required autoComplete="username" /></Field>
            <Field id="pw" label="Password" error={fieldError(err, 'password')} hint="At least 12 characters. You can add a passkey next."><input id="pw" className="input" type="password" value={f.password} onChange={set('password')} required autoComplete="new-password" /></Field>
            {info?.turnstile && <Turnstile siteKey={info.turnstile} onToken={setHuman} />}
            <button className="btn primary lg" disabled={busy || needHuman}>{busy && <Spinner />}{approval ? 'Send request' : 'Create account'}</button>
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
