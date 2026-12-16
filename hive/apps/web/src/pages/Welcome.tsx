import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { BusyBees, HoneyLight } from '../ui/Bees';
import { Icon, Mark, St } from '../ui/icons';
import '../styles/welcome.css';

/* The public front page. Everything shown in the windows is an example, and says so. */

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs `cb` once, the first time `ref` scrolls into view. */
function useSeen(ref: React.RefObject<HTMLElement | null>, cb: () => void) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== 'function') { cb(); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { cb(); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/* ── The hero window: one real-looking chat, played once ── */
const ANSWER = 'Plan B fits you best. It gives 2 GB a day for ₹349 a month, which covers your 40 GB with room to spare. Plan A is cheaper but runs out around day 20. Plan C costs ₹200 more for data you won’t use.';
const BARS: [string, number, string][] = [['Plan A', 299, '1.5 GB/day'], ['Plan B', 349, '2 GB/day'], ['Plan C', 549, '3 GB/day']];
function ChatWindow() {
  const box = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(still() ? 999 : -1); // -1 waiting, 0 asked, 1.. streaming chars, then panel
  const play = () => { setT(0); };
  useSeen(box, () => { if (!still()) setT(0); });
  useEffect(() => {
    if (t < 0 || t >= 999) return;
    const next = t === 0 ? 900 : t < ANSWER.length ? 14 : 0;
    if (t >= ANSWER.length) { const id = setTimeout(() => setT(999), 350); return () => clearTimeout(id); }
    const id = setTimeout(() => setT((n) => (n === 0 ? 1 : Math.min(ANSWER.length, n + 3))), next);
    return () => clearTimeout(id);
  }, [t]);
  const asked = t >= 0, typing = t > 0 && t < ANSWER.length, done = t >= 999;
  const text = t >= 999 ? ANSWER : t > 0 ? ANSWER.slice(0, t) : '';
  return (
    <div className="wl-win" ref={box}>
      <div className="wl-win-in" role="img" aria-label="Example chat: someone asks Hive to compare three phone plans. Gemini answers through Auto, and a chart of the monthly prices opens beside the chat.">
        <div aria-hidden="true" className="wl-app">
          <aside className="wl-side">
            <span className="wl-side-ws"><Mark size={16} build />Hive</span>
            <span className="wl-side-new"><Icon name="plus" />New chat</span>
            <span className="wl-side-l">Today</span>
            <span className="wl-side-c on">Phone plans</span>
            <span className="wl-side-c">Trip to Coorg, 3 days</span>
            <span className="wl-side-c">Explain photosynthesis</span>
            <span className="wl-side-l">Earlier</span>
            <span className="wl-side-c">Cover letter for the…</span>
            <span className="wl-side-c">Slides on honeybees</span>
          </aside>
          <div className="wl-main">
            <div className="wl-msgs">
              {asked && (
                <div className="wl-u">
                  <span className="wl-file"><b>CSV</b><span>plans.csv<small>1 KB · 4 lines</small></span></span>
                  <p>Which of these phone plans is best for me? I use about 40 GB a month.</p>
                </div>
              )}
              {asked && (
                <div className="wl-a">
                  <span className="wl-src"><Mark size={14} />{t === 0 ? <>Picking an AI with room <BusyBees size={16} /></> : <>Gemini · free · picked by Auto</>}</span>
                  {t > 0 && <p>{text}{typing && <i className="wl-caret" />}</p>}
                  {done && <span className="wl-made"><Icon name="chart" />Chart · Monthly price<span>Open</span></span>}
                </div>
              )}
            </div>
            <div className="wl-comp">
              <span>Ask anything…</span>
              <span className="wl-comp-row"><Icon name="plus" /><span className="wl-pick">Auto<Icon name="down" /></span><span className="grow" /><span className="wl-send"><Icon name="up" /></span></span>
            </div>
          </div>
          <div className={`wl-panel${done ? ' in' : ''}`}>
            <div className="wl-panel-h"><b>Monthly price</b><span>v1</span></div>
            <div className="wl-chart">
              {BARS.map(([n, v, s], i) => (
                <div key={n} className={i === 1 ? 'best' : undefined}>
                  <span className="wl-v">₹{v}</span>
                  <span className="wl-b" style={{ '--h': `${(v / 549) * 100}%`, '--i': i } as React.CSSProperties} />
                  <span className="wl-n">{n}<small>{s}</small></span>
                </div>
              ))}
            </div>
            <div className="wl-panel-f"><span>Bar</span><span>Line</span><span>Pie</span><span className="grow" /><Icon name="download" /></div>
          </div>
        </div>
      </div>
      <div className="wl-win-foot">
        <span>Example chat</span>
        {done && !still() && <button className="btn quiet sm" onClick={play}><Icon name="refresh" />Play again</button>}
      </div>
    </div>
  );
}

/* ── Small, honest previews for the feature grid ── */
function AutoPreview() {
  const rows: [string, string, number, boolean][] = [['Gemini', 'free', 64, true], ['Groq', 'free', 88, false], ['Claude', 'your plan', 38, false]];
  return (
    <ul className="pv-auto" aria-hidden="true">
      {rows.map(([n, k, left, next]) => (
        <li key={n} className={next ? 'next' : undefined}>
          <b>{n}<small>{k}</small></b>
          <span className="pv-meter"><i style={{ width: `${left}%` }} /></span>
          <span className="pv-left">{left}% left</span>
          {next && <span className="pv-next">Next</span>}
        </li>
      ))}
    </ul>
  );
}
function LimitPreview() {
  return (
    <div className="pv-limit" aria-hidden="true">
      <div className="pv-acct"><span className="pv-logo">Cl</span><b>Claude · Work<small><St kind="done" />Signed in · cloud box</small></b></div>
      <div className="pv-lim"><span>5-hour limit</span><span className="pv-meter"><i style={{ width: '62%' }} /></span><span>62% · resets in 2 h 14 min</span></div>
      <div className="pv-lim"><span>Weekly</span><span className="pv-meter"><i style={{ width: '31%' }} /></span><span>31% · resets Tue</span></div>
    </div>
  );
}
function MadePreview() {
  return (
    <div className="pv-made" aria-hidden="true">
      <div className="pv-slide"><b>How bees talk</b><i /><i /><i className="s" /></div>
      <div className="pv-doc"><b>Cover letter</b><i /><i /><i /><i className="s" /></div>
      <div className="pv-bars"><i style={{ height: '40%' }} /><i style={{ height: '72%' }} /><i style={{ height: '55%' }} /><i style={{ height: '90%' }} /></div>
    </div>
  );
}
function VotePreview() {
  return (
    <div className="pv-vote" aria-hidden="true">
      {[['Claude', 'Use a 50/30/20 split…', false], ['Gemini', 'Start with fixed costs…', true], ['Kimi', 'Track one month first…', false]].map(([n, b, pick]) => (
        <div key={n as string} className={pick ? 'pick' : undefined}><b>{n}</b><span>{b}</span>{pick && <em><Icon name="check" />Picked</em>}</div>
      ))}
    </div>
  );
}
function BoxPreview() {
  return (
    <div className="pv-box" aria-hidden="true">
      <span className="pv-box-ic"><Icon name="cloud" /></span>
      <span><b>Cloud box</b><small><St kind="live" />Awake · Claude Code, Codex</small></span>
      <span className="pv-box-t">Laptop off</span>
    </div>
  );
}
function SealPreview() {
  return (
    <div className="pv-seal" aria-hidden="true">
      {[['Groq', '…7f3a'], ['Gemini', '…19bc'], ['Tavily', '…a002']].map(([n, k]) => <span key={n}><Icon name="lock" /><b>{n}</b><code>{k}</code></span>)}
    </div>
  );
}

/* ── Build: one ask becomes a checked pull request (played once) ── */
const RUN: [string, string][] = [
  ['Plan written', 'Scout · 3 steps'],
  ['Code written', 'Codex · 3 files, +84 −6'],
  ['Tests passed', '24 passed · 0 failed'],
  ['Reviewed', 'Claude · approved'],
  ['Ready to merge', 'Pull request #42'],
];
function RunWindow() {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(still() ? RUN.length : -1);
  useSeen(box, () => { if (!still()) setAt(0); });
  useEffect(() => {
    if (at < 0 || at >= RUN.length) return;
    const id = setTimeout(() => setAt((n) => n + 1), 1100);
    return () => clearTimeout(id);
  }, [at]);
  const done = at >= RUN.length;
  return (
    <div className="wl-run" ref={box} role="img" aria-label="Example run: Scout plans the change, Codex writes it, the tests pass, Claude reviews it, and it waits for you to merge.">
      <div aria-hidden="true">
        <div className="wl-run-h"><span><b>Discount codes in the cart</b><small>shop-web</small></span><span className={`wl-merge${done ? ' on' : ''}`}>{done ? 'Merge' : 'Working…'}</span></div>
        <ol>
          {RUN.map(([t, d], i) => {
            const s = i < at ? 'done' : i === at ? 'live' : 'todo';
            return <li key={t} className={s}><span className="wl-tick">{s === 'done' ? <Icon name="check" /> : s === 'live' ? <BusyBees size={22} /> : <i />}</span><b>{t}</b><span>{d}</span></li>;
          })}
        </ol>
      </div>
    </div>
  );
}

const SOURCES = ['Claude', 'ChatGPT · Codex', 'Gemini', 'Groq', 'OpenRouter', 'Kimi', 'Mistral', 'DeepSeek', 'GitHub Copilot'];
const FAQ: [string, string][] = [
  ['Do I pay for AI through Hive?', 'No. Hive uses the plans you already have, like Claude Pro or ChatGPT Plus, through their official apps, plus free keys from places like Groq and Gemini. A small free AI answers even before you connect anything. Hive itself is free.'],
  ['What happens when an AI runs out?', 'Auto moves to the next free AI that has room and tells you which one answered. For your own plan accounts, Hive shows the limit and when it resets, and offers your other accounts. It never switches between your accounts by itself.'],
  ['Where do my chats and keys live?', 'On the Hive server you or your team runs. Keys are sealed for each person and can be locked behind a passkey. Nothing is sold or shared.'],
  ['Can it write code too?', 'Yes. Build turns one line into a pull request: one AI writes the code on your laptop or cloud box, the tests run, a second AI reviews it, and you press Merge.'],
  ['Is it open source?', 'Yes, under AGPL-3.0. You can read every line or run your own Hive.'],
];

export function Welcome() {
  useEffect(() => { document.title = 'Hive · All your AIs, working as one'; }, []);
  const [open, setOpen] = useState(false);
  useEffect(() => { get<{ open: boolean }>('/api/signup').then((r) => setOpen(r.open), () => undefined); }, []);
  const join = open ? 'Start free' : 'Join with an invite';
  useEffect(() => {
    if (still() || typeof IntersectionObserver !== 'function') return;
    const els = [...document.querySelectorAll<HTMLElement>('.welcome .rise')];
    els.forEach((e) => e.classList.add('pre'));
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return (
    <div className="welcome">
      <header className="wl-bar">
        <Link to="/" className="wl-brand"><Mark size={22} build />Hive</Link>
        <nav aria-label="Front page"><a href="#features">Features</a><a href="#build">Build</a><a href="#faq">Questions</a></nav>
        <span className="wl-bar-r"><Link className="btn quiet sm" to="/sign-in">Sign in</Link><Link className="btn primary sm" to="/sign-up">{open ? 'Start free' : 'Join'}</Link></span>
      </header>
      <main id="main">
        <section className="wl-hero">
          <HoneyLight className="wl-light" fly={4} beeSize={1.6} bees={[[1330, 556, 200, 1.45, true]]} />
          <div className="wl-hero-text">
            <a className="wl-pill" href="https://github.com/gurudeep306/hivedev" target="_blank" rel="noopener noreferrer"><span>Open source</span>Bring the AIs you already have<Icon name="arrow" /></a>
            <h1>All your AIs.<br /><span>One hive.</span></h1>
            <p>Chat with Claude, ChatGPT, Gemini and free models in one calm place. Hive picks one that has room, shows what each has left, and makes slides, documents and charts right beside the chat.</p>
            <div className="wl-cta">
              <Link className="btn primary lg" to="/sign-up">{join}<Icon name="arrow" /></Link>
              <Link className="btn ghost lg" to="/sign-in">Sign in</Link>
            </div>
            <p className="wl-small">No extra AI bill · Your keys stay sealed · Free and open source</p>
          </div>
          <ChatWindow />
        </section>

        <section className="wl-logos rise" aria-label="Works with">
          <span>Works with the AI you already use</span>
          <ul>{SOURCES.map((x) => <li key={x}>{x}</li>)}</ul>
        </section>

        <section className="wl-sec rise" id="features">
          <div className="wl-sec-h"><h2>Everything an AI chat should do. <span>Then the things only Hive does.</span></h2></div>
          <div className="wl-bento">
            <article className="wl-tile wide"><div><h3>Auto picks one with room</h3><p>Free sources first, then your plans. When one runs out, the next one answers and Hive tells you which.</p></div><AutoPreview /></article>
            <article className="wl-tile"><div><h3>Limits you can see</h3><p>Each account shows what it has used and when it resets.</p></div><LimitPreview /></article>
            <article className="wl-tile"><div><h3>Made beside the chat</h3><p>Slides, documents, charts, web pages and pictures open in a side panel, with versions and downloads.</p></div><MadePreview /></article>
            <article className="wl-tile"><div><h3>Ask every AI at once</h3><p>Compare answers side by side and keep the best one. Facts and code get a second opinion.</p></div><VotePreview /></article>
            <article className="wl-tile"><div><h3>Your plans, laptop off</h3><p>A free cloud box in your own GitHub runs the official apps while you sleep.</p></div><BoxPreview /></article>
            <article className="wl-tile full"><div><h3>Keys stay sealed</h3><p>Every key is sealed for its owner and can be locked behind a passkey. Paid AI stays at ₹0 unless you allow it.</p></div><SealPreview /></article>
          </div>
        </section>

        <section className="wl-sec wl-build rise" id="build">
          <div className="wl-sec-h wl-side-h"><span className="wl-label">Build</span><h2>One line in. <span>A checked pull request out.</span></h2><p>When you want code, the same AIs plan it, write it on your laptop, test it and review each other’s work. Nothing merges until you say so.</p></div>
          <RunWindow />
        </section>

        <section className="wl-sec wl-faq-sec rise" id="faq">
          <div className="wl-sec-h wl-side-h"><h2>Questions, <span>answered plainly.</span></h2><p>Anything else? The source code and guides are on GitHub.</p></div>
          <div className="wl-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}<Icon name="plus" /></summary><p>{a}</p></details>)}</div>
        </section>

        <section className="wl-end rise">
          <Mark size={40} build />
          <h2>Bring your AIs home.</h2>
          <p>{open ? 'Make a free account and connect the AIs you already have.' : 'This Hive is invite only. Ask the owner for a link, or sign in.'}</p>
          <div className="wl-cta"><Link className="btn primary lg" to="/sign-up">{open ? 'Start free' : 'I have an invite'}<Icon name="arrow" /></Link><Link className="btn ghost lg" to="/sign-in">Sign in</Link></div>
        </section>
      </main>
      <footer className="wl-foot">
        <div className="wl-foot-brand"><span><Mark size={18} /><b>Hive</b></span><p>All your AIs, working as one. Free and open source.</p></div>
        <nav aria-label="Product"><h2>Product</h2><a href="#features">Features</a><a href="#build">Build</a><a href="#faq">Questions</a></nav>
        <nav aria-label="Account"><h2>Account</h2><Link to="/sign-up">{open ? 'Start free' : 'Join with an invite'}</Link><Link to="/sign-in">Sign in</Link><Link to="/recover">Use a recovery code</Link></nav>
        <nav aria-label="Open source"><h2>Open source</h2><a href="https://github.com/gurudeep306/hivedev" target="_blank" rel="noopener noreferrer">Source code</a><a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer">AGPL-3.0 licence</a><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></nav>
        <div className="wl-foot-base"><span>{location.host}</span><span>Your chats and keys stay on this server.</span></div>
      </footer>
    </div>
  );
}
