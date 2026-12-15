import { useState } from 'react';
import { del, message, post, api } from '../api';
import { St } from '../ui/icons';
import { ago, Banner, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';

type Info = { publicKey: string; devices: { id: string; label: string; host: string; createdAt: number; lastOkAt: number | null }[]; quiet: { enabled: boolean; from: string; to: string; tz: string }; quietNow: boolean };

const key = (b64: string) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Settings → Notifications: turn push on for this device, quiet hours, and the devices you turned it on for. */
export function Notifications() {
  const toast = useToast();
  const { data, err, reload } = useLoad<Info>('/api/push');
  const [busy, setBusy] = useState<string>();
  const [quiet, setQuiet] = useState<Info['quiet']>();
  const q = quiet ?? data?.quiet;

  const enable = async () => {
    if (!data) return;
    setBusy('on');
    try {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser’s site settings.');
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(data.publicKey) }));
      await post('/api/push/subscribe', sub.toJSON());
      toast({ kind: 'done', title: 'Notifications are on for this device' });
      reload();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const test = async () => {
    setBusy('test');
    try { const r = await post<{ sent: number }>('/api/push/test'); toast({ kind: r.sent ? 'done' : 'fail', title: r.sent ? `Sent to ${r.sent} device${r.sent === 1 ? '' : 's'}` : 'No device took it. Turn notifications on again.' }); reload(); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const saveQuiet = async (next: Info['quiet']) => {
    setQuiet(next);
    try { await api('PUT', '/api/push/quiet', next); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };

  if (err) return <Banner kind="warn" title="Couldn’t load notifications">{err}</Banner>;
  if (!data || !q) return <HexLoad label="Loading…" />;
  return (
    <div className="vstack">
      <section className="card pad">
        <div className="sec-h"><h2>On this device</h2></div>
        <p className="faint" style={{ marginTop: 0 }}>Hive tells you when a run needs you (a question, a review, a merge) and when a run ends. Notes stay in the Inbox and don’t buzz.</p>
        {!supported() ? (
          ios() && !standalone()
            ? <Banner kind="info" title="Add Hive to your Home Screen first">On iPhone, notifications work once Hive is installed: tap Share, then “Add to Home Screen”, then open Hive from there.</Banner>
            : <Banner kind="info" title="This browser can’t show notifications">Try Chrome, Edge, Firefox or Safari 16.4+.</Banner>
        ) : (
          <div className="row gap6">
            <button className="btn primary" disabled={!!busy} onClick={() => void enable()}>{busy === 'on' && <Spinner />}Turn on notifications</button>
            {data.devices.length > 0 && <button className="btn ghost" disabled={!!busy} onClick={() => void test()}>{busy === 'test' && <Spinner />}Send a test</button>}
          </div>
        )}
      </section>

      <section className="card pad">
        <div className="sec-h"><h2>Quiet hours</h2>{data.quietNow && <span className="chip">quiet now</span>}</div>
        <Switch on={q.enabled} label="Hold notifications during quiet hours" onChange={(v) => void saveQuiet({ ...q, enabled: v, tz: q.enabled ? q.tz : Intl.DateTimeFormat().resolvedOptions().timeZone })} />
        <div className="row gap6" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <label className="faint" htmlFor="q-from">From</label><input id="q-from" className="input" type="time" value={q.from} onChange={(e) => void saveQuiet({ ...q, from: e.target.value })} disabled={!q.enabled} />
          <label className="faint" htmlFor="q-to">to</label><input id="q-to" className="input" type="time" value={q.to} onChange={(e) => void saveQuiet({ ...q, to: e.target.value })} disabled={!q.enabled} />
          <span className="faint" style={{ fontSize: 13 }}>{q.tz}</span>
        </div>
        <p className="faint" style={{ marginBottom: 0, fontSize: 13 }}>Nothing is lost: what comes in during quiet hours waits in your Inbox.</p>
      </section>

      <section className="card pad">
        <div className="sec-h"><h2>Devices</h2></div>
        {data.devices.length === 0 ? <p className="faint" style={{ margin: 0 }}>None yet.</p> : (
          <ul className="checklist">{data.devices.map((d) => (
            <li key={d.id}><span className="tick"><St kind={d.lastOkAt ? 'done' : 'need'} /></span>
              <div><b>{d.label}</b><small>{d.host} · added <When ms={d.createdAt} />{d.lastOkAt ? ` · last delivered ${ago(d.lastOkAt)}` : ''}</small></div>
              <button className="btn quiet sm" onClick={async () => { await del(`/api/push/${d.id}`); reload(); }}>Remove</button></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
