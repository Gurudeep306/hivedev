import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { HoneyField } from '../ui/Art';
import { Icon, Mark } from '../ui/icons';

const STEPS: [string, string, string][] = [
  ['1', 'Say what you want', 'Write it in plain words on Home: “Add discount codes to the cart”. Scout picks the project and writes the plan.'],
  ['2', 'Your AIs do the work', 'Claude Code or Codex on your laptop builds it, another AI reviews it, and failing tests go back until they pass.'],
  ['3', 'You press Merge', 'Nothing reaches your main branch without you. Hive shows what changed, the checks, and the review.'],
];
const FEATURES: [string, string, string][] = [
  ['agents', 'Scout', 'One box for everything. It starts runs, schedules repeat work, answers questions, and keeps runs going.'],
  ['plug', 'Your own agents', 'Claude Code, Codex and others run on your laptop with the plans you already pay for. Copilot can work on GitHub.'],
  ['shield', 'Safety checks', 'Weakened tests, leaked secrets and paid AI are stopped before anything is pushed. Paid AI stays at ₹0 unless you allow it.'],
  ['refresh', 'Repeat work', 'Every Monday, update the dependencies. Playbooks run on a schedule and come to you to merge.'],
  ['fuel', 'Fuel', 'See what is left on each plan and when it resets, so work goes to whoever has room.'],
  ['key', 'Admin panel', 'Members and invites, GitHub, backups, the audit log and server health, for owners and admins.'],
];

/** The public front page: what Hive is, before anyone signs in. */
export function Welcome() {
  const [open, setOpen] = useState(false);
  useEffect(() => { get<{ open: boolean }>('/api/signup').then((r) => setOpen(r.open), () => undefined); }, []);
  return (
    <div className="welcome">
      <header className="wl-bar">
        <span className="wl-brand"><Mark size={24} />Hive</span>
        <nav><a href="#how">How it works</a><a href="#inside">What’s inside</a><Link className="btn quiet sm" to="/sign-in">Sign in</Link><Link className="btn primary sm" to="/sign-up">{open ? 'Sign up' : 'Join'}</Link></nav>
      </header>
      <section className="wl-hero">
        <HoneyField />
        <div className="wl-hero-text">
          <h1>Every AI you pay for, <span>working as one hive.</span></h1>
          <p>Tell Hive what you want. Your own AI subscriptions build it, test it, review it and fix it, and you press Merge. No extra AI bill.</p>
          <div className="wl-cta">
            <Link className="btn primary lg" to="/sign-up">{open ? 'Sign up' : 'Join with an invite'}<Icon name="arrow" /></Link>
            <Link className="btn ghost lg" to="/sign-in">Sign in</Link>
          </div>
          <p className="wl-points"><span><Icon name="lock" />Private by default</span><span><Icon name="github" />Open source</span><span><Icon name="fuel" />Plans first, ₹0 extra</span></p>
        </div>
      </section>
      <section className="wl-sec" id="how">
        <h2>How it works</h2>
        <ol className="wl-steps">{STEPS.map(([n, t, b]) => <li key={n}><span className="wl-n">{n}</span><b>{t}</b><p>{b}</p></li>)}</ol>
      </section>
      <section className="wl-sec" id="inside">
        <h2>What’s inside</h2>
        <div className="wl-grid">{FEATURES.map(([icon, t, b]) => <div key={t} className="card pad"><Icon name={icon} /><b>{t}</b><p>{b}</p></div>)}</div>
      </section>
      <section className="wl-sec wl-end">
        <h2>Ready?</h2>
        <p>{open ? 'Make an account; you bring your own AI subscriptions.' : 'This Hive is invite only. Ask the owner for an invite link, or sign in.'}</p>
        <div className="wl-cta"><Link className="btn primary lg" to="/sign-up">{open ? 'Sign up' : 'I have an invite'}</Link><Link className="btn ghost lg" to="/sign-in">Sign in</Link></div>
      </section>
      <footer className="wl-foot"><span>{location.host}</span><span>AGPL-3.0</span></footer>
    </div>
  );
}

