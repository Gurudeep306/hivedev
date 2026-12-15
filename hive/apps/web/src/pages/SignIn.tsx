import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { message, post } from '../api';
import { passkeyError, passkeysSupported, signInWithPasskey } from '../passkey';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';
import { Field, Spinner } from '../ui/kit';

export function SignIn() {
  useEffect(() => { document.title = 'Sign in · Hive'; }, []);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') && !params.get('next')!.startsWith('//') ? params.get('next')! : '/';
  const [mode, setMode] = useState<'passkey' | 'password'>('passkey');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const done = () => nav(next, { replace: true });

  // Passkey autofill: the browser offers saved passkeys right in the username field.
  useEffect(() => {
    if (!passkeysSupported()) return;
    let live = true;
    signInWithPasskey(true).then(() => live && done()).catch(() => {});
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const passkey = async () => {
    setBusy(true); setErr(undefined);
    try { await signInWithPasskey(); done(); } catch (e) { setErr(passkeyError(e)); } finally { setBusy(false); }
  };
  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(undefined);
    try { await post('/api/auth/login', { username, password }); done(); } catch (e2) { setErr(message(e2)); } finally { setBusy(false); }
  };

  return (
    <AuthLayout>
      <div className="form">
        <Mark size={40} build />
        <h1>Welcome back</h1>
        <p className="sub">Sign in to your hive at {location.host}</p>
        {mode === 'passkey' ? (
          <>
            <button className="btn primary lg" onClick={() => void passkey()} disabled={busy} autoFocus>{busy ? <Spinner /> : <Icon name="passkey" />}Continue with passkey</button>
            <div className="or">or</div>
            <input className="input" aria-label="Username (passkey autofill)" autoComplete="username webauthn" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
            <button className="btn ghost lg" onClick={() => setMode('password')}>Use password instead</button>
          </>
        ) : (
          <form className="col gap12" onSubmit={withPassword}>
            <Field id="u" label="Username"><input id="u" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus /></Field>
            <Field id="p" label="Password"><input id="p" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
            <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Sign in</button>
            <button type="button" className="btn quiet" onClick={() => setMode('passkey')}><Icon name="passkey" />Use a passkey</button>
          </form>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <p className="fine">Lost your passkey? <Link to="/recover">Use a recovery code</Link>. New here? <Link to="/sign-up">Sign up</Link> · <Link to="/">About Hive</Link></p>
      </div>
    </AuthLayout>
  );
}
