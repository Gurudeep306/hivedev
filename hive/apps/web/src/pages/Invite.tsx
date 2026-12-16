import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { fieldError, get, message, post } from '../api';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';
import { Field, HexLoad, Spinner } from '../ui/kit';

export function Invite() {
  useEffect(() => { document.title = 'Invite · Hive'; }, []);
  const { token } = useParams();
  const nav = useNavigate();
  const [inv, setInv] = useState<{ valid: boolean; role?: string; invitedBy?: string } | null>(null);
  const [f, setF] = useState({ displayName: '', username: '', password: '' });
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { get(`/api/invites/open/${token}`).then(setInv).catch(() => setInv({ valid: false })); }, [token]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <AuthLayout>
      <div className="form">
        <Mark size={40} />
        {!inv ? <HexLoad label="Checking your invite…" /> : !inv.valid ? (
          <><h1>This invite can’t be used</h1><p className="sub">It expired or was already used. Ask for a new link.</p><Link className="btn ghost lg" to="/sign-in">Go to sign in</Link></>
        ) : (
          <form className="col gap12" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setErr(undefined);
            try { await post(`/api/invites/open/${token}/accept`, { ...f, password: f.password || undefined }); nav('/', { replace: true }); } catch (e2) { setErr(e2); } finally { setBusy(false); }
          }}>
            <h1>Join this Hive</h1>
            <p className="sub">{inv.invitedBy} invited you as <b>{inv.role}</b>.</p>
            <Field id="dn" label="Your name" error={fieldError(err, 'displayName')}><input id="dn" className="input" value={f.displayName} onChange={set('displayName')} required autoFocus autoComplete="name" /></Field>
            <Field id="un" label="Username" error={fieldError(err, 'username')}><input id="un" className="input" value={f.username} onChange={set('username')} required autoComplete="username" /></Field>
            <Field id="pw" label="Password" error={fieldError(err, 'password')} hint="At least 12 characters."><input id="pw" className="input" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" minLength={12} required /></Field>
            <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Join</button>
            {err != null && !fieldError(err, 'username') && <p className="err" role="alert">{message(err)}</p>}
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
