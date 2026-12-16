import { useCallback, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { message, post, type Me } from '../api';
import { amount, clock, COST_LABEL, countdown, dayClock, inr, usd, zoneOf, zoneShort } from '../fmt';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, Banner, HexLoad, Spinner, useToast } from '../ui/kit';
import { RestingBee } from '../ui/Bees';
import { useLoad } from './Settings';
import { Logo } from '../ui/Logo';

type Meter = { meter: string; label: string; used: number; limit: number | null; unit: string; pct: number | null; resetsAt: number | null; exact: boolean; source: string; at: number; runsOutAt: number | null };
type Source = { id: string; provider: string; name: string; mono: string; cost: string; fuel: string; label: string; plan: string | null; enabled: boolean; status: string; statusDetail: string | null; monthlyCapUsd: number | null; spentMonthUsd: number; meters: Meter[] };
type Alert = { id: number; entryId: string; meter: string; threshold: number; at: number };
type FuelData = {
  fx: number; paidAllowed: boolean;
  summary: { spentMonthUsd: number; requestsMonth: number; cacheHitRate: number | null; nextReset: { at: number; label: string } | null; highest: { pct: number; label: string } | null };
  sources: Source[]; routing: { id: string; usable: boolean; reason: string | null }[]; alerts: Alert[];
};
type LedgerRow = { id: number; at: number; source: string; model: string; purpose: string; status: string; tokensIn: number; tokensOut: number; costUsd: number | null };

function Gauge({ pct }: { pct: number }) {
  const p = Math.min(100, Math.max(0, pct));
  return (
    <div className={`gauge ${pct >= 80 ? 'hot' : ''}`} role="img" aria-label={`${Math.round(pct)}% used`}>
      <div className="track" />{[25, 50, 75].map((t) => <span key={t} className="tick" style={{ left: `${t}%` }} />)}<span className="tick limit" style={{ left: '80%' }} />
      <div className="fill" style={{ width: `${p}%` }} />
    </div>
  );
}

export function Fuel() {
  const me = useOutletContext<Me>();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const toast = useToast();
  const tz = zoneOf(me);
  const [view, setView] = useState<'mine' | 'team'>('mine');
  const [range, setRange] = useState<'today' | 'week' | 'month'>('month');
  const { data, err, reload } = useLoad<FuelData>('/api/fuel');
  const led = useLoad<{ entries: LedgerRow[] }>(`/api/fuel/ledger?range=${range}&limit=50`);
  const [busy, setBusy] = useState(false);
  useLive(useCallback((t) => { if (t === 'fuel.alert' || t === 'fuel.updated' || t === 'keyring.changed') { reload(); led.reload(); } }, [reload, led.reload])); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = async () => { setBusy(true); try { await post('/api/fuel/refresh'); reload(); led.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); } };
  if (err) return <Banner kind="warn" title="Couldn’t load Fuel">{err}</Banner>;
  if (!data) return <HexLoad label="Reading your meters…" />;

  const rows = data.sources.flatMap((s) => (s.meters.length ? s.meters.map((m) => ({ s, m })) : [{ s, m: null as Meter | null }]));
  const lastRead = Math.max(0, ...data.sources.flatMap((s) => s.meters.map((m) => m.at)));
  const names = new Map(data.sources.map((s) => [s.id, `${s.name} · ${s.label}`]));
  const s = data.summary;

  return (
    <>
      <div className="head fuel-head">
        <div className="hello">
          <p className="eyebrow">Your AI · {data.sources.length} source{data.sources.length === 1 ? '' : 's'}{lastRead ? ` · read ${ago(lastRead)}` : ''}</p>
          <h1 className="h1">Fuel</h1>
          <p className="lede">Every limit in one gauge. Plans you already pay for come first. Paid keys only run when allowed, and stop at the cap you set. Numbers marked ~ are Hive’s own count.</p>
        </div>
        <div className="actions">
          {admin && <div className="seg" role="radiogroup" aria-label="Whose fuel"><button role="radio" aria-checked={view === 'mine'} className={view === 'mine' ? 'on' : ''} onClick={() => setView('mine')}>Mine</button><button role="radio" aria-checked={view === 'team'} className={view === 'team' ? 'on' : ''} onClick={() => setView('team')}>Team</button></div>}
          <button className="btn ghost" disabled={busy} onClick={() => void refresh()}>{busy ? <Spinner /> : <Icon name="refresh" />}Refresh</button>
          <Link className="btn ghost" to="/keyring"><Icon name="plus" />Add source</Link>
        </div>
      </div>

      {view === 'team' ? <Team tz={tz} /> : (
        <>
          <div className="sum">
            <div className="card pad"><span className="k">Spent this month</span><span className="v">{inr(s.spentMonthUsd, data.fx)} <em>{usd(s.spentMonthUsd)}</em></span><span className="s">{data.paidAllowed ? `${s.requestsMonth} requests · ~₹${data.fx} per US$` : `₹0 guard on · ${s.requestsMonth} requests this month`}</span></div>
            <div className="card pad"><span className="k">Next reset</span><span className="v">{s.nextReset ? countdown(s.nextReset.at - Date.now()) : '—'}</span><span className="s">{s.nextReset ? `${s.nextReset.label} at ${dayClock(s.nextReset.at, tz)}` : 'No meter has a reset yet'}</span></div>
            <div className="card pad"><span className="k" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{s.highest && s.highest.pct >= 80 && <St kind="warn" />}{s.highest && s.highest.pct >= 80 ? 'Running low' : 'Highest use'}</span><span className="v">{s.highest ? `${Math.round(s.highest.pct)}%` : '—'}</span><span className="s">{s.highest?.label ?? 'No limits read yet'}</span></div>
          </div>

          {data.alerts.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Banner kind="warn" title={`${data.alerts.length} fuel alert${data.alerts.length > 1 ? 's' : ''}`} action={<button className="btn ghost sm" onClick={async () => { await post('/api/fuel/alerts/read'); reload(); }}>Mark read</button>}>
                {data.alerts.slice(0, 3).map((a) => `${names.get(a.entryId) ?? 'A source'} passed ${a.threshold}%`).join(' · ')}
              </Banner>
            </div>
          )}

          <div className="sec"><h2 className="h2">Sources</h2><Link to="/keyring">Manage in Your AIs<Icon name="arrow" /></Link></div>
          {rows.length === 0 ? (
            <section className="card pad empty-ring"><RestingBee /><b>No sources yet</b><p className="faint">Add a membership or connect OpenRouter to see your limits here.</p><Link className="btn primary" to="/keyring"><Icon name="plus" />Add source</Link></section>
          ) : (
            <div className="list sources">
              {rows.map(({ s: src, m }) => (
                <div className={`src${src.enabled ? '' : ' off'}`} key={`${src.id}:${m?.meter ?? 'none'}`}>
                  <div className="who"><Logo of={[src.provider, src.name]} size={32} /><div style={{ minWidth: 0 }}><b>{src.name} · {src.label}</b><small>{m ? `${m.label}${m.exact ? '' : ' (~)'}` : src.statusDetail ?? (src.status === 'waiting' ? 'Waiting for your Bridge' : 'No reading yet')}</small></div></div>
                  {m?.pct != null ? <Gauge pct={m.pct} /> : <div className="gauge-text faint">{m ? `${m.exact ? '' : '~'}${amount(m.used, m.limit, m.unit)} · no limit set` : '—'}</div>}
                  <span className={`pct ${m?.pct != null && m.pct >= 80 ? 'hot' : ''}`}>{m?.pct != null ? `${m.exact ? '' : '~'}${Math.round(m.pct)}%` : ''}</span>
                  <div className="when">{m ? `${m.exact ? '' : '~'}${amount(m.used, m.limit, m.unit)}` : COST_LABEL[src.cost]}
                    <small>{m?.runsOutAt ? <span className="warn-text">Runs out ~{dayClock(m.runsOutAt, tz)}</span> : m?.resetsAt ? (m.resetsAt <= Date.now() ? `reset at ${dayClock(m.resetsAt, tz)} · refresh to read` : `resets ${dayClock(m.resetsAt, tz)} · in ${countdown(m.resetsAt - Date.now())}`) : m ? 'no reset' : ''}</small></div>
                  <div className="cost"><b>{src.cost === 'subscription' ? 'Plan' : src.spentMonthUsd ? usd(src.spentMonthUsd) : '$0'}</b><small>{src.monthlyCapUsd ? `cap ${usd(src.monthlyCapUsd)}` : src.cost === 'subscription' ? 'No extra cost' : COST_LABEL[src.cost]}</small></div>
                </div>
              ))}
            </div>
          )}

          <div className="duo" style={{ marginTop: 16 }}>
            <Resets data={data} tz={tz} />
            <section className="card pad">
              <div className="card-h"><h2 className="h2">Routing order</h2><Link to="/keyring" className="faint" style={{ fontSize: 12 }}>Reorder</Link></div>
              {data.routing.length === 0 ? <p className="faint">Nothing yet.</p> : (
                <ol className="route">
                  {data.routing.map((r, i) => (
                    <li key={r.id} className={r.usable ? '' : 'skip'}><span className="n">{i + 1}</span><div><b>{names.get(r.id)}</b><small>{r.usable ? 'Ready' : r.reason}</small></div><St kind={r.usable ? 'done' : 'warn'} /></li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <section className="card pad" style={{ marginTop: 16 }}>
            <div className="card-h"><h2 className="h2">Ledger</h2>
              <div className="row gap8 center-y">
                <div className="seg" role="radiogroup" aria-label="Range">{(['today', 'week', 'month'] as const).map((r) => <button key={r} role="radio" aria-checked={range === r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>{r === 'today' ? 'Today' : r === 'week' ? '7 days' : 'Month'}</button>)}</div>
                <a className="btn quiet sm" href={`/api/fuel/ledger?range=${range}&format=csv`}><Icon name="download" />CSV</a>
              </div>
            </div>
            {!led.data ? <HexLoad label="Loading ledger…" /> : led.data.entries.length === 0 ? <p className="faint" style={{ margin: 0 }}>No requests in this range. Use <b>Try</b> on a source in Your AIs to send one.</p> : (
              <div className="ledger-wrap" tabIndex={0} role="region" aria-label="Ledger"><table className="ledger">
                <thead><tr><th>Time ({zoneShort(tz)})</th><th>Source</th><th>Model</th><th>Status</th><th className="r">Tokens</th><th className="r">Cost</th></tr></thead>
                <tbody>{led.data.entries.map((r) => (
                  <tr key={r.id}><td className="mono">{dayClock(r.at, tz)}</td><td>{r.source}</td><td className="mono trunc">{r.model}</td>
                    <td>{r.status === 'ok' ? <span className="faint">{r.purpose}</span> : <span className="chip warn">{r.status.replace('_', ' ')}</span>}</td>
                    <td className="r mono">{r.tokensIn + r.tokensOut ? `${r.tokensIn}→${r.tokensOut}` : '—'}</td><td className="r mono">{r.costUsd != null ? usd(r.costUsd) : '—'}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        </>
      )}
    </>
  );
}

/** Today's resets on a 24-hour ruler in your time zone. */
function Resets({ data, tz }: { data: FuelData; tz: string }) {
  const parts = (ms: number) => { const [h, m] = clock(ms, tz).split(':').map(Number); return (h! + m! / 60) / 24; };
  const dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(ms);
  const today = dayOf(Date.now()), nowX = parts(Date.now());
  const seen = new Set<string>();
  const evs = data.sources.flatMap((s) => s.meters.filter((m) => m.resetsAt && m.resetsAt > Date.now() && dayOf(m.resetsAt) === today).map((m) => ({ x: parts(m.resetsAt!), label: s.name, at: clock(m.resetsAt!, tz) })))
    .filter((e) => { const k = `${e.label}@${e.at}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.x - b.x).slice(0, 5);
  return (
    <section className="card pad">
      <div className="card-h"><h2 className="h2">Resets today</h2><span className="faint" style={{ fontSize: 12 }}>{zoneShort(tz)}</span></div>
      <div className="timeline" role="img" aria-label={evs.length ? `Resets today: ${evs.map((e) => `${e.label} at ${e.at}`).join(', ')}` : 'No resets left today'}>
        <div className="past" style={{ width: `${nowX * 100}%` }} /><div className="axis" />
        {Array.from({ length: 25 }, (_, i) => <span key={i} className={`hr ${i % 6 === 0 ? 'm' : ''}`} style={{ left: `${(i / 24) * 100}%` }}>{i % 6 === 0 ? <em>{String(i).padStart(2, '0')}</em> : null}</span>)}
        {evs.map((e, i) => <span key={i} className={`ev ${e.x > 0.7 ? 'l' : ''}`} style={{ left: `${e.x * 100}%`, height: 40 + (i % 3) * 22 }}><b>{e.label}<small>{e.at}</small></b></span>)}
        <span className="now" data-label={`now ${clock(Date.now(), tz)}`} style={{ left: `${nowX * 100}%` }} />
      </div>
      {evs.length === 0 && <p className="faint" style={{ margin: '8px 0 0', fontSize: 13 }}>No more resets today.</p>}
    </section>
  );
}

type TeamData = { people: { id: string; displayName: string; username: string; spentMonthUsd: number; sources: { id: string; name: string; label: string; status: string; enabled: boolean; meters: { label: string; pct: number | null; resetsAt: number | null; exact: boolean }[] }[] }[] };
function Team({ tz }: { tz: string }) {
  const { data } = useLoad<TeamData>('/api/admin/fuel');
  if (!data) return <HexLoad label="Loading team fuel…" />;
  return (
    <section className="card" style={{ marginTop: 24, padding: 0 }}>
      <table className="tbl">
        <thead><tr><th>Person</th><th>Source</th><th>Highest meter</th><th>Resets</th><th className="r">Spent this month</th></tr></thead>
        <tbody>{data.people.flatMap((p) => (p.sources.length ? p.sources : [null]).map((s, i) => {
          const top = s?.meters.filter((m) => m.pct != null).sort((a, b) => b.pct! - a.pct!)[0];
          return (
            <tr key={`${p.id}:${s?.id ?? 'none'}`}>
              <td>{i === 0 ? <b>{p.displayName}</b> : null}</td>
              <td>{s ? `${s.name} · ${s.label}` : <span className="faint">No sources</span>}</td>
              <td>{top ? <div className="row gap8 center-y"><div style={{ width: 120 }}><Gauge pct={top.pct!} /></div><span className="mono">{top.exact ? '' : '~'}{Math.round(top.pct!)}%</span><small className="faint">{top.label}</small></div> : <span className="faint">{s?.status === 'waiting' ? 'Waiting for Bridge' : '—'}</span>}</td>
              <td className="faint">{top?.resetsAt ? dayClock(top.resetsAt, tz) : '—'}</td>
              <td className="r mono">{i === 0 ? usd(p.spentMonthUsd) : ''}</td>
            </tr>
          );
        }))}</tbody>
      </table>
    </section>
  );
}
