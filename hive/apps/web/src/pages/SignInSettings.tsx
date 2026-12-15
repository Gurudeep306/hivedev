import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { del, message, put, type Me } from '../api';
import { Icon, St } from '../ui/icons';
import { CopyBox, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { GoogleMark } from '../ui/GoogleMark';
import { useLoad } from './Settings';
import '../styles/teams.css';

type Info = { google: { configured: boolean; clientId: string | null; updatedAt: number | null; redirectUri: string; origin: string } };
const SUFFIX = '.apps.googleusercontent.com';

/** Settings → Sign-in (admins see it, the owner changes it): turn on Continue with Google with the owner's own free Google client. */
export function SignInSettings() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const { data, err, reload } = useLoad<Info>('/api/admin/signin');
  const owner = me.user.role === 'owner';
  const [editing, setEditing] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<string>();
  const idOk = id.trim().endsWith(SUFFIX) && /^[\w.-]+$/.test(id.trim());
  if (err) return <div className="banner warn" role="alert"><St kind="warn" /><div><b>Couldn’t load sign-in settings</b><p>{err}</p></div></div>;
  if (!data) return <HexLoad label="Loading sign-in settings…" />;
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
    <div className="vstack si-set">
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

      {!owner && <p className="faint">Only the owner of this Hive can change Google sign-in.</p>}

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
          <li><Icon name="user" /><div className="grow"><b>People who connected Google</b><small>Anyone with an account here can connect their Google account in Settings → Account, then use it to sign in.</small></div><Link className="btn quiet sm" to="/settings">Your account</Link></li>
          <li><Icon name="team" /><div className="grow"><b>Teams with a Google domain</b><small>Set a team’s domain (like acme.com) and anyone with a verified Google account there can join it on their first sign-in.</small></div><Link className="btn quiet sm" to="/teams">Teams</Link></li>
          <li><Icon name="key" /><div className="grow"><b>People with a join code</b><small>A team’s join code lets someone sign up with Google straight into that team.</small></div></li>
        </ul>
        <p className="faint si-fine">When open sign-up is on (Admin → Members), anyone with a Google account can also make an account. Otherwise nobody else can. Passkeys and passwords keep working whether Google is on or off.</p>
      </section>
    </div>
  );
}
