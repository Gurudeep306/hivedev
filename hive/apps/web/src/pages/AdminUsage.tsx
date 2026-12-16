import { useState } from 'react';
import { Icon, St } from '../ui/icons';
import { ago, HexLoad } from '../ui/kit';
import { useLoad } from './Settings';

/*
 * Admin → People & usage. Counts only: who uses Hive, how often, on which AIs and how often it fails.
 * It never shows what anyone asked or got back. One colour for requests (honey); copper marks failures,
 * always with a label. Every chart has a table view.
 */

type Day = { day: number; requests: number; errors: number };
type Ai = { id: string; name: string; requests: number; errors: number; costUsd: number };
type Person = { id: string; username: string; displayName: string; role: string; lastSeenAt: number | null; disabledAt: number | null; ais: number; bridges: number; requests: number; errors: number };
export type Attn = { level: 'high' | 'mid' | 'low'; title: string; body: string; section: string };
export type Usage = { days: number; total: number; errors: number; active: number; perDay: Day[]; byAi: Ai[]; byPerson: { id: string; name: string; requests: number; errors: number }[]; people: Person[]; attention: Attn[] };

const n = (v: number) => v.toLocaleString('en-IN');
const rate = (e: number, r: number) => (r ? `${Math.round((e / r) * 100)}%` : '—');
const date = (ms: number, long = false) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}), timeZone: 'UTC' });
/** A round top for the axis: 1, 2 or 5 times a power of ten. */
const nice = (v: number) => { if (v <= 4) return 4; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= v)!; };

/** The few things an admin should look at, under the status strip. Hidden when all is well. */
export function Attention({ go }: { go: (id: string) => void }) {
  const u = useLoad<Usage>('/api/admin/usage');
  const list = u.data?.attention ?? [];
  if (!list.length) return null;
  return (
    <section className="us-attn" aria-label="Needs attention">
      <h2><Icon name="info" size={16} />Needs attention <span className="faint">{list.length}</span></h2>
      <ul>
        {list.slice(0, 6).map((a, i) => (
          <li key={i} className={a.level}>
            <St kind={a.level === 'low' ? 'need' : 'warn'} />
            <div><b>{a.title}</b><small>{a.body}</small></div>
            <button className="btn quiet sm" onClick={() => go(a.section)}>Open<Icon name="arrow" size={14} /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Daily({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = nice(Math.max(...days.map((d) => d.requests)));
  const h = hover === null ? null : days[hover]!;
  const every = Math.ceil(days.length / 6);
  return (
    <div className="us-chart" onMouseLeave={() => setHover(null)}>
      <div className="us-grid" aria-hidden="true">{[top, top / 2, 0].map((v) => <span key={v}><i className="num">{n(v)}</i></span>)}</div>
      <div className="us-cols" role="list" aria-label={`Requests per day over ${days.length} days, failures marked`}>
        {days.map((d, i) => {
          const ok = d.requests - d.errors;
          return (
            <div key={d.day} role="listitem" className={`us-col${hover === i ? ' on' : ''}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
              aria-label={`${date(d.day, true)}: ${d.requests} requests, ${d.errors} failed`}>
              <span className="stack" style={{ height: `${(d.requests / top) * 100}%` }}>
                {d.errors > 0 && <span className="bad" style={{ flexGrow: d.errors }} />}
                {ok > 0 && <span className="ok" style={{ flexGrow: ok }} />}
              </span>
            </div>
          );
        })}
      </div>
      <div className="us-x" aria-hidden="true">{days.map((d, i) => <span key={d.day}>{i % every === 0 || i === days.length - 1 ? date(d.day) : ''}</span>)}</div>
      {h && (
        <div className="us-tip" role="status" style={{ left: `${((hover! + 0.5) / days.length) * 100}%` }}>
          <b>{date(h.day, true)}</b>
          <span><i className="ok" />{n(h.requests - h.errors)} worked</span>
          <span><i className="bad" />{n(h.errors)} failed</span>
        </div>
      )}
    </div>
  );
}

function Bars({ rows }: { rows: { key: string; name: string; requests: number; errors: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.requests));
  return (
    <ul className="us-bars">
      {rows.map((r) => (
        <li key={r.key} title={`${r.name}: ${n(r.requests)} requests, ${n(r.errors)} failed`}>
          <span className="nm">{r.name}</span>
          <span className="track"><span style={{ width: `${(r.requests / top) * 100}%` }} /></span>
          <span className="num">{n(r.requests)}{r.errors > 0 && <small className="bad-t"> · {n(r.errors)} failed</small>}</span>
        </li>
      ))}
    </ul>
  );
}

export function UsageSection() {
  const u = useLoad<Usage>('/api/admin/usage');
  const [table, setTable] = useState(false);
  const d = u.data;
  if (!d) return <HexLoad label="Counting requests…" rows={3} />;
  const busiest = d.byAi[0];
  return (
    <div className="vstack us">
      <div className="us-stats">
        <div><span className="l">Requests</span><b className="num">{n(d.total)}</b><small>last {d.days} days</small></div>
        <div><span className="l">Failed</span><b className={`num${d.total && d.errors / d.total > 0.1 ? ' bad-t' : ''}`}>{rate(d.errors, d.total)}</b><small>{n(d.errors)} requests</small></div>
        <div><span className="l">Active people</span><b className="num">{d.active}</b><small>of {d.people.length}</small></div>
        <div><span className="l">Most used AI</span><b>{busiest?.name ?? '—'}</b><small>{busiest ? `${n(busiest.requests)} requests` : 'nothing yet'}</small></div>
      </div>

      <section className="card pad">
        <div className="sec-h">
          <h2>Requests per day</h2>
          <div className="us-key"><span><i className="ok" />Worked</span><span><i className="bad" />Failed</span>
            <button className="btn quiet sm" aria-pressed={table} onClick={() => setTable(!table)}><Icon name={table ? 'chart' : 'cards'} size={14} />{table ? 'Chart' : 'Table'}</button></div>
        </div>
        {d.total === 0 ? <p className="faint">No requests in the last {d.days} days yet.</p> : table ? (
          <div className="us-scroll"><table className="tbl">
            <thead><tr><th>Day</th><th className="r">Requests</th><th className="r">Failed</th></tr></thead>
            <tbody>{[...d.perDay].reverse().map((x) => <tr key={x.day}><td>{date(x.day, true)}</td><td className="num r">{n(x.requests)}</td><td className="num r">{n(x.errors)}</td></tr>)}</tbody>
          </table></div>
        ) : <Daily days={d.perDay} />}
      </section>

      {d.total > 0 && (
        <div className="us-two">
          <section className="card pad"><div className="sec-h"><h2>By AI</h2></div><Bars rows={d.byAi.map((a) => ({ key: a.id, ...a }))} /></section>
          <section className="card pad"><div className="sec-h"><h2>By person</h2></div><Bars rows={d.byPerson.map((p) => ({ key: p.id, ...p }))} /></section>
        </div>
      )}

      <section className="card">
        <div className="sec-h pad-x"><h2>Everyone</h2><small className="faint">Counts only. Nobody’s chats are shown here.</small></div>
        <div className="us-scroll"><table className="tbl">
          <thead><tr><th>Person</th><th>Last seen</th><th className="r">AIs</th><th className="r">Bridges</th><th className="r">Requests</th><th className="r">Failed</th></tr></thead>
          <tbody>{d.people.map((p) => (
            <tr key={p.id} className={p.disabledAt ? 'off' : ''}>
              <td><b>{p.displayName}</b><small className="faint"> @{p.username} · {p.role}</small></td>
              <td className="faint">{p.disabledAt ? 'Disabled' : ago(p.lastSeenAt)}</td>
              <td className="num r">{p.ais}</td>
              <td className="num r">{p.bridges}</td>
              <td className="num r">{n(p.requests)}</td>
              <td className={`num r${p.requests && p.errors / p.requests >= 0.25 ? ' bad-t' : ''}`}>{p.requests ? `${n(p.errors)} · ${rate(p.errors, p.requests)}` : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
    </div>
  );
}
