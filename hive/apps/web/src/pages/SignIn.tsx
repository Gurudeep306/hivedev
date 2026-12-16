import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { get, message, post } from '../api';
import { passkeyError, passkeysSupported, signInWithPasskey } from '../passkey';
import { AuthLayout } from '../ui/Art';
import { Icon, Mark, St } from '../ui/icons';
import { Field, Spinner } from '../ui/kit';
import { SIGNIN_ERRORS } from '../signin-errors';
import { GoogleMark } from '../ui/GoogleMark';
import { Turnstile } from '../ui/Turnstile';
export { SIGNIN_ERRORS };

type Options = { google: boolean; github?: boolean; signupOpen: boolean; mode?: 'invite' | 'open' | 'approval'; turnstile?: string | null };
type Team = { found: true; slug: string; name: string; google: { domain: string | null } | null; joinByCode: boolean };
type Joined = { slug: string; name: string; signedIn: boolean; member: boolean };
type Mode = 'personal' | 'team';


const SLUG = /^[a-z0-9-]{2,40}$/;
const safeNext = (n: string | null) => (n?.startsWith('/') && !n.startsWith('//') ? n : '/');
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };


/** Continue with Google: a real link (Google needs a full page visit). When it's off, it says who turns it on. */
function GoogleButton({ on, href, label = 'Continue with Google', note }: { on: boolean; href: string; label?: string; note?: string }) {
  if (on) return <><a className="btn lg google" href={href}><GoogleMark />{label}</a>{note && <p className="auth-note"><Icon name="info" size={14} />{note}</p>}</>;
  return (
    <>
      <button type="button" className="btn lg google" aria-disabled="true" aria-describedby="g-off" onClick={(e) => e.preventDefault()}><GoogleMark />{label}</button>
      <p className="auth-note" id="g-off"><Icon name="info" size={14} />Not turned on yet. The owner turns it on in Admin panel → Sign-in.</p>
    </>
  );
}

/** Continue with GitHub: shown only once the owner has turned it on. */
export function GitHubButton({ href, label = 'Continue with GitHub' }: { href: string; label?: string }) {
  return <a className="btn lg google gh" href={href}><Icon name="github" size={18} />{label}</a>;
}

/** Username and password, with a show-password button and a Caps Lock warning. */
function PasswordForm({ onDone, busy, setBusy, setErr, autoFocus }: { onDone: () => void; busy: boolean; setBusy: (b: boolean) => void; setErr: (e?: string) => void; autoFocus?: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(undefined);
    try { await post('/api/auth/login', { username, password }); onDone(); } catch (e2) { setErr(message(e2)); } finally { setBusy(false); }
  };
  const key = (e: React.KeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') ?? false);
  return (
    <form className="col gap12" onSubmit={submit}>
      <Field id="u" label="Username"><div className="ic-wrap"><Icon name="user" size={16} /><input id="u" className="input" autoComplete="username webauthn" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus={autoFocus} /></div></Field>
      <Field id="p" label="Password">
        <div className="pw-wrap ic-wrap">
          <Icon name="lock" size={16} />
          <input id="p" className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyUp={key} onKeyDown={key} required />
          <button type="button" className="btn quiet sm icon-only reveal" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}><Icon name={show ? 'eye-off' : 'eye'} /></button>
        </div>
      </Field>
      {caps && <p className="caps" role="status"><St kind="warn" />Caps Lock is on</p>}
      <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Sign in{!busy && <Icon name="arrow" size={16} />}</button>
    </form>
  );
}

export function SignIn() {
  useEffect(() => { document.title = 'Sign in · Hive'; }, []);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const urlTeam = params.get('team')?.toLowerCase() ?? '';
  const urlJoin = params.get('join') ?? '';
  const urlErr = params.get('error');
  const [opts, setOpts] = useState<Options>();
  const [mode, setMode] = useState<Mode>(urlTeam || urlJoin ? 'team' : ((store.get('hive-signin-mode') as Mode) ?? 'personal'));
  const [err, setErr] = useState<string | undefined>(urlErr ? SIGNIN_ERRORS[urlErr] ?? 'That sign-in didn’t work. Try again.' : undefined);
  const [busy, setBusy] = useState(false);
  const [human, setHuman] = useState<string | null>(null);
  const waiting = params.get('waiting') === '1';
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => { get<Options>('/api/auth/options').then(setOpts, () => setOpts({ google: false, signupOpen: false })); }, []);

  const finish = (to: string) => nav(to, { replace: true });
  // Passkey autofill: the browser offers saved passkeys right in the username field.
  useEffect(() => {
    if (!passkeysSupported()) return;
    let live = true;
    signInWithPasskey(true).then(() => live && finish(next)).catch(() => {});
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const passkey = async (to: string) => {
    setBusy(true); setErr(undefined);
    try { await signInWithPasskey(); finish(to); } catch (e) { setErr(passkeyError(e)); } finally { setBusy(false); }
  };
  const pick = (m: Mode) => { setMode(m); setErr(undefined); store.set('hive-signin-mode', m); };
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const m: Mode = mode === 'personal' ? 'team' : 'personal';
    pick(m); tabs.current[m === 'personal' ? 0 : 1]?.focus();
  };

  return (
    <AuthLayout>
      <div className="auth">
        <div className="auth-logo"><Mark size={26} build /></div>
        <h1>{mode === 'team' ? 'Sign in to your team' : 'Welcome back'}</h1>
        <p className="sub">{mode === 'team' ? 'Your team’s space on this Hive.' : `Sign in to your hive at ${location.host}`}</p>

        <div className="auth-seg" role="tablist" aria-label="Sign in as" data-at={mode} onKeyDown={arrows}>
          <span className="thumb" aria-hidden="true" />
          {(['personal', 'team'] as const).map((m, i) => (
            <button key={m} ref={(n) => { tabs.current[i] = n; }} role="tab" id={`tab-${m}`} aria-controls={`pane-${m}`} aria-selected={mode === m} tabIndex={mode === m ? 0 : -1} onClick={() => pick(m)}>
              <Icon name={m === 'personal' ? 'user' : 'team'} size={15} />{m === 'personal' ? 'Personal' : 'Team'}
            </button>
          ))}
        </div>

        {waiting && !err && <div className="auth-ok" role="status"><St kind="need" /><span><b>Request sent.</b> An admin of this Hive will approve your account. Sign in once they have.</span></div>}
        {err && <div className="auth-err" role="alert"><St kind="fail" /><span>{err}</span></div>}

        {mode === 'personal' ? (
          <div className="auth-pane" role="tabpanel" id="pane-personal" aria-labelledby="tab-personal">
            {urlErr === 'bot_check' && opts?.turnstile && <Turnstile siteKey={opts.turnstile} onToken={setHuman} />}
            <GoogleButton on={!!opts?.google} href={`/api/auth/google/start?next=${encodeURIComponent(next)}${human ? `&human=${encodeURIComponent(human)}` : ''}`} />
            {opts?.github && <GitHubButton href={`/api/auth/github/start?next=${encodeURIComponent(next)}${human ? `&human=${encodeURIComponent(human)}` : ''}`} />}
            <button className="btn lg alt" onClick={() => void passkey(next)} disabled={busy}>{busy ? <Spinner /> : <Icon name="passkey" />}Continue with passkey</button>
            <div className="or">or with a password</div>
            <PasswordForm onDone={() => finish(next)} busy={busy} setBusy={setBusy} setErr={setErr} />
          </div>
        ) : (
          <TeamPane initial={urlTeam} join={urlJoin} opts={opts} busy={busy} setBusy={setBusy} setErr={setErr} passkey={passkey} finish={finish} />
        )}

        <p className="fine">
          Lost your passkey? <Link to="/recover">Use a recovery code</Link>.{' '}
          {opts?.signupOpen && <>New here? <Link to="/sign-up">{opts.mode === 'approval' ? 'Ask for an account' : 'Make an account'}</Link> · </>}<Link to="/">About Hive</Link>
        </p>
        <div className="auth-trust"><span><Icon name="lock" size={13} />Hashed passwords</span><span><Icon name="shield" size={13} />Phish-proof passkeys</span></div>
      </div>
    </AuthLayout>
  );
}

/** Team sign-in: find the team by its address, show its ways in, or join one with a code. */
function TeamPane({ initial, join, opts, busy, setBusy, setErr, passkey, finish }: {
  initial: string; join: string; opts?: Options; busy: boolean; setBusy: (b: boolean) => void; setErr: (e?: string) => void; passkey: (to: string) => Promise<void>; finish: (to: string) => void;
}) {
  const [addr, setAddr] = useState(initial || store.get('hive-last-team') || '');
  const [team, setTeam] = useState<Team | null>();
  const [looking, setLooking] = useState(false);
  const [pw, setPw] = useState(false);
  const slug = addr.trim().toLowerCase();

  useEffect(() => {
    setTeam(undefined); setPw(false);
    if (!SLUG.test(slug)) return;
    let live = true;
    setLooking(true);
    const t = setTimeout(() => {
      get<Team | { found: false }>(`/api/teams/lookup/${slug}`).then((x) => { if (!live) return; if (x.found) { setTeam(x); store.set('hive-last-team', x.slug); } else setTeam(null); }, () => live && setTeam(null)).finally(() => live && setLooking(false));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [slug]);

  const to = team ? `/teams/${team.slug}` : '/';
  return (
    <div className="auth-pane" role="tabpanel" id="pane-team" aria-labelledby="tab-team">
      <Field id="team" label="Your team’s address">
        <div className="team-addr">
          <span aria-hidden="true">{location.host}/</span>
          <input id="team" value={addr} onChange={(e) => setAddr(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="acme" maxLength={40} autoComplete="organization" autoCapitalize="none" spellCheck={false} autoFocus={!initial && !join} aria-describedby="team-state" />
        </div>
      </Field>
      <div id="team-state" aria-live="polite">
        {looking && <p className="auth-note"><Spinner /> Looking for that team…</p>}
        {team === null && !looking && <p className="auth-note"><St kind="warn" />No team at that address. Check the spelling, or ask your team for its sign-in link.</p>}
      </div>
      {team && (
        <>
          <div className="team-tile"><span className="mono-tile" aria-hidden="true">{initials(team.name)}</span><div><b>{team.name}</b><small>{location.host}/{team.slug}</small></div></div>
          {team.google && <GoogleButton on href={`/api/auth/google/start?team=${team.slug}&next=${encodeURIComponent(to)}`} note={team.google.domain ? `Only @${team.google.domain} accounts.` : undefined} />}
          <button className="btn lg alt" onClick={() => void passkey(to)} disabled={busy}>{busy ? <Spinner /> : <Icon name="passkey" />}Continue with passkey</button>
          {pw ? <PasswordForm onDone={() => finish(to)} busy={busy} setBusy={setBusy} setErr={setErr} autoFocus /> : <button className="btn ghost lg" onClick={() => setPw(true)}>Use a password</button>}
        </>
      )}
      <JoinCode initial={join} opts={opts} busy={busy} setBusy={setBusy} setErr={setErr} finish={finish} />
    </div>
  );
}

/** “Have a join code?”: check it, then join with Google or a new account (or straight in, when already signed in). */
function JoinCode({ initial, opts, busy, setBusy, setErr, finish }: { initial: string; opts?: Options; busy: boolean; setBusy: (b: boolean) => void; setErr: (e?: string) => void; finish: (to: string) => void }) {
  const [code, setCode] = useState(initial);
  const [found, setFound] = useState<Joined>();
  const [f, setF] = useState({ displayName: '', username: '', password: '' });
  const [checking, setChecking] = useState(false);
  const check = async (e?: React.FormEvent) => {
    e?.preventDefault(); setChecking(true); setErr(undefined);
    try { setFound(await post<Joined>('/api/teams/code', { code: code.trim() })); } catch (e2) { setErr(message(e2)); setFound(undefined); } finally { setChecking(false); }
  };
  useEffect(() => { if (initial) void check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(undefined);
    try { const r = await post<{ slug: string }>('/api/teams/join/new', { code: code.trim(), ...f }); finish(`/teams/${r.slug}?welcome=1`); } catch (e2) { setErr(message(e2)); } finally { setBusy(false); }
  };
  const joinNow = async () => {
    setBusy(true); setErr(undefined);
    try { const r = await post<{ slug: string }>('/api/teams/join', { code: code.trim() }); finish(`/teams/${r.slug}`); } catch (e2) { setErr(message(e2)); } finally { setBusy(false); }
  };
  return (
    <details className="join" open={!!initial}>
      <summary><Icon name="key" size={14} />Have a join code?</summary>
      {!found ? (
        <form className="row gap8" onSubmit={(e) => void check(e)}>
          <input className="input mono" aria-label="Join code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-1234" maxLength={20} autoCapitalize="characters" spellCheck={false} />
          <button className="btn" disabled={!code.trim() || checking}>{checking && <Spinner />}Check</button>
        </form>
      ) : (
        <div className="col gap12">
          <div className="team-tile"><span className="mono-tile" aria-hidden="true">{initials(found.name)}</span><div><b>Join {found.name}</b><small>The code works. Pick how you’ll sign in.</small></div></div>
          {found.signedIn ? (
            <button className="btn primary lg" disabled={busy || found.member} onClick={() => void joinNow()}>{found.member ? 'You’re already in this team' : `Join ${found.name}`}</button>
          ) : (
            <>
              <GoogleButton on={!!opts?.google} href={`/api/auth/google/start?join=${encodeURIComponent(code.trim())}&next=${encodeURIComponent(`/teams/${found.slug}`)}`} label="Join with Google" />
              <div className="or">or make an account</div>
              <form className="col gap12" onSubmit={(e) => void create(e)}>
                <Field id="j-name" label="Your name"><input id="j-name" className="input" autoComplete="name" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} required maxLength={60} /></Field>
                <Field id="j-user" label="Username" hint="2–32 letters, numbers, dots, dashes or underscores."><input id="j-user" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required maxLength={32} /></Field>
                <Field id="j-pass" label="Password" hint="At least 12 characters. You can add a passkey right after."><input id="j-pass" className="input" type="password" autoComplete="new-password" minLength={12} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Field>
                <button className="btn primary lg" disabled={busy}>{busy && <Spinner />}Join {found.name}</button>
              </form>
            </>
          )}
          <button type="button" className="btn quiet sm" onClick={() => setFound(undefined)}>Use another code</button>
        </div>
      )}
    </details>
  );
}
