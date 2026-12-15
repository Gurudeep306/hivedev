import { RestingBee } from '../ui/Bees';
import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { del, message, patch, post, type Me } from '../api';
import { countdown } from '../fmt';
import { useLive } from '../live';
import { Walkthrough } from '../ui/Walkthrough';
import { pairSteps } from '../guides/guides';
import { Icon, St } from '../ui/icons';
import { ago, Banner, CopyBox, Dialog, Field, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { signedInSt, signedInText, TryAgent, type Bridge } from './Agents';
import { useLoad } from './Settings';

export function Bridges() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const canPair = me.user.role !== 'viewer';
  const { data, err, reload } = useLoad<{ bridges: Bridge[]; download: string }>('/api/bridges');
  const [pairing, setPairing] = useState(false);
  const [rename, setRename] = useState<Bridge>();
  const [remove, setRemove] = useState<Bridge>();
  const [tryOn, setTryOn] = useState<{ bridgeId: string; agentId: string }>();
  const [busy, setBusy] = useState<string>();
  useLive(useCallback((t) => { if (t.startsWith('bridge.') && t !== 'bridge.event' && t !== 'bridge.session') reload(); }, [reload]));

  const act = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    try { const done = await fn(); if (done) toast({ kind: 'done', title: done }); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };

  if (err) return <Banner kind="warn" title="Couldn’t load your Bridges">{err}</Banner>;
  const bridges = data?.bridges ?? [];
  return (
    <>
      <div className="page-h">
        <div><h1>Bridges</h1><p className="lede">Your own machines, running your own agents with your own logins. The Bridge dials out to Hive; nothing on your machine listens for connections.</p></div>
        {canPair && <button className="btn primary" onClick={() => setPairing(true)}><Icon name="plus" />Pair a machine</button>}
      </div>
      <div className="vstack">
        {!data ? <HexLoad label="Loading your Bridges…" /> : bridges.length === 0 ? (
          <section className="card pad empty-ring">
            <RestingBee />
            <b>No machine paired yet</b>
            <p className="faint">Pair your laptop to use Claude, Codex or Copilot through the plans you already pay for. Takes about two minutes and needs Node.js 22.</p>
            {canPair && <button className="btn primary" onClick={() => setPairing(true)}><Icon name="plus" />Pair a machine</button>}
          </section>
        ) : bridges.map((b) => (
          <section className="card bridge" key={b.id} aria-label={`Bridge ${b.name}`}>
            <div className="bridge-h">
              <div>
                <h2><St kind={b.online ? 'live' : 'warn'} />{b.name}</h2>
                <small>{b.online ? 'Online' : `Offline${b.lastSeenAt ? ` · last seen ${ago(b.lastSeenAt)}` : ''}`} · {b.os} · Bridge {b.version} · paired <When ms={b.createdAt} /></small>
              </div>
              <div className="row gap6 wrap">
                <button className="btn ghost sm" disabled={!b.online || busy === `check:${b.id}`} onClick={() => void act(`check:${b.id}`, async () => { await post(`/api/bridges/${b.id}/check`); return 'Agents checked'; })}>{busy === `check:${b.id}` ? <Spinner /> : <Icon name="refresh" />}Check agents</button>
                <button className="btn quiet sm" disabled={!b.online || busy === `ping:${b.id}`} onClick={() => void act(`ping:${b.id}`, async () => `Answered in ${(await post<{ ms: number }>(`/api/bridges/${b.id}/ping`)).ms} ms`)}>Ping</button>
                <button className="btn quiet sm" onClick={() => setRename(b)}>Rename</button>
                <button className="btn quiet sm" onClick={() => setRemove(b)}>Remove</button>
              </div>
            </div>
            {b.agents.length > 0 && (
              <div className="ledger-wrap"><table className="tbl">
                <thead><tr><th>Agent</th><th>Version</th><th>Signed in</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{b.agents.map((a) => (
                  <tr key={a.id}>
                    <td><b>{a.name}</b> <span className="faint mono" style={{ fontSize: 12 }}>{a.id}</span></td>
                    <td className="mono">{a.version ?? '—'}</td>
                    <td><span className="row gap6 center-y"><St kind={signedInSt(a)} />{signedInText(a)}</span>{a.signedIn !== 'yes' && a.detail && <div className="faint" style={{ fontSize: 12 }}>{a.detail}</div>}</td>
                    <td className="actions">{canPair && <button className="btn ghost sm" disabled={!b.online || !a.installed} onClick={() => setTryOn({ bridgeId: b.id, agentId: a.id })}>Try</button>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
            <div className="bridge-foot">
              <span><b>Folders:</b> {b.folders.length ? b.folders.map((f) => <span key={f.id} className="tag" style={{ marginLeft: 6 }}>{f.label}</span>) : <span className="faint">none yet: <code className="mono">hive-bridge folders add &lt;path&gt;</code></span>}</span>
              <span className="faint">Paths stay on your machine.</span>
              <Link to="/agents" className="link-pad" style={{ marginLeft: 'auto' }}>Master exam<Icon name="arrow" /></Link>
            </div>
          </section>
        ))}
        {bridges.length > 0 && (
          <section className="card pad">
            <h2 className="h2" style={{ margin: '0 0 8px' }}>Show Claude’s limits on Fuel</h2>
            <p className="faint" style={{ margin: '0 0 10px', fontSize: 13 }}>Claude Code tells its status line how much of your 5-hour and 7-day limits you’ve used. On your machine, this shows the exact settings change, and makes it only if you type “yes”. Undo with <code className="mono">--off</code>.</p>
            <CopyBox value="node hive-bridge.mjs usage claude" label="Copy command" />
          </section>
        )}
      </div>

      {pairing && <PairDialog download={data?.download} onClose={() => { setPairing(false); reload(); }} />}
      {rename && <RenameDialog b={rename} onClose={() => setRename(undefined)} onDone={() => { setRename(undefined); reload(); }} />}
      {remove && (
        <Dialog open title={`Remove ${remove.name}?`} onClose={() => setRemove(undefined)} footer={<button className="btn danger" disabled={busy === 'remove'} onClick={() => void act('remove', async () => { await del(`/api/bridges/${remove.id}`); setRemove(undefined); return `${remove.name} removed`; })}>{busy === 'remove' && <Spinner />}Remove</button>}>
          <p style={{ margin: 0 }}>It disconnects now and can’t reconnect. Anything it was running stops. Your agents and their logins stay on that machine; pair it again any time.</p>
        </Dialog>
      )}
      {tryOn && <TryAgent bridges={bridges} initial={tryOn} onClose={() => setTryOn(undefined)} />}
    </>
  );
}

export function PairDialog({ download, onClose }: { download?: string; onClose: () => void }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number; command: string; download: string }>();
  const [err, setErr] = useState<string>();
  const [paired, setPaired] = useState<string>();
  const [online, setOnline] = useState(false);
  const [, tick] = useState(0);
  const make = useCallback(() => { setErr(undefined); post('/api/bridges/pair-code').then(setCode, (e) => setErr(message(e))); }, []);
  useEffect(make, [make]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  useLive(useCallback((t, p) => {
    if (t === 'bridge.paired') setPaired(p.data.bridgeId);
    if (t === 'bridge.online' && (!paired || p.data.bridgeId === paired)) setOnline(true);
  }, [paired]));
  const left = code ? code.expiresAt - Date.now() : 0;
  const file = code?.download ?? download ?? '/bridge/hive-bridge.mjs';

  return (
    <Dialog open wide title="Pair a machine" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>{online ? 'Done' : 'Close'}</button>}>
      {err ? <Banner kind="warn" title="Couldn’t make a code">{err}</Banner> : !code ? <HexLoad label="Making a pairing code…" /> : (
        <div className="learn">
        <ol className="pair-steps">
          <li><b>Have Node.js 22 or newer</b> on that machine. Check with <code className="mono">node --version</code>; get it from <a href="https://nodejs.org" target="_blank" rel="noopener noreferrer">nodejs.org</a>.</li>
          <li><b>Download the Bridge</b> from your own Hive (one file, no install): <a className="btn ghost sm" href={file} download><Icon name="download" />hive-bridge.mjs</a></li>
          <li>
            <b>Pair it</b> in a terminal, in the folder you downloaded it to.{' '}
            {left > 0 ? <span className="faint">Code <span className="big-code" style={{ fontSize: 14 }}>{code.code}</span> works once, for {countdown(left)}.</span> : <span className="warn-text">The code expired. <button className="btn quiet sm" onClick={make}>New code</button></span>}
            <CopyBox value={code.command} label="Copy command" />
            {paired && <p className="row gap6 center-y" style={{ margin: '6px 0 0' }}><St kind="done" />Paired.</p>}
          </li>
          <li><b>Share a project folder</b> (agents work only in folders you add, and run only the programs you allow):<CopyBox value="node hive-bridge.mjs folders add ~/code/my-project" label="Copy command" /></li>
          <li><b>Start it</b> and leave it running. It shows one status line saying what it’s doing.<CopyBox value="node hive-bridge.mjs start" label="Copy command" />
            {online ? <p className="row gap6 center-y" style={{ margin: '6px 0 0' }}><St kind="live" />Connected. Your agents appear on this page.</p> : paired ? <p className="faint row gap6 center-y" style={{ margin: '6px 0 0' }}><Spinner />Waiting for it to connect…</p> : null}
          </li>
          <li className="faint">Each agent signs in on that machine on its own (for example, run <code className="mono">claude</code> once and log in). Hive never sees those logins.</li>
        </ol>
        <Walkthrough title="Pair your computer" steps={pairSteps()} />
        </div>
      )}
    </Dialog>
  );
}

function RenameDialog({ b, onClose, onDone }: { b: Bridge; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(b.name);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await patch(`/api/bridges/${b.id}`, { name }); onDone(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); } };
  return (
    <Dialog open title="Rename Bridge" onClose={onClose} footer={<button className="btn primary" disabled={busy || !name.trim()} onClick={() => void save()}>{busy && <Spinner />}Save</button>}>
      <Field id="bn" label="Name"><input id="bn" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></Field>
    </Dialog>
  );
}
