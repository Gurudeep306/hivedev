import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { fieldError, message, post } from '../api';
import { addPasskey, passkeyError, passkeysSupported } from '../passkey';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';
import { Field, Spinner } from '../ui/kit';
import { RecoveryCodes } from '../ui/RecoveryCodes';

/** First run: claim this Hive with the setup code, save recovery codes, add a passkey. */
export function Setup() {
  useEffect(() => { document.title = 'Set up · Hive'; }, []);
  const nav = useNavigate();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [f, setF] = useState({ setupCode: '', displayName: '', username: '', password: '' });
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const claim = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(undefined);
    try { const r = await post<{ recoveryCodes: string[] }>('/api/setup', f); setCodes(r.recoveryCodes); setStep(2); } catch (e2) { setErr(e2); } finally { setBusy(false); }
  };
  const passkey = async () => {
    setBusy(true); setErr(undefined);
    try { await addPasskey(); nav('/', { replace: true }); } catch (e) { setErr(new Error(passkeyError(e))); } finally { setBusy(false); }
  };

  return (
    <AuthLayout>
      <div className="form">
        <Mark size={40} />
        <ol className="stepper" aria-label="Setup steps">{['Claim', 'Save codes', 'Passkey'].map((s, i) => <li key={s} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}>{s}</li>)}</ol>
        {step === 1 && (
          <form className="col gap12" onSubmit={claim}>
            <h1>Set up your Hive</h1>
            <p className="sub">You’ll be the owner. The setup code is in the server log and in the data folder’s <code>setup-code</code> file.</p>
            <Field id="sc" label="Setup code" error={fieldError(err, 'setupCode')}><input id="sc" className="input mono" value={f.setupCode} onChange={set('setupCode')} required autoFocus autoComplete="off" /></Field>
            <Field id="dn" label="Your name" error={fieldError(err, 'displayName')}><input id="dn" className="input" value={f.displayName} onChange={set('displayName')} required autoComplete="name" /></Field>
            <Field id="un" label="Username" error={fieldError(err, 'username')} hint="Lowercase letters, numbers, dots or dashes."><input id="un" className="input" value={f.username} onChange={set('username')} required autoComplete="username" /></Field>
            <Field id="pw" label="Password (backup sign-in)" error={fieldError(err, 'password')} hint="At least 12 characters. You’ll add a passkey next."><input id="pw" className="input" type="password" value={f.password} onChange={set('password')} required autoComplete="new-password" /></Field>
            <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Create owner account</button>
            {err != null && !fieldError(err, 'username') && !fieldError(err, 'password') && <p className="err" role="alert">{message(err)}</p>}
          </form>
        )}
        {step === 2 && (
          <div className="col gap12">
            <h1>Save your recovery codes</h1>
            <p className="sub">If you lose your passkey and password, these get you back in. Each works once. They won’t be shown again.</p>
            <RecoveryCodes codes={codes} />
            <label className="ctl"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I saved them somewhere safe</label>
            <button className="btn primary lg" disabled={!saved} onClick={() => setStep(3)}>Continue</button>
          </div>
        )}
        {step === 3 && (
          <div className="col gap12">
            <h1>Add a passkey</h1>
            <p className="sub">Sign in with Touch ID, Windows Hello or your phone. No password to type or leak.</p>
            <button className="btn primary lg" disabled={busy || !passkeysSupported()} onClick={() => void passkey()}>{busy ? <Spinner /> : <Icon name="passkey" />}Add passkey</button>
            <button className="btn quiet" onClick={() => nav('/', { replace: true })}>Later</button>
            {err != null && <p className="err" role="alert">{message(err)}</p>}
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
