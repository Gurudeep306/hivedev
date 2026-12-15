// Home's "Get Hive working": each step is done right here, and ticks itself when it's done.
import { useState } from 'react';
import { Link } from 'react-router';
import { get, message, patch, post, type Me } from '../api';
import { PairDialog } from '../pages/Bridges';
import { NewProject } from '../pages/Projects';
import { useLoad } from '../pages/Settings';
import { BeeShape } from './Bees';
import { Icon, St } from './icons';
import { ago, Spinner, useToast } from './kit';

export type SetupState = { github: boolean; bridge: boolean; bridgeOnline: boolean; projects: number; scout: boolean };

export function GetStarted({ me, s, onChange }: { me: Me; s: SetupState; onChange: () => void }) {
  const toast = useToast();
  const [pairing, setPairing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string>();
  const owner = me.user.role === 'owner';
  const connectGithub = async () => {
    setBusy('gh');
    try {
      const r = await post<{ action: string; manifest: unknown }>('/api/admin/github/manifest', {});
      const form = Object.assign(document.createElement('form'), { method: 'post', action: r.action });
      form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: 'manifest', value: JSON.stringify(r.manifest) }));
      document.body.append(form); form.submit();
    } catch (e) { toast({ kind: 'fail', title: message(e) }); setBusy(undefined); }
  };
  const scoutOn = async () => {
    setBusy('scout');
    try { await patch('/api/scout/settings', { on: true }); toast({ kind: 'done', title: 'Scout is on' }); onChange(); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const steps = [
    { done: s.github, title: 'Connect GitHub', body: s.github ? 'Hive’s own GitHub App is connected. Install it on more repositories any time.' : owner ? 'One click: Hive creates its own private GitHub App, owned by you. Then pick the repositories it may work on.' : 'The owner connects GitHub once for everyone.',
      action: s.github ? <Link className="btn quiet sm" to="/settings/github">Manage</Link> : owner ? <button className="btn primary sm" disabled={busy === 'gh'} onClick={() => void connectGithub()}>{busy === 'gh' ? <Spinner /> : <Icon name="github" />}Connect GitHub</button> : null },
    { done: s.bridgeOnline, title: 'Pair your laptop', body: s.bridgeOnline ? 'Your laptop is online. Its agents (Claude Code, Codex…) work with the plans you already pay for.' : s.bridge ? 'Paired, but not running. Start it on your laptop: node hive-bridge.mjs start' : 'Download one file, run one command. Your AI agents then work on your own machine, with your own logins.',
      action: <button className={`btn ${s.bridgeOnline ? 'quiet' : 'primary'} sm`} onClick={() => setPairing(true)}><Icon name="plug" />{s.bridge ? 'Show the steps' : 'Pair laptop'}</button> },
    { done: s.projects > 0, title: 'Add a project', body: s.projects ? `${s.projects} project${s.projects === 1 ? '' : 's'}. Scout picks the right one from what you write.` : 'Pick a GitHub repository and the folder on your laptop that holds it.',
      action: s.projects ? <Link className="btn quiet sm" to="/projects">Projects</Link> : <button className="btn primary sm" disabled={!s.github} title={s.github ? undefined : 'Connect GitHub first'} onClick={() => setAdding(true)}><Icon name="plus" />Add project</button> },
    { done: s.scout, title: 'Turn on Scout', body: s.scout ? 'Scout is on. Write what you want in the box below.' : 'Then just say what you want. Scout runs the work and asks you before anything is merged.',
      action: s.scout ? null : <button className="btn primary sm" disabled={busy === 'scout'} onClick={() => void scoutOn()}>{busy === 'scout' ? <Spinner /> : <Icon name="agents" />}Turn on</button> },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (!left) return null;
  return (
    <section className="card pad getstarted" aria-label="Get Hive working">
      <div className="sec-h"><h2>Get Hive working</h2><span className="faint">{4 - left} of 4 done</span></div>
      <div className="gs-bar" aria-hidden="true"><span style={{ width: `${((4 - left) / 4) * 100}%` }} /><svg className="gs-bee" viewBox="-12 -12 24 24" style={{ left: `${((4 - left) / 4) * 100}%` }}><BeeShape s={1} /></svg></div>
      <ol className="checklist">
        {steps.map((x, i) => (
          <li key={x.title} className={x.done ? 'done' : undefined}>
            <span className="tick">{x.done ? <Icon name="check" /> : i + 1}</span>
            <div><b>{x.title}</b><small>{x.body}</small></div>
            {x.action}
          </li>
        ))}
      </ol>
      {pairing && <PairDialog onClose={() => { setPairing(false); onChange(); }} />}
      {adding && <NewProject onClose={() => setAdding(false)} onDone={() => { setAdding(false); onChange(); }} />}
    </section>
  );
}

type Health = { memory: { alarm: boolean }; disk: { alarm: boolean; free: number }; cpu: { alarm: boolean }; uptimeS: number };
/** For owners and admins on Home: the few admin things worth a glance, with a way into each. */
export function AdminCard({ me }: { me: Me }) {
  const owner = me.user.role === 'owner';
  const users = useLoad<{ users: { id: string; disabledAt: number | null }[] }>('/api/admin/users');
  const invs = useLoad<{ invites: { status: string }[] }>('/api/invites');
  const health = useLoad<Health>('/api/admin/health');
  const [backup, setBackup] = useState<{ at: number } | null | undefined>();
  if (owner && backup === undefined) get<{ backups: { at: number }[] }>('/api/admin/backups').then((r) => setBackup(r.backups[0] ?? null), () => setBackup(null));
  const alarm = health.data && (health.data.memory.alarm || health.data.disk.alarm || health.data.cpu.alarm);
  const people = users.data?.users.filter((u) => !u.disabledAt).length;
  const open = invs.data?.invites.filter((i) => i.status === 'open').length ?? 0;
  return (
    <section className="card pad" aria-label="Admin">
      <div className="sec-h"><h2><Icon name="shield" />Admin</h2><Link className="faint" to="/settings/admin">Admin panel →</Link></div>
      <div className="admin-tiles">
        <Link to="/settings/members"><b>{people ?? '…'}</b><span>{people === 1 ? 'person' : 'people'}{open ? ` · ${open} invite${open === 1 ? '' : 's'} open` : ''}</span></Link>
        {owner && <Link to="/settings/backups"><b>{backup ? ago(backup.at) : backup === null ? 'None yet' : '…'}</b><span>last backup</span></Link>}
        <Link to="/settings/admin"><b className="row gap6 center-y"><St kind={alarm ? 'warn' : 'done'} />{!health.data ? '…' : alarm ? 'Needs a look' : 'Healthy'}</b><span>server</span></Link>
      </div>
    </section>
  );
}
