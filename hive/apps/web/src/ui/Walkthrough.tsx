import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import '../styles/walkthrough.css';

/**
 * A small box that shows how to do something with real recordings: each step is a short video of the real screen,
 * recorded from Hive itself (scripts/record-guides.mjs) or, for other companies' sites, by the owner on their own
 * account (scripts/record-outside.mjs, personal details blurred). The step is written underneath. It plays by itself;
 * click it to open it large and zoom in.
 *
 * A step on another site with no recording yet shows that site's real address and a button that opens it.
 */
export type Step = {
  title: string;
  text?: ReactNode;
  /** Recording id: /guides/<clip>-<dark|light>.mp4, listed in /guides/index.json. */
  clip?: string;
  /** For steps on another company's site: where it happens. */
  outside?: { url: string; site: string };
};

const OUTSIDE_MS = 5000;
const ZOOMS = [1, 1.5, 2];
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** Which recordings exist, loaded once. */
let clips: Promise<Set<string>> | null = null;
function useClips() {
  const [set, setSet] = useState<Set<string> | null>(null);
  useEffect(() => {
    clips ??= fetch(`${import.meta.env.BASE_URL}guides/index.json`).then((r) => (r.ok ? r.json() : { clips: [] })).then((j: { clips?: string[] }) => new Set(j.clips ?? [])).catch(() => new Set<string>());
    let live = true;
    void clips.then((s) => { if (live) setSet(s); });
    return () => { live = false; };
  }, []);
  return set;
}
const srcOf = (have: Set<string> | null, s: Step) => (s.clip && have?.has(`${s.clip}-${theme()}`) ? `${import.meta.env.BASE_URL}guides/${s.clip}-${theme()}.mp4` : s.clip && have?.has(`${s.clip}-dark`) ? `${import.meta.env.BASE_URL}guides/${s.clip}-dark.mp4` : null);

export function Walkthrough({ title, steps }: { title: string; steps: Step[] }) {
  const root = useRef<HTMLDivElement>(null);
  const have = useClips();
  const [seen, setSeen] = useState(false);
  const [big, setBig] = useState(false);
  const [i, setI] = useState(0);
  const next = () => setI((x) => (x + 1) % steps.length);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver !== 'function') { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const s = steps[i]!;
  const src = srcOf(have, s);
  const play = seen && !big && !reduced();
  // Steps without a recording move on after a few seconds; recordings move on when they end.
  useEffect(() => {
    if (!play || src || steps.length < 2) return;
    const id = setTimeout(next, OUTSIDE_MS);
    return () => clearTimeout(id);
  }, [i, play, src]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="wt" ref={root}>
      <button type="button" className="wt-open" onClick={() => setBig(true)} aria-label={`${title}: open step ${i + 1} large`}>
        <Media key={`${i}-${src}`} step={s} src={src} play={play} onEnd={next} />
        <span className="wt-zoom-hint"><Icon name="expand" size={13} /></span>
      </button>
      <div className="wt-cap">
        <span className="wt-n">{i + 1}</span>
        <span className="wt-captext">{s.title}</span>
      </div>
      {s.outside && <a className="wt-go" href={s.outside.url} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size={12} />Open {new URL(s.outside.url).host}</a>}
      <div className="wt-dots" role="tablist" aria-label={title}>
        {steps.map((x, n) => <button key={n} type="button" role="tab" aria-selected={n === i} aria-label={`Step ${n + 1}: ${x.title}`} className={n === i ? 'on' : undefined} onClick={() => setI(n)} />)}
      </div>
      {big && <Large title={title} steps={steps} have={have} start={i} onClose={() => setBig(false)} />}
    </div>
  );
}

function Media({ step, src, play, onEnd, controls }: { step: Step; src: string | null; play: boolean; onEnd?: () => void; controls?: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = v.current;
    if (!el) return;
    if (play) void el.play().catch(() => undefined); else el.pause();
  }, [play, src]);
  if (src) return <video ref={v} className="wt-video" src={src} muted playsInline preload="metadata" controls={controls} onEnded={onEnd} aria-hidden={controls ? undefined : true} tabIndex={-1} />;
  if (step.outside) return (
    <div className="wt-outside">
      <span className="wt-site"><Icon name="globe" size={14} />{step.outside.site}</span>
      <span className="wt-otext">This step happens on {step.outside.site}.</span>
      {controls && <a className="btn sm" href={step.outside.url} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size={13} />Open {new URL(step.outside.url).host}</a>}
    </div>
  );
  return <div className="wt-outside"><span className="wt-otext">Recording coming soon.</span></div>;
}

/** Large view: the recording big with its own controls, zoom 1×–2× (scroll to move around), every step written. */
function Large({ title, steps, have, start, onClose }: { title: string; steps: Step[]; have: Set<string> | null; start: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [z, setZ] = useState(0);
  const [i, setI] = useState(start);
  useEffect(() => { ref.current?.showModal(); }, []);
  const go = (n: number) => setI((n + steps.length) % steps.length);
  const s = steps[i]!;
  const src = srcOf(have, s);
  return (
    <dialog ref={ref} className="wt-big" aria-label={title} onClose={onClose} onCancel={onClose}
      onKeyDown={(e) => { if (e.target instanceof HTMLVideoElement) return; if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1); }}>
      <div className="wt-big-head">
        <b>{title}</b>
        <div className="row gap8 center-y">
          <span className="row gap8 center-y wt-zoomctl">
            <button type="button" className="btn quiet sm icon-only" aria-label="Zoom out" disabled={z === 0} onClick={() => setZ(z - 1)}>−</button>
            <span className="wt-zv">{Math.round(ZOOMS[z]! * 100)}%</span>
            <button type="button" className="btn quiet sm icon-only" aria-label="Zoom in" disabled={z === ZOOMS.length - 1} onClick={() => setZ(z + 1)}>+</button>
          </span>
          <button type="button" className="btn quiet sm icon-only" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="x" /></button>
        </div>
      </div>
      <div className="wt-big-body">
        <div className="wt-stage">
          <div className="wt-scaler" style={{ width: `${ZOOMS[z]! * 100}%` }}><Media key={`${i}-${src}`} step={s} src={src} play={!reduced()} controls onEnd={() => go(i + 1)} /></div>
        </div>
        <ol className="wt-steps">
          {steps.map((x, n) => (
            <li key={n} className={n === i ? 'on' : undefined}>
              <button type="button" aria-current={n === i ? 'step' : undefined} onClick={() => go(n)}>
                <span className="wt-n">{n + 1}</span>
                <span><b>{x.title}</b>{x.text && <span className="wt-x">{x.text}</span>}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="wt-big-foot">
        <button type="button" className="btn quiet sm" onClick={() => go(i - 1)}><Icon name="left" size={14} />Back</button>
        <span className="faint">Step {i + 1} of {steps.length}</span>
        <button type="button" className="btn sm" onClick={() => go(i + 1)}>Next<Icon name="right" size={14} /></button>
      </div>
    </dialog>
  );
}
