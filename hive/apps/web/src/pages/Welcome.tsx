import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { BusyBees, LiveHive } from '../ui/Bees';
import { Icon, Mark, St } from '../ui/icons';

const STEPS: [string, string, string][] = [
  ['plus', 'Ask in plain words', '“Add discount codes to the cart.” Scout picks the project, writes a short plan and chooses which AI does what.'],
  ['agents', 'Your AIs build it together', 'One AI writes the code on your laptop, the tests run, and a second AI reviews it. Anything that fails goes back until it passes.'],
  ['check', 'You press Merge', 'You see what changed, the checks and the review in one place. Nothing reaches your main branch until you say so.'],
];
const FEATURES: [string, string, string][] = [
  ['agents', 'Scout runs the hive', 'One box for everything: start work, set up repeat jobs, ask questions. Scout keeps every run moving and only asks you when it matters.'],
  ['plug', 'Plans you already pay for', 'Claude Code, Codex and Gemini run on your own laptop with your own subscriptions. Copilot can work straight on GitHub.'],
  ['shield', 'Safety checks on every change', 'Weakened tests, leaked secrets and surprise paid AI are caught before anything is pushed.'],
  ['refresh', 'Repeat work on a schedule', '“Every Monday, update the packages.” It runs on its own and comes back to you to merge.'],
  ['fuel', 'See what each AI has left', 'How much of each plan is used and when it resets, so work goes to whichever AI has room.'],
  ['key', 'Admin panel built in', 'Members and invites, GitHub, backups, the audit log and server health, all inside the same app.'],
];
const SAFE: string[] = [
  'Nothing merges without your OK',
  'Tests can’t be quietly weakened',
  'Secrets are never pushed',
  'Paid AI stays at ₹0 unless you allow it',
  'Your code stays on your laptop and GitHub',
];
const FAQ: [string, string][] = [
  ['Do I need to pay for AI through Hive?', 'No. Hive uses the AI plans you already have, like Claude Pro or ChatGPT Plus, through their own apps on your laptop. Free models work too. Hive itself is free.'],
  ['Where does my code go?', 'It stays on your laptop and in your GitHub. Hive’s server keeps the plan, the status and the review, not your code.'],
  ['What does my laptop need?', 'The small Hive bridge app and at least one AI app such as Claude Code or Codex. When your laptop is off, Copilot can keep working on GitHub.'],
  ['Can it break my main branch?', 'Not on its own. Every change arrives as a pull request with tests and a review, and you press Merge.'],
  ['Is it open source?', 'Yes, under AGPL-3.0. You can read the code or run your own Hive.'],
];
const DEMO: [string, string][] = [
  ['Plan written', 'Scout · 3 steps'],
  ['Code written', 'Codex · 3 files, +84 −6'],
  ['Tests passed', '24 passed · 0 failed'],
  ['Reviewed', 'Claude · approved'],
  ['Ready to merge', 'Pull request #42'],
];

/** A short, looping picture of Hive at work: the ask, the steps ticking off, and the Merge button at the end. */
function HiveDemo() {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [at, setAt] = useState(still ? DEMO.length : 0);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setAt((n) => (n >= DEMO.length + 2 ? 0 : n + 1)), 1500);
    return () => clearInterval(t);
  }, [still]);
  const done = at >= DEMO.length;
  return (
    <div className="wl-demo" aria-label="Example: Hive adding discount codes to a shop">
      <div className="wl-win-bar"><i /><i /><i /><span>hivedev.in</span></div>
      <div className="wl-demo-body">
        <div className="wl-ask">
          <span className="wl-who"><Mark size={16} />Scout</span>
          <p className="wl-you">Add discount codes to the cart in shop-web</p>
          <p className="wl-reply">On it. Codex will write it on your laptop, Claude will review it. I’ll bring it back to you to merge.</p>
          {at >= 2 && <p className="wl-reply"><BusyBees size={16} /> {at >= 3 ? '24 tests passed on the first try.' : 'Codex is writing the code…'}</p>}
          {done && <p className="wl-reply end"><b>Ready for you.</b> Tests pass and Claude approved it. Press Merge when you’re happy.</p>}
        </div>
        <div className="wl-run">
          <div className="wl-run-h"><b>Discount codes in the cart</b><span className="faint mono">shop-web</span></div>
          <ol>
            {DEMO.map(([t, d], i) => {
              const state = i < at ? 'done' : i === at ? 'live' : 'todo';
              return (
                <li key={t} className={state}>
                  <span className="wl-tick">{state === 'done' ? <St kind="done" /> : state === 'live' ? <BusyBees size={26} /> : <i />}</span>
                  <span><b>{t}</b><span className="faint">{d}</span></span>
                </li>
              );
            })}
          </ol>
          <div className="wl-run-f">
            <div className="wl-bar-p"><span style={{ width: `${Math.min(100, (at / DEMO.length) * 100)}%` }} /></div>
            <button className={`btn ${done ? 'primary' : 'ghost'} sm`} tabIndex={-1} aria-hidden="true">{done ? 'Merge' : 'Working…'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The public front page: what Hive is, before anyone signs in. */
export function Welcome() {
  useEffect(() => { document.title = 'Hive · The AIs you already pay for, building as one'; }, []);
  const [open, setOpen] = useState(false);
  useEffect(() => { get<{ open: boolean }>('/api/signup').then((r) => setOpen(r.open), () => undefined); }, []);
  const join = open ? 'Sign up free' : 'Join with an invite';
  // sections rise gently into view the first time they scroll in
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver !== 'function') return;
    const els = [...document.querySelectorAll<HTMLElement>('.welcome .wl-sec')];
    els.forEach((e) => e.classList.add('rise'));
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return (
    <div className="welcome">
      <header className="wl-bar">
        <Link to="/" className="wl-brand"><Mark size={24} build />Hive</Link>
        <nav><a href="#how">How it works</a><a href="#inside">Features</a><a href="#safe">Safety</a><a href="#faq">FAQ</a><Link className="btn quiet sm" to="/sign-in">Sign in</Link><Link className="btn primary sm" to="/sign-up">{open ? 'Sign up' : 'Join'}</Link></nav>
      </header>
      <main id="main">

      <section className="wl-hero">
        <LiveHive bees={6} />
        <div className="wl-hero-text">
          <span className="wl-eyebrow"><St kind="live" />Free and open source · bring your own AI</span>
          <h1>The AIs you already pay for, <span>building as one hive.</span></h1>
          <p>Tell Hive what you want in plain words. Claude, Codex, Gemini and Copilot plan it, write it, test it and check each other’s work. You press Merge. No extra AI bill.</p>
          <div className="wl-cta">
            <Link className="btn primary lg" to="/sign-up">{join}<Icon name="arrow" /></Link>
            <a className="btn ghost lg" href="#see">See it work</a>
          </div>
          <p className="wl-points"><span><Icon name="lock" />Your code stays yours</span><span><Icon name="github" />Open source</span><span><Icon name="fuel" />₹0 extra</span></p>
        </div>
      </section>

      <section className="wl-sec wl-see" id="see">
        <div className="wl-sec-h"><span className="wl-label">01 · A run</span><h2>One ask. <span>A finished pull request, checked twice.</span></h2><p>You write one line. The bees plan, build, test and review it, and come back when it’s ready.</p></div>
        <HiveDemo />
      </section>

      <section className="wl-sec" id="how">
        <div className="wl-sec-h"><span className="wl-label">02 · How it works</span><h2>Three steps. <span>You only do the first and the last.</span></h2></div>
        <ol className="wl-steps">{STEPS.map(([icon, t, b], i) => <li key={t}><span className="wl-n"><Icon name={icon} /></span><span className="faint mono">0{i + 1}</span><b>{t}</b><p>{b}</p></li>)}</ol>
        <div className="wl-works"><span className="wl-works-h">Works with the AI you already have</span><div className="wl-logos">{['Claude Code', 'Codex', 'Gemini CLI', 'GitHub Copilot', 'OpenRouter'].map((x) => <span key={x}>{x}</span>)}</div></div>
      </section>

      <section className="wl-sec" id="inside">
        <div className="wl-sec-h"><span className="wl-label">03 · Inside</span><h2>Everything in one place. <span>Nothing to stitch together.</span></h2></div>
        <div className="wl-grid">{FEATURES.map(([icon, t, b]) => <div key={t} className="card pad"><span className="wl-ico"><Icon name={icon} /></span><b>{t}</b><p>{b}</p></div>)}</div>
      </section>

      <section className="wl-sec wl-safe" id="safe">
        <div className="wl-safe-in card">
          <div><span className="wl-label">04 · Safety</span><h2>You stay in charge.</h2><p>Hive works on its own, but some things always come back to you.</p></div>
          <ul>{SAFE.map((x) => <li key={x}><Icon name="check" />{x}</li>)}</ul>
        </div>
      </section>

      <section className="wl-sec" id="faq">
        <div className="wl-sec-h"><span className="wl-label">05 · Questions</span><h2>Good questions. <span>Straight answers.</span></h2></div>
        <div className="wl-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}<Icon name="down" /></summary><p>{a}</p></details>)}</div>
      </section>

      <section className="wl-sec wl-end">
        <LiveHive className="wl-end-comb" wide W={900} H={300} r={18} bees={4} beeSize={1.5} />
        <Mark size={44} build />
        <h2>Let the bees build.</h2>
        <p>{open ? 'Make a free account and connect the AIs you already have.' : 'This Hive is invite only. Ask the owner for an invite link, or sign in.'}</p>
        <div className="wl-cta"><Link className="btn primary lg" to="/sign-up">{open ? 'Sign up free' : 'I have an invite'}</Link><Link className="btn ghost lg" to="/sign-in">Sign in</Link></div>
      </section>
      </main>
      <footer className="wl-foot">
        <div className="wl-foot-brand">
          <span className="row gap6 center-y"><Mark size={18} /><b>Hive</b></span>
          <p>The AIs you already pay for, building as one. Free and open source.</p>
        </div>
        <nav aria-label="Product"><h2>Product</h2><a href="#how">How it works</a><a href="#inside">Features</a><a href="#safe">Safety</a><a href="#faq">FAQ</a></nav>
        <nav aria-label="Account"><h2>Account</h2><Link to="/sign-up">{open ? 'Sign up' : 'Join with an invite'}</Link><Link to="/sign-in">Sign in</Link><Link to="/recover">Use a recovery code</Link></nav>
        <nav aria-label="Open source"><h2>Open source</h2><a href="https://github.com/gurudeep306/hivedev" target="_blank" rel="noopener noreferrer">Source code</a><a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer">AGPL-3.0 licence</a></nav>
        <div className="wl-foot-base"><span>{location.host}</span><span>Your code stays on your laptop and GitHub.</span></div>
      </footer>
    </div>
  );
}
