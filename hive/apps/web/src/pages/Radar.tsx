import { useState } from 'react';
import { Link } from 'react-router';
import { post } from '../api';
import { useRadar, type RadarSource } from '../chat/Tricks';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { HexLoad, Spinner, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';

const until = (ms: number) => {
  const d = ms - Date.now();
  if (d <= 0) return 'now';
  if (d < 3600_000) return `in ${Math.max(1, Math.round(d / 60_000))} min`;
  if (d < 86400_000) return `in ${Math.round(d / 3600_000)} h`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const amount = (n: number, unit: string) => unit === 'usd' ? `$${n.toFixed(2)}` : unit === 'percent' ? `${Math.round(n)}%` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString();

/** The free-limit radar: every AI Auto can use, in the order it tries them, and how much each has left today. */
export function Radar() {
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const r = useRadar(tick);
  const refresh = async () => {
    setBusy(true);
    try { await post('/api/fuel/refresh'); setTick((x) => x + 1); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); } finally { setBusy(false); }
  };
  const next = r?.sources.find((s) => s.id === r.next);
  const out = r?.sources.filter((s) => s.left === 0).length ?? 0;
  return (
    <>
      <div className="page-h">
        <div><h1>Free-limit radar</h1><p className="lede">Every AI the chat can use, in the order Auto tries them. When one runs out, Auto moves to the next and tells you.</p></div>
        <button className="btn ghost sm" onClick={() => void refresh()} disabled={busy}>{busy ? <Spinner /> : <Icon name="refresh" size={14} />}Read limits now</button>
      </div>
      {!r ? <HexLoad label="Reading your limits…" /> : (
        <>
          <section className="radar-sum">
            <div className="card pad"><span className="l">Answers next</span><div className="big unset radar-name">{next ? next.name.split(' · ')[0] : 'Nobody'}</div><small className="faint">{next ? (next.left == null ? 'No limit reading yet' : `${next.meter?.exact ? '' : '~'}${next.left}% left`) : 'Every AI is out right now'}</small></div>
            <div className="card pad"><span className="l">AIs ready</span><div className="big num">{r.sources.length - out}<small> of {r.sources.length}</small></div><small className="faint">{out ? `${out} resting until their limit refills` : 'All of them have room'}</small></div>
            <div className="card pad"><span className="l">Chats today</span><div className="big num">{r.sources.reduce((n, s) => n + (s.today?.requests ?? 0), 0)}</div><small className="faint">Requests through your own keys. The free house AI isn’t counted.</small></div>
          </section>
          {r.sources.every((s) => s.house) && (
            <section className="card pad empty-ring"><RestingBee size={80} /><b>Only the free house AI is answering</b><p className="faint">Connect a free key (Groq and Gemini take a minute) and it shows up here with its limits.</p><Link className="btn primary" to="/keyring"><Icon name="plus" />Connect an AI</Link></section>
          )}
          <ol className="radar-list">{r.sources.map((s) => <Row key={s.id} s={s} next={s.id === r.next} />)}</ol>
          <p className="faint radar-foot">Numbers come from each provider’s own limit headers or API. A “~” means Hive counted them itself. <Link to="/fuel">Full Fuel page</Link></p>
        </>
      )}
    </>
  );
}

function Row({ s, next }: { s: RadarSource; next: boolean }) {
  const left = s.left, m = s.meter;
  return (
    <li className={`radar-row${next ? ' next' : ''}${left === 0 ? ' out' : ''}`}>
      <span className="rr-order">{s.order + 1}</span>
      <div className="rr-who">
        <Logo of={s.house ? 'house' : [s.model, s.name]} badge={s.house ? null : s.name} size={28} />
        <span><b>{s.name}</b>
        <small className="faint mono">{s.model}{s.free ? '' : ' · paid'}</small></span>
      </div>
      <div className="rr-gauge">
        {left == null
          ? <span className="faint">{s.house ? 'Shared free AI, no limit shown' : 'No reading yet'}</span>
          : <><div className={`meter${left <= 15 ? ' hot' : ''}`} role="meter" aria-label={`${s.name} free limit left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={left}><i style={{ width: `${left}%` }} /></div>
            <small className="faint">{m?.exact ? '' : '~'}{left}% left{m ? ` · ${amount(m.used, m.unit)}${m.limit ? ` of ${amount(m.limit, m.unit)}` : ''} ${m.label.toLowerCase()}` : ''}</small></>}
      </div>
      <div className="rr-when">
        {left === 0 && m?.resetsAt ? <b>Refills {until(m.resetsAt)}</b> : m?.runsOutAt ? <span className="warn-text">Runs out ~{until(m.runsOutAt)}</span> : m?.resetsAt ? <span className="faint">Refills {until(m.resetsAt)}</span> : <span className="faint">—</span>}
        {s.today && <small className="faint">{s.today.requests} today{s.today.failed ? ` · ${s.today.failed} failed` : ''}</small>}
      </div>
      {next && <span className="chip ok rr-next">Next</span>}
    </li>
  );
}
