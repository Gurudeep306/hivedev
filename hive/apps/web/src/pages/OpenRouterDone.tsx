import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { message, post } from '../api';
import { Banner, HexLoad, useToast } from '../ui/kit';

/** OpenRouter sends the browser here after you approve the key. This page (not the API) receives it, so your session cookie works. */
export function OpenRouterDone() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [err, setErr] = useState<string>();
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    const code = params.get('code'), state = params.get('state');
    history.replaceState(null, '', '/keyring/openrouter'); // the code is single-use; keep it out of history
    if (!code || !state) { setErr('OpenRouter didn’t send a code. You may have cancelled; start again from the Keyring.'); return; }
    post('/api/keyring/openrouter/finish', { code, state })
      .then(() => { toast({ kind: 'done', title: 'OpenRouter connected', body: 'Free models are ready. Paid models stay off until you allow them.' }); nav('/keyring', { replace: true }); })
      .catch((e) => setErr(message(e)));
  }, [params, nav, toast]);
  return (
    <>
      <div className="page-h"><div><h1>Connecting OpenRouter</h1></div></div>
      {err ? <Banner kind="warn" title="Not connected" action={<Link className="btn ghost sm" to="/keyring">Back to Keyring</Link>}>{err}</Banner> : <HexLoad label="Saving your new key…" />}
    </>
  );
}
