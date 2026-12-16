import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useLive } from '../live';
import { del, message, post } from '../api';
import { Icon, St } from '../ui/icons';
import { Banner, Spinner, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';
import { Walkthrough } from '../ui/Walkthrough';
import { boxSteps } from '../guides/guides';

type Box = { name: string; webUrl: string; state: string; bridgeId: string | null; online: boolean; createdAt: number; lastUsedAt: string | null };
type BoxInfo = { available: boolean; github: { login: string; connectedAt: number } | null; box: Box | null; error?: string; machine: { cores: number; idleMinutes: number } };

/** GitHub's Codespace states, in plain words. */
const STATE: Record<string, { text: string; st: 'done' | 'live' | 'need' | 'warn' | 'fail' }> = {
  Available: { text: 'Running', st: 'done' }, Starting: { text: 'Starting…', st: 'live' }, Provisioning: { text: 'Being made…', st: 'live' },
  Queued: { text: 'Waiting for GitHub…', st: 'live' }, Created: { text: 'Being made…', st: 'live' }, Rebuilding: { text: 'Rebuilding…', st: 'live' },
  Awaiting: { text: 'Waiting for GitHub…', st: 'live' }, Updating: { text: 'Updating…', st: 'live' },
  Shutdown: { text: 'Asleep', st: 'need' }, ShuttingDown: { text: 'Going to sleep…', st: 'live' },
  Failed: { text: 'GitHub couldn’t start it', st: 'fail' }, Unavailable: { text: 'Unavailable on GitHub', st: 'warn' },
};
const BUSY = new Set(['Starting', 'Provisioning', 'Queued', 'Created', 'Rebuilding', 'Awaiting', 'Updating', 'ShuttingDown']);

/**
 * Your hidden cloud box: a GitHub Codespace in your own GitHub account that runs your Bridge and your plan programs,
 * so your plan accounts answer with your laptop off. Hive wakes it when a chat needs it.
 */
export function CloudBox({ canAdd, isAdmin }: { canAdd: boolean; isAdmin: boolean }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const d = useLoad<BoxInfo>('/api/box');
  const [busy, setBusy] = useState<string>();
  useLive(useCallback((t: string) => { if (t === 'bridge.paired' || t === 'bridge.online' || t === 'bridge.offline' || t === 'bridge.removed') d.reload(); }, [d.reload])); // eslint-disable-line react-hooks/exhaustive-deps

  // While GitHub is making or starting the box, look again every 10 seconds.
  const state = d.data?.box?.state;
  useEffect(() => {
    if (!state || !BUSY.has(state)) return;
    const id = setInterval(() => d.reload(), 10_000);
    return () => clearInterval(id);
  }, [state, d.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = params.get('box');
  const clearBack = () => { params.delete('box'); setParams(params, { replace: true }); };

  const act = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { const r = await fn() as { note?: string } | undefined; if (done) toast({ kind: 'done', title: done, body: r?.note }); d.reload(); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const connect = () => act('connect', async () => { const r = await post<{ url: string }>('/api/box/github'); window.location.assign(r.url); });
  const remove = () => {
    if (!confirm('Delete your cloud box? It is deleted on GitHub, with every plan sign-in on it.')) return;
    void act('delete', () => del('/api/box'), 'Cloud box deleted');
  };

  if (!d.data) return null;
  const { available, github, box, error, machine } = d.data;
  const s = box ? STATE[box.state] ?? { text: box.state, st: 'warn' as const } : null;
  const paired = !!box?.bridgeId;

  return (
    <section className="card pad cloud-box" aria-labelledby="box-h">
      <div className="row between center-y wrap gap8">
        <h2 id="box-h" className="h2"><Icon name="cloud" />Cloud box</h2>
        {box && s && <span className={`chip${s.st === 'done' ? ' ok' : ''}`}><St kind={s.st} />{s.text}</span>}
      </div>
      <p className="faint" style={{ margin: '4px 0 0' }}>Keeps your plan accounts working with your laptop off. A free GitHub Codespace in your own GitHub account runs them, and sleeps when idle.</p>

      {back === 'connected' && github && <Banner kind="info" title={`GitHub connected as ${github.login}`} action={<button className="btn quiet sm" onClick={clearBack}>OK</button>}>Now make your cloud box.</Banner>}
      {back === 'declined' && <Banner kind="warn" title="GitHub wasn’t connected" action={<button className="btn quiet sm" onClick={clearBack}>OK</button>}>You can try again any time.</Banner>}
      {error && <Banner kind="warn" title="GitHub didn’t answer">{error}</Banner>}

      {!available ? (
        <p className="faint box-note">{isAdmin ? <>Turn cloud boxes on once for everyone in <Link to="/admin#github">Admin panel → GitHub</Link>.</> : 'Not turned on for this Hive yet. Ask an admin.'}</p>
      ) : !github ? (
        <>
          <div className="learn">
          <ol className="plan-how">
            <li><b>Connect GitHub.</b><span className="faint">Hive asks only for Codespaces access. Your box sits in your own account and uses your free quota.</span></li>
            <li><b>Make the box.</b><span className="faint">One click. It installs Claude Code and Codex and pairs itself with Hive. Takes about 3 minutes.</span></li>
            <li><b>Sign in to your plans here.</b><span className="faint">Add accounts below, pick the cloud box, and sign in on each company’s own page.</span></li>
          </ol>
          <Walkthrough title="Make your cloud box" steps={boxSteps()} />
          </div>
          {canAdd && <div className="row gap8 box-go"><button className="btn primary sm" disabled={busy === 'connect'} onClick={() => void connect()}>{busy === 'connect' ? <Spinner /> : <Icon name="github" />}Connect GitHub</button></div>}
        </>
      ) : !box ? (
        <>
          <dl className="kv box-facts">
            <dt>GitHub</dt><dd>{github.login}</dd>
            <dt>Size</dt><dd>{machine.cores} cores · sleeps after {machine.idleMinutes} idle minutes</dd>
            <dt>Cost</dt><dd>₹0 inside GitHub’s free quota (~60 hours a month at this size). At GitHub’s default $0 limit it just stops.</dd>
          </dl>
          <div className="row gap8 wrap box-go">
            {canAdd && <button className="btn primary sm" disabled={busy === 'create'} onClick={() => void act('create', () => post('/api/box'), 'Making your cloud box: about 3 minutes')}>{busy === 'create' ? <Spinner /> : <Icon name="plus" />}Make my cloud box</button>}
            <button className="btn quiet sm" disabled={busy === 'gh'} onClick={() => void act('gh', () => del('/api/box/github'), 'GitHub disconnected')}>Disconnect GitHub</button>
          </div>
        </>
      ) : (
        <>
          <dl className="kv box-facts">
            <dt>Hive Bridge</dt>
            <dd className="state"><St kind={box.online ? 'done' : paired ? 'need' : 'live'} />{box.online ? 'Connected' : paired ? 'Paired · wakes when a chat needs it' : BUSY.has(box.state) ? 'Pairing when it finishes starting…' : 'Not paired yet'}</dd>
            <dt>GitHub</dt><dd>{github.login} · <span className="mono">{box.name}</span></dd>
            <dt>Made</dt><dd><When ms={box.createdAt} /></dd>
            {box.lastUsedAt && <><dt>Last used</dt><dd><When ms={Date.parse(box.lastUsedAt)} /></dd></>}
          </dl>
          <div className="row gap8 wrap box-go">
            {box.state === 'Available'
              ? <button className="btn sm" disabled={!!busy} onClick={() => void act('stop', () => post('/api/box/stop'), 'Going to sleep')}>{busy === 'stop' ? <Spinner /> : <Icon name="stop" />}Put to sleep</button>
              : <button className="btn primary sm" disabled={!!busy || BUSY.has(box.state)} onClick={() => void act('start', () => post('/api/box/start'), 'Waking up')}>{busy === 'start' ? <Spinner /> : <Icon name="play" />}Wake now</button>}
            <a className="btn quiet sm" href={box.webUrl} target="_blank" rel="noopener">Open on GitHub<Icon name="arrow" /></a>
            {!box.online && <button className="btn quiet sm" disabled={!!busy} onClick={() => void act('pair', () => post('/api/box/pair'), 'New pair code sent')}>{busy === 'pair' ? <Spinner /> : null}Pair again</button>}
            <button className="btn quiet sm danger" disabled={!!busy} onClick={remove}>{busy === 'delete' ? <Spinner /> : <Icon name="trash" />}Delete</button>
          </div>
        </>
      )}
    </section>
  );
}
