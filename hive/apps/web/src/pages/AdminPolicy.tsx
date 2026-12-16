import { useEffect, useState } from 'react';
import { del, ensureStepUp, message, post, put, type Me } from '../api';
import { Icon } from '../ui/icons';
import { Banner, Dialog, HexLoad, Spinner, Switch, When, useToast } from '../ui/kit';
import { Row, Seg, useLoad } from './Settings';

/*
 * Admin policies: limits, the announcement, data retention, passkey-only admin access and usage reports.
 * Every control saves on the server and writes an audit row.
 */

type Limit = { daily: number | null; ais: string[] | null };
type Person = { id: string; username: string; displayName: string; role: string; disabledAt: number | null; today: number };
type Ann = { id: string; text: string; tone: 'info' | 'warn'; until: number | null; at: number };
type Ret = { chatsDays: number | null; disabledDays: number | null; lastRun: number | null; lastResult: { chats: number; accounts: number } | null };
export type Policy = {
  limits: { all: Limit; people: Record<string, Partial<Limit>> }; choices: { id: string; name: string }[]; people: Person[];
  announcement: Ann | null; passkeyOnly: boolean; retention: Ret; preview: { chats: number; accounts: number }; weekly: { on: boolean; last: number | null };
  sessionMethod: string | null;
};
const usePolicy = () => useLoad<Policy>('/api/admin/policy');
const num = (s: string) => { const n = Number.parseInt(s, 10); return Number.isFinite(n) && n > 0 ? n : null; };

/** Tick the AIs allowed. */
function AiPicks({ choices, value, onChange, id }: { choices: Policy['choices']; value: string[]; onChange: (v: string[]) => void; id: string }) {
  return (
    <fieldset className="vstack" style={{ gap: 2, border: 0, padding: 0, margin: 0 }} aria-labelledby={id}>
      {choices.map((c) => (
        <label key={c.id} className="ctl" style={{ padding: '6px 0', fontSize: 14 }}>
          <input type="checkbox" style={{ accentColor: 'var(--honey)', width: 16, height: 16 }} checked={value.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))} />{c.name}
        </label>
      ))}
    </fieldset>
  );
}

/** People → Limits: a daily cap and the AIs members may use, for everyone and per person. */
export function Limits() {
  const toast = useToast();
  const p = usePolicy();
  const [l, setL] = useState<Policy['limits']>();
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<Person | null>(null);
  useEffect(() => { if (p.data) setL(p.data.limits); }, [p.data]);
  if (!p.data || !l) return <HexLoad label="Loading limits…" rows={2} />;
  const { choices, people } = p.data;
  const dirty = JSON.stringify(l) !== JSON.stringify(p.data.limits);
  const save = async () => { setBusy(true); try { await put('/api/admin/limits', l); toast({ kind: 'done', title: 'Limits saved' }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); } };
  const own = (id: string) => l.people[id] ?? {};
  const setOwn = (id: string, v: Partial<Limit> | null) => { const people = { ...l.people }; if (v && Object.keys(v).length) people[id] = v; else delete people[id]; setL({ ...l, people }); };
  const capOf = (id: string) => (own(id).daily !== undefined ? own(id).daily : l.all.daily);
  const aisLabel = (a: string[] | null | undefined) => (a === undefined ? 'Everyone’s' : a === null ? 'All AIs' : a.length === 0 ? 'None' : a.length === 1 ? choices.find((c) => c.id === a[0])?.name ?? a[0] : `${a.length} AIs`);

  return (
    <div className="vstack">
      <section className="card pad" aria-labelledby="lim-all">
        <div className="sec-h"><h2 id="lim-all">Everyone</h2><span className="faint">Members and viewers. Admins and the owner are never limited.</span></div>
        <ul className="rows">
          <Row icon="chart" title="Requests per day" hint="Counted per person from 00:00 UTC (05:30 IST), on every AI. Leave empty for no cap.">
            <input className="input set-ctl" type="number" min={1} inputMode="numeric" placeholder="No cap" aria-label="Requests per day for everyone" value={l.all.daily ?? ''} onChange={(e) => setL({ ...l, all: { ...l.all, daily: num(e.target.value) } })} />
          </Row>
          <Row icon="brain" title="AIs people may use" hint="The rest are hidden from their chats.">
            <Seg label="AIs people may use" value={l.all.ais ? 'some' : 'all'} options={[['all', 'All'], ['some', 'Only these']]} onPick={(v) => setL({ ...l, all: { ...l.all, ais: v === 'all' ? null : choices.map((c) => c.id) } })} />
          </Row>
        </ul>
        {l.all.ais && <div style={{ padding: '4px 0 0 34px' }}><span id="lim-ais" className="sr">Allowed AIs</span><AiPicks id="lim-ais" choices={choices} value={l.all.ais} onChange={(ais) => setL({ ...l, all: { ...l.all, ais } })} /></div>}
      </section>

      <section className="card" aria-labelledby="lim-ppl">
        <div className="sec-h pad-x"><h2 id="lim-ppl">Per person</h2><span className="faint">A person’s own limit wins over everyone’s</span></div>
        {people.length === 0 ? <p className="empty pad">No members or viewers yet.</p> : (
          <div className="us-scroll"><table className="tbl">
            <thead><tr><th>Person</th><th className="r">Today</th><th>Requests per day</th><th>AIs</th><th><span className="sr">Reset</span></th></tr></thead>
            <tbody>{people.map((u) => {
              const cap = capOf(u.id); const over = cap != null && u.today >= cap;
              return (
                <tr key={u.id}>
                  <td><b>{u.displayName}</b> <span className="faint">@{u.username}</span></td>
                  <td className={`num r${over ? ' bad-t' : ''}`}>{u.today}{cap != null && <span className="faint"> / {cap}</span>}</td>
                  <td><input className="input sm" style={{ width: 120 }} type="number" min={1} inputMode="numeric" aria-label={`Requests per day for ${u.displayName}`} placeholder={l.all.daily ? String(l.all.daily) : 'No cap'} title="Empty uses everyone’s cap"
                    value={own(u.id).daily ?? ''} onChange={(e) => { const d = num(e.target.value); const { daily: _, ...rest } = own(u.id); setOwn(u.id, d == null ? rest : { ...rest, daily: d }); }} /></td>
                  <td><button className="btn quiet sm" onClick={() => setWho(u)}>{aisLabel(own(u.id).ais)}<Icon name="down" size={14} /></button></td>
                  <td className="actions">{l.people[u.id] && <button className="btn quiet sm" onClick={() => setOwn(u.id, null)}>Use everyone’s</button>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        <div className="adm-foot">
          <button className="btn primary sm" disabled={!dirty || busy} onClick={() => void save()}>{busy ? <Spinner /> : null}Save limits</button>
          {dirty && <button className="btn quiet sm" onClick={() => setL(p.data!.limits)}>Undo</button>}
        </div>
      </section>

      <Dialog open={!!who} title={who ? `AIs for ${who.displayName}` : ''} onClose={() => setWho(null)} footer={<button className="btn primary" onClick={() => setWho(null)}>Done</button>}>
        {who && (() => {
          const a = own(who.id).ais;
          const mode = a === undefined ? 'same' : a === null ? 'all' : 'some';
          const set = (ais: string[] | null | undefined) => { const { ais: _, ...rest } = own(who.id); setOwn(who.id, ais === undefined ? rest : { ...rest, ais }); };
          return (
            <div className="vstack">
              <Seg label="Which AIs" value={mode} options={[['same', 'Everyone’s'], ['all', 'All'], ['some', 'Only these']]} onPick={(v) => set(v === 'same' ? undefined : v === 'all' ? null : (l.all.ais ?? choices.map((c) => c.id)))} />
              {mode === 'some' && <><span id="who-ais" className="sr">Allowed AIs</span><AiPicks id="who-ais" choices={choices} value={a ?? []} onChange={set} /></>}
              <p className="faint" style={{ margin: 0 }}>Press “Save limits” to apply.</p>
            </div>
          );
        })()}
      </Dialog>
    </div>
  );
}

const inDays = (d: number) => Date.now() + d * 864e5;
/** Overview → Announcement: one message on every page for everyone, until it ends or you remove it. */
export function Announce() {
  const toast = useToast();
  const p = usePolicy();
  const [text, setText] = useState('');
  const [tone, setTone] = useState<'info' | 'warn'>('info');
  const [ends, setEnds] = useState<'never' | '1' | '3' | '7'>('1');
  const [busy, setBusy] = useState(false);
  if (!p.data) return <HexLoad label="Loading…" rows={1} />;
  const a = p.data.announcement;
  const go = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); try { await fn(); toast({ kind: 'done', title: done }); p.reload(); setText(''); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); } };
  return (
    <div className="vstack">
      {a && (
        <section className="card pad" aria-label="Showing now">
          <div className="sec-h"><h2>Showing now</h2><span className="faint">{a.until ? <>Ends <When ms={a.until} /></> : 'Until you remove it'}</span></div>
          <Banner kind={a.tone} title={a.text} action={<button className="btn quiet sm" disabled={busy} onClick={() => void go(() => del('/api/admin/announcement'), 'Announcement removed')}>Remove</button>} />
        </section>
      )}
      <section className="card pad" aria-labelledby="ann-new">
        <div className="sec-h"><h2 id="ann-new">{a ? 'Replace it' : 'New announcement'}</h2><span className="faint">Everyone sees it at the top of every page and can hide it</span></div>
        <label className="sr" htmlFor="ann-text">Message</label>
        <textarea id="ann-text" className="input set-ins" rows={2} maxLength={280} placeholder="Hive will be down for 10 minutes at 22:00 IST for an update." value={text} onChange={(e) => setText(e.target.value)} />
        <ul className="rows">
          <Row icon="info" title="Kind" hint="Notice for news, Warning for downtime or something people must act on."><Seg label="Kind" value={tone} options={[['info', 'Notice'], ['warn', 'Warning']]} onPick={setTone} /></Row>
          <Row icon="refresh" title="Show for" hint="It disappears by itself after this."><Seg label="Show for" value={ends} options={[['1', '1 day'], ['3', '3 days'], ['7', '7 days'], ['never', 'Until removed']]} onPick={setEnds} /></Row>
        </ul>
        <div className="row gap6" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <span className="faint" style={{ fontSize: 12, marginRight: 'auto' }}>{text.length}/280</span>
          <button className="btn primary sm" disabled={busy || !text.trim()} onClick={() => void go(() => put('/api/admin/announcement', { text: text.trim(), tone, until: ends === 'never' ? null : inDays(Number(ends)) }), 'Announcement is live')}>{busy ? <Spinner /> : <Icon name="send" />}Show to everyone</button>
        </div>
      </section>
    </div>
  );
}

const DAYS: [string, string][] = [['off', 'Keep'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']];
const dayVal = (n: number | null) => (n == null ? 'off' : String(n));
/** Data & safety → Retention: how long old chats and switched-off accounts are kept. Owner only. */
export function Retention({ me }: { me: Me }) {
  const toast = useToast();
  const p = usePolicy();
  const [busy, setBusy] = useState(false);
  if (!p.data) return <HexLoad label="Loading…" rows={1} />;
  const r = p.data.retention, pv = p.data.preview, owner = me.user.role === 'owner';
  const save = async (b: Partial<Ret>) => {
    if (!(await ensureStepUp())) return;
    try { await put('/api/admin/retention', { chatsDays: r.chatsDays, disabledDays: r.disabledDays, ...b }); toast({ kind: 'done', title: 'Saved' }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  const run = async () => {
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try { const x = await post<{ chats: number; accounts: number }>('/api/admin/retention/run'); toast({ kind: 'done', title: `Removed ${x.chats} chat${x.chats === 1 ? '' : 's'} and ${x.accounts} account${x.accounts === 1 ? '' : 's'}` }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const any = r.chatsDays || r.disabledDays;
  return (
    <section className="card pad">
      {!owner && <Banner kind="info" title="Only the owner can change these" />}
      <ul className="rows">
        <Row icon="chat" title="Old chats" hint="Delete chats nobody has opened for this long. Pinned chats are always kept.">
          <Seg label="Keep old chats" value={dayVal(r.chatsDays)} options={DAYS} onPick={(v) => owner && void save({ chatsDays: v === 'off' ? null : Number(v) })} />
        </Row>
        <Row icon="user" title="Disabled accounts" hint="Delete accounts that stayed disabled this long. Their shared work goes to the owner. Bans are kept.">
          <Seg label="Keep disabled accounts" value={dayVal(r.disabledDays)} options={DAYS} onPick={(v) => owner && void save({ disabledDays: v === 'off' ? null : Number(v) })} />
        </Row>
      </ul>
      <div className="row gap6" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        <span className="faint grow" style={{ fontSize: 13 }}>
          {any ? <>Runs once a day. Due now: <b>{pv.chats}</b> chat{pv.chats === 1 ? '' : 's'}, <b>{pv.accounts}</b> account{pv.accounts === 1 ? '' : 's'}.</> : 'Everything is kept. Nothing is deleted by itself.'}
          {r.lastRun && <> Last run <When ms={r.lastRun} />{r.lastResult && ` (removed ${r.lastResult.chats} chats, ${r.lastResult.accounts} accounts)`}.</>}
        </span>
        {owner && any ? <button className="btn ghost sm" disabled={busy || (!pv.chats && !pv.accounts)} onClick={() => void run()}>{busy ? <Spinner /> : null}Run now</button> : null}
      </div>
    </section>
  );
}

/** Data & safety → Admin access: admin tools only after a passkey sign-in. Owner only. */
export function AdminAccess({ me }: { me: Me }) {
  const toast = useToast();
  const p = usePolicy();
  if (!p.data) return <HexLoad label="Loading…" rows={1} />;
  const owner = me.user.role === 'owner', on = p.data.passkeyOnly;
  const onPasskey = p.data.sessionMethod === 'passkey';
  const flip = async (v: boolean) => {
    if (!(await ensureStepUp())) return;
    try { await put('/api/admin/passkey-only', { on: v }); toast({ kind: 'done', title: v ? 'Admins now need a passkey' : 'Passkey rule off' }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  return (
    <section className="card pad">
      <ul className="rows">
        <Row icon="passkey" title="Admins must sign in with a passkey" hint="Admin tools refuse a password sign-in. Everyday chat still works. The owner can also get in with a recovery code.">
          <Switch label={on ? 'On' : 'Off'} on={on} disabled={!owner || (!on && !onPasskey)} onChange={(v) => void flip(v)} />
        </Row>
      </ul>
      {owner && !on && !onPasskey && <p className="faint" style={{ margin: '8px 0 0 34px', fontSize: 13 }}>You signed in without a passkey. Sign in with one first, so this can’t lock you out.</p>}
      {!owner && <p className="faint" style={{ margin: '8px 0 0 34px', fontSize: 13 }}>Only the owner can change this.</p>}
    </section>
  );
}

/** AI & usage → Reports: CSV downloads and the weekly summary in the Inbox. */
export function Reports() {
  const toast = useToast();
  const p = usePolicy();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  if (!p.data) return <HexLoad label="Loading…" rows={1} />;
  const w = p.data.weekly;
  const csv = (by: string) => `/api/admin/usage?format=csv&by=${by}&days=${days}`;
  return (
    <section className="card pad">
      <ul className="rows">
        <Row icon="download" title="Download usage" hint="Spreadsheet files with counts only, never what anyone asked.">
          <Seg label="Period" value={days} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} onPick={setDays} />
        </Row>
      </ul>
      <div className="row gap6" style={{ flexWrap: 'wrap', padding: '4px 0 8px 34px' }}>
        <a className="btn ghost sm" href={csv('person')} download><Icon name="download" />By person</a>
        <a className="btn ghost sm" href={csv('day')} download><Icon name="download" />By day</a>
        <a className="btn ghost sm" href={csv('ai')} download><Icon name="download" />By AI</a>
      </div>
      <ul className="rows">
        <Row icon="inbox" title="Weekly summary" hint={w.on ? `Requests, failures and the busiest AIs in every admin’s Inbox once a week.${w.last ? ' Next one about 7 days after the last.' : ''}` : 'Off. Turn it on to get a short report in your Inbox every week.'}>
          <Switch label={w.on ? 'On' : 'Off'} on={w.on} onChange={(v) => void put('/api/admin/weekly', { on: v }).then(() => { toast({ kind: 'done', title: v ? 'Weekly summary on' : 'Weekly summary off' }); p.reload(); }, (e) => toast({ kind: 'fail', title: message(e) }))} />
        </Row>
      </ul>
    </section>
  );
}
