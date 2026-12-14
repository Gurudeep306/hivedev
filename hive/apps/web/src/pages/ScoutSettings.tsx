import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { del, message, patch, type Me } from '../api';
import { Icon } from '../ui/icons';
import { Field, HexLoad, Switch, useToast } from '../ui/kit';
import type { ScoutSettings as S } from '../ui/Scout';
import { useLoad } from './Settings';

/** Settings → Scout: the switch, and what Scout may do by itself. */
export function ScoutSettings() {
  const toast = useToast();
  const { data, reload } = useLoad<{ settings: S }>('/api/scout');
  const [busy, setBusy] = useState(false);
  const save = async (b: Partial<S>, done: string) => {
    setBusy(true);
    try { await patch('/api/scout/settings', b); toast({ kind: 'done', title: done }); reload(); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); }
    finally { setBusy(false); }
  };
  if (!data) return <HexLoad label="Loading Scout…" />;
  const s = data.settings;
  return (
    <div className="vstack">
      <section className="card pad">
        <div className="sec-h"><h2><Icon name="agents" />Scout</h2></div>
        <p className="faint" style={{ marginTop: 0 }}>Scout takes what you write on Home, picks the project, writes the Work Order, starts the run with your agents and keeps it going. It never merges: that is always your button. Turning it on, or giving it more room, asks for a fresh passkey or password check.</p>
        <div className="vstack" style={{ gap: 14 }}>
          <Switch on={s.on} disabled={busy} label={s.on ? 'Scout is on' : 'Scout is off'} onChange={(v) => void save({ on: v }, v ? 'Scout is on' : 'Scout is off')} />
          <Switch on={s.autoStart} disabled={busy} label="Start runs by itself (signs the Work Orders it writes for you)" onChange={(v) => void save({ autoStart: v }, v ? 'Scout starts runs by itself' : 'Scout will ask you to start each run')} />
          <div className="form-row">
            <Field id="sc-active" label="Runs at a time" hint="1 to 5">
              <select id="sc-active" className="input" value={s.maxActive} disabled={busy} onChange={(e) => void save({ maxActive: Number(e.target.value) }, 'Saved')}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
            </Field>
            <Field id="sc-day" label="Runs per day" hint="1 to 50">
              <select id="sc-day" className="input" value={s.perDay} disabled={busy} onChange={(e) => void save({ perDay: Number(e.target.value) }, 'Saved')}>{[1, 3, 5, 10, 20, 50].map((n) => <option key={n}>{n}</option>)}</select>
            </Field>
          </div>
        </div>
      </section>
      <section className="card pad">
        <div className="sec-h"><h2>What Scout does, and what stays yours</h2></div>
        <ul className="checklist">
          <li><span className="tick"><Icon name="check" /></span><div><b>By itself</b><small>Picks the project, writes and starts the run, sends failing tests back to the builder, gives a run more time once, waits for your laptop to come back.</small></div></li>
          <li><span className="tick"><Icon name="lock" /></span><div><b>Always yours</b><small>Merging, weaker tests, anything that looks like a secret, deploy problems, agent permission questions, GitHub sign-in. Paid AI stays at ₹0 unless you change it.</small></div></li>
        </ul>
        <p className="faint" style={{ marginBottom: 0 }}>Everything Scout does is in <Link to="/settings/activity">your activity</Link>.</p>
      </section>
      <section className="card pad">
        <div className="sec-h"><h2>Conversation</h2></div>
        <button className="btn ghost" onClick={() => void del('/api/scout/messages').then(() => toast({ kind: 'done', title: 'Conversation cleared' }), (e) => toast({ kind: 'fail', title: message(e) }))}>Clear the conversation</button>
        <small className="faint" style={{ marginLeft: 10 }}>Runs and Work Orders stay.</small>
      </section>
    </div>
  );
}

/** Settings → Advanced: every other page, out of the way. */
export function Advanced() {
  const me = useOutletContext<Me>();
  const admin = me.user.role === 'owner' || me.user.role === 'admin';
  const pages: [string, string, string, string, boolean][] = [
    ['/inbox', 'inbox', 'Inbox', 'Every question and note, including the ones Scout answered.', true],
    ['/projects', 'folder', 'Projects', 'Repositories, your clone, rules and decisions.', true],
    ['/work', 'runs', 'Work Orders', 'Write, sign and version the work by hand.', true],
    ['/playbooks', 'refresh', 'Playbooks', 'Work that runs on a schedule.', true],
    ['/bridges', 'plug', 'Bridge', 'Your laptop, its folders and agents.', true],
    ['/agents', 'agents', 'Agents & Models', 'Master exam, master order and hand-off.', true],
    ['/keyring', 'key', 'Keyring', 'Your plans and keys.', true],
    ['/fuel', 'fuel', 'Fuel', 'What you have left, and when it resets.', true],
    ['/control', 'shield', 'Control room', 'Members, GitHub, backups, audit log.', admin],
  ];
  return (
    <section className="card pad">
      <div className="sec-h"><h2>Advanced</h2><span className="faint">Every page, as before</span></div>
      <ul className="checklist">
        {pages.filter((p) => p[4]).map(([to, icon, label, body]) => (
          <li key={to}><span className="tick"><Icon name={icon} /></span><div><b>{label}</b><small>{body}</small></div><Link className="btn ghost sm" to={to}>Open<Icon name="arrow" /></Link></li>
        ))}
        <li><span className="tick"><Icon name="palette" /></span><div><b>Design system</b><small>Hive’s colours, type and parts.</small></div><a className="btn ghost sm" href="/design/index.html?screen=design" target="_blank" rel="noopener">Open<Icon name="arrow" /></a></li>
      </ul>
    </section>
  );
}
