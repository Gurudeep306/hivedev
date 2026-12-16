import { useState, type ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router';
import { del, message, patch, put, type Me } from '../api';
import { Icon, St } from '../ui/icons';
import { CopyBox, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { GoogleMark } from '../ui/GoogleMark';
import { useLoad } from './Settings';
import '../styles/teams.css';

type Client = { configured: boolean; clientId: string | null; updatedAt: number | null; redirectUri: string; origin: string };
type Mode = 'invite' | 'open' | 'approval';
type Safety = { blockThrowaway: boolean; extraDomains: string[]; newDays: number; newDailyFree: number };
type Info = { google: Client; github: Client; turnstile: { configured: boolean; siteKey: string | null; updatedAt: number | null }; mode: Mode; safety: Safety; throwawayCount: number };
const SUFFIX = '.apps.googleusercontent.com';

/**
 * Admin → Sign-in (admins see it, the owner changes it): who can join, Continue with Google and GitHub with the owner's
 * own free clients, the free bot check, and the safety rules for new accounts.
 */
export function SignInSettings() {
  const me = useOutletContext<Me>();
  const { data, err, reload } = useLoad<Info>('/api/admin/signin');
  const owner = me.user.role === 'owner';
  if (err) return <div className="banner warn" role="alert"><St kind="warn" /><div><b>Couldn’t load sign-in settings</b><p>{err}</p></div></div>;
  if (!data) return <HexLoad label="Loading sign-in settings…" />;
  return (
    <div className="vstack si-set">
      <ModeCard mode={data.mode} owner={owner} reload={reload} />
      <GoogleCard data={data} owner={owner} reload={reload} />
      <GitHubCard c={data.github} owner={owner} reload={reload} />
      <BotCard t={data.turnstile} owner={owner} reload={reload} />
      <SafetyCard s={data.safety} n={data.throwawayCount} owner={owner} reload={reload} />
      {!owner && <p className="faint">Only the owner of this Hive can change these.</p>}
    </div>
  );
}

function GoogleCard({ data, owner, reload }: { data: Info; owner: boolean; reload: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<string>();
  const idOk = id.trim().endsWith(SUFFIX) && /^[\w.-]+$/.test(id.trim());
  const g = data.google;
  const open = !g.configured || editing;

  const save = async () => {
    setBusy('save');
    try {
      await put('/api/admin/signin/google', { clientId: id.trim(), clientSecret: secret.trim() });
      toast({ kind: 'done', title: 'Google sign-in is on' });
      setEditing(false); setId(''); setSecret(''); reload();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const off = async () => {
    if (!confirm('Turn off Google sign-in? People who only use Google will need a passkey or password to get in.')) return;
    setBusy('off');
    try { await del('/api/admin/signin/google'); toast({ kind: 'done', title: 'Google sign-in is off' }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };

  return (
    <>
      <section className={`card pad si-status${g.configured ? ' on' : ''}`} aria-labelledby="si-h">
        <span className="si-g"><GoogleMark /></span>
        <div className="grow">
          <h2 id="si-h">Continue with Google</h2>
          <p className="faint">{g.configured
            ? <>On. People can sign in with a Google account they’ve connected in Settings, and join teams by code or by their company’s domain. Client saved <When ms={g.updatedAt} />.</>
            : 'Off. Turn it on with your own Google client. It’s free and takes about five minutes.'}</p>
          {g.configured && g.clientId && <p className="si-id"><span className="faint">Client ID</span> <code>{g.clientId}</code></p>}
        </div>
        <span className={`chip${g.configured ? ' honey' : ''}`}><St kind={g.configured ? 'live' : 'need'} />{g.configured ? 'On' : 'Off'}</span>
        {g.configured && owner && !editing && (
          <div className="si-actions">
            <a className="btn ghost sm" href="/api/auth/google/start?link=1&next=%2Fsettings">Test with my Google account</a>
            <button className="btn ghost sm" onClick={() => setEditing(true)}>Replace client</button>
            <button className="btn quiet sm danger" disabled={busy === 'off'} onClick={() => void off()}>{busy === 'off' && <Spinner />}Turn off</button>
          </div>
        )}
      </section>

      {owner && open && (
        <section className="card pad" aria-labelledby="si-steps-h">
          <div className="sec-h"><h2 id="si-steps-h">Set it up in Google Cloud</h2><span className="faint si-free">Free · no billing account needed</span></div>
          <ol className="si-steps">
            <li>
              <span className="si-n">1</span>
              <div><b>Make a project</b><p>Sign in to Google Cloud with any Google account and make a project called “Hive”.</p>
                <a className="btn ghost sm" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Open Google Cloud<Icon name="share" size={14} /></a></div>
            </li>
            <li>
              <span className="si-n">2</span>
              <div><b>Describe the sign-in screen</b><p>In <i>Google Auth Platform → Branding</i>, set the app name to the name of your Hive and add your support email. Under <i>Audience</i>, pick <b>External</b> and press <b>Publish app</b>. Hive only asks for name, email and picture, so Google doesn’t need to review it.</p>
                <a className="btn ghost sm" href="https://console.cloud.google.com/auth/branding" target="_blank" rel="noreferrer">Open Branding<Icon name="share" size={14} /></a></div>
            </li>
            <li>
              <span className="si-n">3</span>
              <div><b>Make a Web client</b><p>In <i>Clients → Create client</i>, pick <b>Web application</b>. Add these two exactly as shown:</p>
                <Field id="si-origin" label="Authorized JavaScript origin"><CopyBox value={g.origin} label="JavaScript origin" /></Field>
                <Field id="si-redirect" label="Authorized redirect URI"><CopyBox value={g.redirectUri} label="redirect URI" /></Field>
                <a className="btn ghost sm" href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noreferrer">Create the client<Icon name="share" size={14} /></a></div>
            </li>
            <li>
              <span className="si-n">4</span>
              <div><b>Paste the client here</b><p>Google shows a Client ID and a Client secret. The secret is sealed on this server and never shown again.</p>
                <form className="col gap12 si-form" onSubmit={(e) => { e.preventDefault(); if (idOk && secret.trim().length >= 10) void save(); }}>
                  <Field id="si-id" label="Client ID" error={id.trim() && !idOk ? `It ends in ${SUFFIX}.` : undefined}>
                    <input id="si-id" className="input mono" value={id} onChange={(e) => setId(e.target.value)} placeholder={`1234567890-abc${SUFFIX}`} spellCheck={false} autoComplete="off" />
                  </Field>
                  <Field id="si-secret" label="Client secret">
                    <div className="pw-wrap si-pw">
                      <input id="si-secret" className="input mono" type={show ? 'text' : 'password'} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="GOCSPX-…" spellCheck={false} autoComplete="off" />
                      <button type="button" className="btn quiet sm icon-only reveal" aria-label={show ? 'Hide secret' : 'Show secret'} aria-pressed={show} onClick={() => setShow(!show)}><Icon name={show ? 'eye-off' : 'eye'} /></button>
                    </div>
                  </Field>
                  <div className="row gap8">
                    <button className="btn primary" disabled={!idOk || secret.trim().length < 10 || busy === 'save'}>{busy === 'save' && <Spinner />}Turn on Google sign-in</button>
                    {editing && <button type="button" className="btn quiet" onClick={() => setEditing(false)}>Cancel</button>}
                  </div>
                </form>
              </div>
            </li>
          </ol>
        </section>
      )}

      <section className="card pad" aria-labelledby="si-who-h">
        <div className="sec-h"><h2 id="si-who-h">Who can get in with Google</h2></div>
        <ul className="rows">
          <li><Icon name="user" /><div className="grow"><b>People who connected Google</b><small>Anyone with an account here can connect their Google account in Settings → Security, then use it to sign in.</small></div><Link className="btn quiet sm" to="/settings/security">Your sign-in</Link></li>
          <li><Icon name="team" /><div className="grow"><b>Teams with a Google domain</b><small>Set a team’s domain (like acme.com) and anyone with a verified Google account there can join it on their first sign-in.</small></div><Link className="btn quiet sm" to="/teams">Teams</Link></li>
          <li><Icon name="key" /><div className="grow"><b>People with a join code</b><small>A team’s join code lets someone sign up with Google straight into that team.</small></div></li>
        </ul>
        <p className="faint si-fine">When sign-up is open (or open with approval, above), anyone with a Google or GitHub account can also ask for an account. Otherwise nobody else can. Passkeys and passwords keep working whether these are on or off.</p>
      </section>
    </>
  );
}


const MODES: { id: Mode; title: string; line: string }[] = [
  { id: 'invite', title: 'Invite only', line: 'People join with an invite link, a team join code or a team’s Google domain.' },
  { id: 'approval', title: 'Open, with approval', line: 'Anyone can ask for an account. It stays off until an admin approves it in People.' },
  { id: 'open', title: 'Open', line: 'Anyone can make a member account straight away. Never an admin.' },
];

/** Who can make an account. Opening it needs a fresh check; closing it doesn't. */
function ModeCard({ mode, owner, reload }: { mode: Mode; owner: boolean; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<Mode>();
  const pick = async (m: Mode) => {
    if (m === mode || busy) return;
    setBusy(m);
    try { await patch('/api/admin/signup', { mode: m }); toast({ kind: 'done', title: MODES.find((x) => x.id === m)!.title }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  return (
    <section className="card pad" aria-labelledby="si-mode-h">
      <div className="sec-h"><h2 id="si-mode-h">Who can join</h2></div>
      <div className="si-modes" role="radiogroup" aria-labelledby="si-mode-h">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`si-mode${mode === m.id ? ' on' : ''}`} disabled={!owner} onClick={() => void pick(m.id)}>
            <span className="si-dot" aria-hidden="true">{busy === m.id && <Spinner />}</span>
            <b>{m.title}</b><small>{m.line}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

/** A provider set up with two pasted values: status, short steps, and the form. Used for GitHub and the bot check. */
function KeyCard(p: {
  id: string; mark: ReactNode; title: string; on: boolean; onLine: ReactNode; offLine: string; shown?: ReactNode; owner: boolean;
  steps: ReactNode; labels: [string, string]; holders: [string, string]; check: (a: string, b: string) => string | null;
  url: string; done: string; offAsk: string; extra?: ReactNode; reload: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState<string>();
  const bad = a.trim() || b.trim() ? p.check(a.trim(), b.trim()) : 'empty';
  const save = async () => {
    setBusy('save');
    try { await put(p.url, p.id === 'github' ? { clientId: a.trim(), clientSecret: b.trim() } : { siteKey: a.trim(), secret: b.trim() }); toast({ kind: 'done', title: p.done }); setEditing(false); setA(''); setB(''); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const off = async () => {
    if (!confirm(p.offAsk)) return;
    setBusy('off');
    try { await del(p.url); toast({ kind: 'done', title: `${p.title} is off` }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  return (
    <section className={`card pad si-status${p.on ? ' on' : ''}`} aria-labelledby={`si-${p.id}-h`}>
      <span className="si-g">{p.mark}</span>
      <div className="grow">
        <h2 id={`si-${p.id}-h`}>{p.title}</h2>
        <p className="faint">{p.on ? p.onLine : p.offLine}</p>
        {p.on && p.shown}
      </div>
      <span className={`chip${p.on ? ' honey' : ''}`}><St kind={p.on ? 'live' : 'need'} />{p.on ? 'On' : 'Off'}</span>
      {p.on && p.owner && !editing && (
        <div className="si-actions">
          {p.extra}
          <button className="btn ghost sm" onClick={() => setEditing(true)}>Replace keys</button>
          <button className="btn quiet sm danger" disabled={busy === 'off'} onClick={() => void off()}>{busy === 'off' && <Spinner />}Turn off</button>
        </div>
      )}
      {p.owner && (!p.on || editing) && (
        <details className="si-how" open={editing || undefined}>
          <summary>Set it up · free, about 3 minutes</summary>
          <ol className="si-steps">
            {p.steps}
            <li>
              <span className="si-n">✓</span>
              <form className="col gap12 si-form" onSubmit={(e) => { e.preventDefault(); if (!bad) void save(); }}>
                <Field id={`si-${p.id}-a`} label={p.labels[0]} error={a.trim() && bad && bad !== 'empty' ? bad : undefined}>
                  <input id={`si-${p.id}-a`} className="input mono" value={a} onChange={(e) => setA(e.target.value)} placeholder={p.holders[0]} spellCheck={false} autoComplete="off" />
                </Field>
                <Field id={`si-${p.id}-b`} label={p.labels[1]}>
                  <input id={`si-${p.id}-b`} className="input mono" type="password" value={b} onChange={(e) => setB(e.target.value)} placeholder={p.holders[1]} spellCheck={false} autoComplete="off" />
                </Field>
                <div className="row gap8">
                  <button className="btn primary" disabled={!!bad || busy === 'save'}>{busy === 'save' && <Spinner />}Turn on</button>
                  {editing && <button type="button" className="btn quiet" onClick={() => setEditing(false)}>Cancel</button>}
                </div>
              </form>
            </li>
          </ol>
        </details>
      )}
    </section>
  );
}

function GitHubCard({ c, owner, reload }: { c: Client; owner: boolean; reload: () => void }) {
  return (
    <KeyCard id="github" mark={<Icon name="github" size={22} />} title="Continue with GitHub" on={c.configured} owner={owner} reload={reload}
      onLine={<>On. People sign in with their GitHub account; Hive uses only their verified main email. Keys saved <When ms={c.updatedAt} />.</>}
      offLine="Off. Turn it on with your own GitHub OAuth app. It’s free."
      shown={c.clientId && <p className="si-id"><span className="faint">Client ID</span> <code>{c.clientId}</code></p>}
      extra={<a className="btn ghost sm" href="/api/auth/github/start?link=1&next=%2Fsettings">Test with my GitHub account</a>}
      url="/api/admin/signin/github" done="GitHub sign-in is on" offAsk="Turn off GitHub sign-in? People who only use GitHub will need a passkey or password to get in."
      labels={['Client ID', 'Client secret']} holders={['Ov23li…', '40 letters and numbers']}
      check={(a, b) => (!/^(Ov23|Iv1\.|Iv23)[\w.]{6,40}$/.test(a) ? 'It starts with Ov23.' : !/^[0-9a-f]{40}$/i.test(b) ? 'The secret is 40 letters and numbers.' : null)}
      steps={<li>
        <span className="si-n">1</span>
        <div><b>Register an OAuth app on GitHub</b><p>Use these two values. Leave “Enable Device Flow” off. Then press <b>Generate a new client secret</b>.</p>
          <Field id="si-gh-home" label="Homepage URL"><CopyBox value={c.origin} label="homepage URL" /></Field>
          <Field id="si-gh-cb" label="Authorization callback URL"><CopyBox value={c.redirectUri} label="callback URL" /></Field>
          <a className="btn ghost sm" href="https://github.com/settings/applications/new" target="_blank" rel="noreferrer">Open GitHub<Icon name="share" size={14} /></a></div>
      </li>} />
  );
}

function BotCard({ t, owner, reload }: { t: Info['turnstile']; owner: boolean; reload: () => void }) {
  return (
    <KeyCard id="turnstile" mark={<Icon name="shield" size={22} />} title="Bot check" on={t.configured} owner={owner} reload={reload}
      onLine={<>On. New accounts pass Cloudflare Turnstile first. Most people never see a puzzle. Keys saved <When ms={t.updatedAt} />.</>}
      offLine="Off. Cloudflare Turnstile stops bots making accounts. It’s free and needs no card."
      shown={t.siteKey && <p className="si-id"><span className="faint">Site key</span> <code>{t.siteKey}</code></p>}
      url="/api/admin/signin/turnstile" done="Bot check is on" offAsk="Turn off the bot check? Sign-up will no longer check for bots."
      labels={['Site key', 'Secret key']} holders={['0x4AAAAAAA…', '0x4AAAAAAA…']}
      check={(a, b) => (!/^0x[\w-]{10,60}$/.test(a) ? 'The site key starts with 0x.' : !/^0x[\w-]{10,80}$/.test(b) ? 'The secret key starts with 0x.' : null)}
      steps={<li>
        <span className="si-n">1</span>
        <div><b>Add a Turnstile widget on Cloudflare</b><p>Sign in to Cloudflare (a free account is enough), open <i>Turnstile → Add widget</i>, add your Hive’s address as the hostname and pick <b>Managed</b>.</p>
          <a className="btn ghost sm" href="https://dash.cloudflare.com/?to=/:account/turnstile" target="_blank" rel="noreferrer">Open Cloudflare<Icon name="share" size={14} /></a></div>
      </li>} />
  );
}

/** Throwaway emails and the first-days allowance on Hive free. */
function SafetyCard({ s, n, owner, reload }: { s: Safety; n: number; owner: boolean; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ ...s, extra: s.extraDomains.join('\n') });
  const [busy, setBusy] = useState(false);
  const dirty = f.blockThrowaway !== s.blockThrowaway || f.newDays !== s.newDays || f.newDailyFree !== s.newDailyFree || f.extra.trim() !== s.extraDomains.join('\n');
  const save = async () => {
    setBusy(true);
    try {
      await put('/api/admin/signin/safety', { blockThrowaway: f.blockThrowaway, extraDomains: f.extra.split(/[\s,]+/).filter(Boolean), newDays: f.newDays, newDailyFree: f.newDailyFree });
      toast({ kind: 'done', title: 'Safety settings saved' }); reload();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const num = (k: 'newDays' | 'newDailyFree', max: number) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0))) });
  return (
    <section className="card pad" aria-labelledby="si-safe-h">
      <div className="sec-h"><h2 id="si-safe-h">New accounts</h2></div>
      <form className="col gap16 si-safe" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="col gap8">
          <Switch on={f.blockThrowaway} disabled={!owner} onChange={(v) => setF({ ...f, blockThrowaway: v })} label={`Refuse throwaway emails (${n} known services, like mailinator.com)`} />
          <Field id="si-extra" label="Also refuse these domains" hint="One per line. Applies to Google and GitHub sign-ups.">
            <textarea id="si-extra" className="input mono" rows={3} value={f.extra} disabled={!owner} onChange={(e) => setF({ ...f, extra: e.target.value })} placeholder="example.com" />
          </Field>
        </div>
        <div className="si-nums">
          <Field id="si-free" label="Hive free messages a day" hint="0 = no limit. Their own AIs are never limited.">
            <input id="si-free" className="input num" type="number" min={0} max={1000} value={f.newDailyFree} disabled={!owner} onChange={num('newDailyFree', 1000)} />
          </Field>
          <Field id="si-days" label="For their first … days">
            <input id="si-days" className="input num" type="number" min={0} max={90} value={f.newDays} disabled={!owner} onChange={num('newDays', 90)} />
          </Field>
        </div>
        {owner && <div className="row gap8"><button className="btn primary" disabled={!dirty || busy}>{busy && <Spinner />}Save</button></div>}
      </form>
    </section>
  );
}
