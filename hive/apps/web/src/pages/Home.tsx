import { BusyBees, HexSteps, HoneyLight } from '../ui/Bees';
import { useCallback } from 'react';
import { Link, useOutletContext } from 'react-router';
import type { Me } from '../api';
import { useLive } from '../live';
import { Icon, St } from '../ui/icons';
import { ago, HexLoad, CountUp, When } from '../ui/kit';
import { ScoutBox } from '../ui/Scout';
import { AdminCard, GetStarted, type SetupState } from '../ui/GetStarted';
import { InboxCard, type InboxItem } from './Inbox';
import { STAGES, STATE_TEXT, stateSt } from './Runs';
import { useLoad } from './Settings';

type R = { id: string; title: string; projectId: string; stage: string; state: string; note: string | null; prNumber: number | null; startedAt: number; endedAt: number | null; turns: number };
type HomeData = { needs: InboxItem[]; notes: number; live: R[]; ended: R[]; decisions: { projectId: string; number: number; title: string; runId: string | null; at: number }[]; projects: { id: string; name: string }[]; setup: SetupState };

/** Home: the morning edition. What needs you first, then what's running, then what happened since yesterday. */
export function Home() {
  const me = useOutletContext<Me>();
  const { data, reload } = useLoad<HomeData>('/api/home');
  useLive(useCallback((t) => { if (t.startsWith('inbox.') || (t.startsWith('run.') && t !== 'run.event')) reload(); }, [reload]));
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const steps: { done: boolean; title: string; body: string; to: string; cta: string; show: boolean }[] = [
    { done: me.passkeys > 0, title: 'Add a passkey', body: 'Sign in with your fingerprint or face. Nothing to leak.', to: '/settings/security', cta: 'Add passkey', show: true },
    { done: me.recoveryCodesLeft >= 5, title: 'Keep recovery codes', body: `${me.recoveryCodesLeft} of 10 left. Make new ones if you used some.`, to: '/settings/security', cta: 'Open settings', show: true },
  ];
  const ready = steps.filter((s) => s.show && !s.done);
  const pname = (id: string) => data?.projects.find((p) => p.id === id)?.name ?? '';
  const merged = data?.ended.filter((r) => r.state === 'done') ?? [];
  const lede = !data ? '' : [
    data.needs.length ? `${data.needs.length} thing${data.needs.length === 1 ? '' : 's'} need${data.needs.length === 1 ? 's' : ''} you` : 'Nothing needs you',
    data.live.length ? `${data.live.length} run${data.live.length === 1 ? '' : 's'} going` : '',
    merged.length ? `${merged.length} finished since yesterday` : '',
  ].filter(Boolean).join(' · ') + '.';

  return (
    <>
      <section className="home-hero card" aria-label="Today">
        <HoneyLight className="hh-comb" W={640} H={260} r={16} cx={500} cy={120} sx={220} sy={120} fly={2} beeSize={1.3} />
        <div className="hh-text">
          <span className="hh-date">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <h1>{greet}, <span>{me.user.displayName.split(' ')[0]}</span></h1>
          <p className="lede">{lede || '\u00a0'}</p>
          {me.user.role !== 'viewer' && <Link className="btn quiet sm" to="/work/new"><Icon name="plus" />Write a Work Order yourself</Link>}
        </div>
        {data && (
          <div className="hh-stats">
            <Link to="/inbox" className={data.needs.length ? 'need' : undefined}><b><CountUp value={data.needs.length} /></b><span>Need you</span></Link>
            <Link to="/runs" className={data.live.length ? 'live' : undefined}><b>{data.live.length ? <><CountUp value={data.live.length} /><BusyBees size={20} /></> : 0}</b><span>In progress</span></Link>
            <Link to="/runs"><b><CountUp value={merged.length} /></b><span>Finished today</span></Link>
            <Link to="/bridges" className={data.setup.bridgeOnline ? 'ok' : undefined}><b><i className={`hh-dot${data.setup.bridgeOnline ? ' on' : ''}`} />{data.setup.bridgeOnline ? 'Online' : data.setup.bridge ? 'Offline' : 'Not paired'}</b><span>Your laptop</span></Link>
          </div>
        )}
      </section>
      {!data ? <HexLoad label="Reading the morning edition…" /> : (
        <div className="vstack">
          {me.user.role !== 'viewer' && <GetStarted me={me} s={data.setup} onChange={reload} />}
          <ScoutBox canAsk={me.user.role !== 'viewer'} />
          {data.needs.length > 0 && (
            <section className="card pad" aria-label="Needs you">
              <div className="sec-h"><h2>Needs you</h2><Link className="faint" to="/inbox">Inbox{data.notes ? ` · ${data.notes} note${data.notes === 1 ? '' : 's'}` : ''} →</Link></div>
              <div className="vstack" style={{ gap: 8 }}>{data.needs.map((it) => <InboxCard key={it.id} item={it} onDone={reload} />)}</div>
            </section>
          )}
          {data.live.length > 0 && (
            <section className="card pad" aria-label="Running">
              <div className="sec-h"><h2>Running now</h2><Link className="faint" to="/runs">All runs →</Link></div>
              <ul className="checklist row-links">{data.live.map((r) => (
                <li key={r.id}><span className="tick">{r.state === 'running' ? <BusyBees size={18} /> : <St kind={stateSt(r.state)} />}</span>
                  <div><b><Link to={`/runs/${r.id}`}>{r.title}</Link></b><small className="run-sub"><HexSteps at={STAGES.findIndex(([k]) => k === r.stage)} state={r.state} />{pname(r.projectId)} · {STAGES.find(([k]) => k === r.stage)?.[1]} · {STATE_TEXT[r.state]}{r.note ? ` — ${r.note}` : ''}</small></div>
                  {r.stage === 'merge' && r.prNumber != null && <Link className="btn ghost sm" to={`/review/${r.id}`}>Review<Icon name="arrow" /></Link>}
                </li>))}
              </ul>
            </section>
          )}
          <section className="card pad" aria-label="Since yesterday">
            <div className="sec-h"><h2>Since yesterday</h2></div>
            {data.ended.length === 0 && data.decisions.length === 0 ? <p className="faint" style={{ margin: 0 }}>Quiet. No runs ended in the last 24 hours.</p> : (
              <ul className="checklist row-links">
                {data.ended.map((r) => (
                  <li key={r.id}><span className="tick">{r.state === 'running' ? <BusyBees size={18} /> : <St kind={stateSt(r.state)} />}</span>
                    <div><b><Link to={`/runs/${r.id}`}>{r.title}</Link></b><small>{pname(r.projectId)} · {STATE_TEXT[r.state]} <When ms={r.endedAt} />{r.note ? ` — ${r.note}` : ''}</small></div></li>
                ))}
                {data.decisions.map((d) => (
                  <li key={`${d.projectId}-${d.number}`}><span className="tick"><Icon name="info" /></span>
                    <div><b>D-{d.number} {d.title}</b><small>Decision in {pname(d.projectId)} · <When ms={d.at} /></small></div>
                    <Link className="btn quiet sm" to={`/projects/${d.projectId}?tab=decisions`}>Open</Link></li>
                ))}
              </ul>
            )}
          </section>
          {admin && <AdminCard me={me} />}
          {ready.length > 0 && (
            <section className="card pad">
              <div className="sec-h"><h2>Keep your account safe</h2></div>
              <ul className="checklist">
                {ready.map((s) => (
                  <li key={s.title}><span className="tick"><St kind="need" /></span><div><b>{s.title}</b><small>{s.body}</small></div>
                    <Link className="btn ghost sm" to={s.to}>{s.cta}<Icon name="arrow" /></Link></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
