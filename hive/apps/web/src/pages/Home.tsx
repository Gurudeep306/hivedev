import { Link, useOutletContext } from 'react-router';
import type { Me } from '../api';
import { Icon, St } from '../ui/icons';

/** Phase 2 home: what's ready, and what to do next. Runs, fuel and inbox arrive in later phases. */
export function Home() {
  const me = useOutletContext<Me>();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const steps: { done: boolean; title: string; body: string; to: string; cta: string; show: boolean }[] = [
    { done: me.passkeys > 0, title: 'Add a passkey', body: 'Sign in with your fingerprint or face. Nothing to leak.', to: '/settings', cta: 'Add passkey', show: true },
    { done: me.recoveryCodesLeft >= 5, title: 'Keep recovery codes', body: `${me.recoveryCodesLeft} of 10 left. Make new ones if you used some.`, to: '/settings', cta: 'Open settings', show: true },
    { done: false, title: 'Connect GitHub', body: 'Create Hive’s own GitHub App in two clicks. Runs use it from phase 5.', to: '/control/github', cta: 'Connect', show: me.user.role === 'owner' },
    { done: false, title: 'Invite your team', body: 'Send a link. They pick their own passkey.', to: '/control/members', cta: 'Invite', show: admin },
    { done: false, title: 'Add your memberships and keys', body: 'Connect OpenRouter for free models today; add the plans you pay for.', to: '/keyring', cta: 'Open keyring', show: me.user.role !== 'viewer' },
  ];
  const list = steps.filter((s) => s.show);
  const left = list.filter((s) => !s.done).length;

  return (
    <>
      <div className="page-h">
        <div><h1>{greet}, {me.user.displayName.split(' ')[0]}</h1><p className="lede">Your Hive is set up. Runs, fuel and agents arrive in the next phases.</p></div>
      </div>
      <section className="card pad">
        <div className="sec-h"><h2>Get ready</h2><span className="faint">{left ? `${left} left` : 'All done'}</span></div>
        <ul className="checklist">
          {list.map((s) => (
            <li key={s.title} className={s.done ? 'done' : ''}>
              <span className="tick">{s.done ? <Icon name="check" /> : <St kind="need" />}</span>
              <div><b>{s.title}</b><small>{s.body}</small></div>
              {!s.done && <Link className="btn ghost sm" to={s.to}>{s.cta}<Icon name="arrow" /></Link>}
            </li>
          ))}
        </ul>
      </section>
      <div className="grid3">
        {[
          ['runs', 'Runs', 'Plan → work → review → merge, with every AI you pay for.', 'Phase 5'],
          ['fuel', 'Fuel', 'See plan limits and what’s left, before you start.', 'Open Fuel'],
          ['plug', 'Bridges', 'Your laptop runs the subscription CLIs. Hive orchestrates.', 'Phase 4'],
        ].map(([icon, t, b, when]) => (
          <div key={t} className="card pad soon-card"><Icon name={icon!} size={20} /><b>{t}</b><p className="faint">{b}</p>{when === 'Open Fuel' ? <Link className="btn ghost sm" to="/fuel" style={{ justifySelf: 'start', marginTop: 4 }}>Open Fuel<Icon name="arrow" /></Link> : <span className="chip">{when}</span>}</div>
        ))}
      </div>
    </>
  );
}
