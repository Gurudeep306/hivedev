// Scout on Home: you write what you want, Scout does the rest and writes back here, one short line at a time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { get, message, patch, post } from '../api';
import { useLive } from '../live';
import { Icon, St } from './icons';
import { Spinner, useToast } from './kit';

/** File paths and code names in Scout's words (src/cart.js, total()) read as code. */
const CODE = /((?:[\w.-]+\/)*[\w-]+\.(?:[jt]sx?|mjs|cjs|py|go|rs|rb|java|kt|swift|css|scss|html|json|ya?ml|toml|md|sql|sh)\b|\b[A-Za-z_$][\w$]*\(\))/g;
const rich = (t: string) => t.split(CODE).map((part, i) => (i % 2 ? <code key={i} className="inline-code">{part}</code> : part));

export type ScoutSettings = { on: boolean; autoStart: boolean; maxActive: number; perDay: number };
type Ref = { runId?: string; projectId?: string; workOrderId?: string; playbookId?: string; choices?: { id: string; label: string }[]; pending?: string; tone?: 'done' | 'need' | 'fail' | 'work' };
type Msg = { id: string; role: 'you' | 'scout' | 'step'; text: string; ref: Ref | null; at: number };
type ScoutData = { settings: ScoutSettings; messages: Msg[]; active: { id: string; title: string; stage: string; state: string; note: string | null }[] };

const TONE: Record<string, 'done' | 'need' | 'fail' | 'live'> = { done: 'done', need: 'need', fail: 'fail', work: 'live' };
const EXAMPLES = ['Add discount codes to the cart', 'What’s running right now?', 'Every Monday at 09:00, update the dependencies'];

export function ScoutBox({ canAsk }: { canAsk: boolean }) {
  const toast = useToast();
  const [data, setData] = useState<ScoutData>();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [thinking, setThinking] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(() => { get<ScoutData>('/api/scout').then(setData, () => undefined); }, []);
  useEffect(load, [load]);
  useLive(useCallback((t, p) => {
    if (t !== 'scout.message') return;
    const m = p.data as Msg;
    setData((d) => d && !d.messages.some((x) => x.id === m.id) ? { ...d, messages: [...d.messages, m].slice(-100) } : d);
    if (m.role === 'scout') setThinking(false);
    if (m.ref?.runId) load();
  }, [load]));
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [data?.messages.length, thinking]);

  const send = async (body: { text: string; projectId?: string; replyTo?: string }) => {
    setSending(true);
    try { await post('/api/scout', body); setText(''); setThinking(true); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); }
    finally { setSending(false); }
  };
  const turnOn = async () => {
    try { const r = await patch<{ settings: ScoutSettings }>('/api/scout/settings', { on: true }); setData((d) => d && { ...d, settings: r.settings }); toast({ kind: 'done', title: 'Scout is on' }); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };

  if (!data) return <section className="card pad scout" aria-label="Scout"><div className="sec-h"><h2><Icon name="agents" />Scout</h2></div><p className="faint" style={{ margin: 0 }}>Waking Scout…</p></section>;
  const msgs = data.messages.slice(-40);
  const lastQuestion = [...msgs].reverse().find((m) => m.role === 'scout');
  return (
    <section className="card pad scout" aria-label="Scout">
      <div className="sec-h">
        <h2><Icon name="agents" />Scout</h2>
        <span className="faint" style={{ fontSize: 13 }}>{data.settings.on ? <><St kind="live" /> On · asks you before anything is merged</> : 'Off'} · <Link to="/settings/scout">Settings</Link></span>
      </div>
      {!data.settings.on && (
        <div className="scout-off">
          <p style={{ margin: 0 }}>Tell Scout what you want in plain words. It picks the project, writes the Work Order, starts the run with your agents, fixes failing tests, and comes back to you to merge.</p>
          {canAsk && <button className="btn primary" onClick={() => void turnOn()}>Turn Scout on</button>}
        </div>
      )}
      {msgs.length > 0 && (
        <div className="scout-log" role="log" aria-live="polite">
          {msgs.map((m) => (
            <div key={m.id} className={`scout-msg ${m.role}`}>
              {m.role === 'step' ? <><St kind={TONE[m.ref?.tone ?? 'work'] ?? 'live'} /><span>{rich(m.text)}</span></> : <p>{rich(m.text)}</p>}
              {m.role !== 'you' && (m.ref?.runId || m.ref?.workOrderId || m.ref?.playbookId || m.ref?.choices) && (
                <div className="scout-acts">
                  {m.ref.choices && m.id === lastQuestion?.id && m.ref.pending && m.ref.choices.map((c) => <button key={c.id} className="btn ghost sm" disabled={sending} onClick={() => void send({ text: c.label, projectId: c.id, replyTo: m.id })}>{c.label}</button>)}
                  {m.ref.runId && m.ref.tone === 'need' && /ready to merge/.test(m.text) && <Link className="btn primary sm" to={`/review/${m.ref.runId}`}>Review &amp; merge<Icon name="arrow" /></Link>}
                  {m.ref.runId && m.role === 'scout' && <Link className="btn quiet sm" to={`/runs/${m.ref.runId}`}>Open run</Link>}
                  {m.ref.workOrderId && <Link className="btn ghost sm" to={`/work/${m.ref.workOrderId}`}>Read the Work Order</Link>}
                  {m.ref.playbookId && <Link className="btn quiet sm" to={`/playbooks/${m.ref.playbookId}`}>Open Playbook</Link>}
                </div>
              )}
            </div>
          ))}
          {thinking && <div className="scout-msg step"><Spinner /><span>Scout is thinking…</span></div>}
          <div ref={end} />
        </div>
      )}
      {canAsk && data.settings.on && (
        <form className="scout-ask" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 2) void send({ text: text.trim() }); }}>
          <textarea className="input" rows={2} value={text} maxLength={4000} placeholder="What should the bees do? e.g. “Add discount codes to the shop cart”" aria-label="Message to Scout"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim().length >= 2) void send({ text: text.trim() }); } }} />
          <button className="btn primary" disabled={sending || text.trim().length < 2}>{sending ? <Spinner /> : <Icon name="arrow" />}Send</button>
        </form>
      )}
      {canAsk && data.settings.on && msgs.length === 0 && (
        <div className="scout-examples">{EXAMPLES.map((x) => <button key={x} className="btn quiet sm" onClick={() => setText(x)}>{x}</button>)}</div>
      )}
    </section>
  );
}
