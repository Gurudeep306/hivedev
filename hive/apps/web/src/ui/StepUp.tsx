import { useEffect, useRef, useState } from 'react';
import { message, onStepUp, post } from '../api';
import { passkeyError, stepUpWithPasskey } from '../passkey';
import { Dialog, Field } from './kit';
import { Icon } from './icons';

/** Listens for "step_up_required" from any API call, asks once, then the call is retried. */
export function StepUpGate({ hasPasskey, hasPassword }: { hasPasskey: boolean; hasPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    onStepUp(() => new Promise<boolean>((resolve) => { resolver.current = resolve; setErr(undefined); setPw(''); setOpen(true); }));
    return () => onStepUp(null);
  }, []);
  const finish = (ok: boolean) => { setOpen(false); resolver.current?.(ok); resolver.current = null; };

  const viaPasskey = async () => {
    setBusy(true); setErr(undefined);
    try { await stepUpWithPasskey(); finish(true); } catch (e) { setErr(passkeyError(e)); } finally { setBusy(false); }
  };
  const viaPassword = async () => {
    setBusy(true); setErr(undefined);
    try { await post('/api/auth/stepup/password', { password: pw }); finish(true); } catch (e) { setErr(message(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} title="Confirm it’s you" onClose={() => finish(false)}>
      <p className="muted">This action is protected. Confirm with your passkey; it stays unlocked for 10 minutes.</p>
      {hasPasskey && <button className="btn primary lg" disabled={busy} onClick={() => void viaPasskey()} autoFocus><Icon name="passkey" />Use passkey</button>}
      {hasPassword && (
        <form className="col gap8" onSubmit={(e) => { e.preventDefault(); void viaPassword(); }}>
          {hasPasskey && <div className="or">or</div>}
          <Field id="su-pw" label="Password" error={err && !hasPasskey ? err : undefined}>
            <input id="su-pw" className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <button className="btn ghost lg" disabled={busy || !pw}>Confirm with password</button>
        </form>
      )}
      {err && hasPasskey && <p className="err" role="alert">{err}</p>}
    </Dialog>
  );
}
