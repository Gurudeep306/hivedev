import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { message, post } from '../api';
import { AuthLayout } from '../ui/Art';
import { Mark } from '../ui/icons';
import { Field, Spinner } from '../ui/kit';

export function Recover() {
  useEffect(() => { document.title = 'Recovery code · Hive'; }, []);
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <AuthLayout>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(undefined);
        try { await post('/api/auth/recovery', { username, code }); nav('/settings?recovered=1', { replace: true }); } catch (e2) { setErr(message(e2)); } finally { setBusy(false); }
      }}>
        <Mark size={40} />
        <h1>Use a recovery code</h1>
        <p className="sub">Each of your 10 codes works once. After signing in, add a new passkey.</p>
        <Field id="u" label="Username"><input id="u" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus /></Field>
        <Field id="c" label="Recovery code" hint="Like 7KQ4-M2XD-9HPA"><input id="c" className="input mono" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
        <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Sign in</button>
        {err && <p className="err" role="alert">{err}</p>}
        <p className="fine"><Link to="/sign-in">Back to sign in</Link></p>
      </form>
    </AuthLayout>
  );
}
