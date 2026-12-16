import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useLive } from '../live';
import { del, message, post } from '../api';
import { Icon, St } from '../ui/icons';
import { Banner, CopyBox, Dialog, Field, Spinner, useToast } from '../ui/kit';
import { useLoad } from './Settings';
import { Walkthrough } from '../ui/Walkthrough';
import { LimitMeters, type PlanLimit } from '../ui/limits';
import { planSteps } from '../guides/guides';
import { Logo } from '../ui/Logo';

type Cli = 'claude' | 'codex' | 'antigravity';
export type Plan = { bridgeId: string; bridgeName: string; online: boolean; id: string; cli: Cli; label: string; installed: boolean; signedIn: 'yes' | 'no' | 'unknown'; version: string | null; detail: string | null; limits?: PlanLimit[]; limitsAt?: number | null };
type Plans = { bridges: { id: string; name: string; online: boolean }[]; plans: Plan[] };
type Login = { state: 'working' | 'open' | 'paste' | 'done' | 'failed'; url?: string; code?: string; text?: string };

export const CLIS: Record<Cli, { name: string; mono: string; plans: string; program: string; install: string }> = {
  claude: { name: 'Claude', mono: 'Cl', plans: 'Pro, Max, Team or Enterprise', program: 'Claude Code', install: 'npm install -g @anthropic-ai/claude-code' },
  codex: { name: 'ChatGPT · Codex', mono: 'Cx', plans: 'Plus, Pro, Business or Enterprise', program: 'Codex', install: 'npm install -g @openai/codex' },
  antigravity: { name: 'Google AI · Antigravity', mono: 'Ag', plans: 'Google AI Pro or Ultra', program: 'Antigravity', install: 'Get the Antigravity CLI from antigravity.google' },
};

/**
 * Your own Claude, ChatGPT and Google AI plan accounts, as many as you have, used from any device.
 * The real programs run on your own computer or Codespace (your Bridge); you sign in to each with your own account.
 */
export function PlanAccounts({ canAdd }: { canAdd: boolean }) {
  const toast = useToast();
  const p = useLoad<Plans>('/api/plans');
  const [adding, setAdding] = useState(false);
  const [signing, setSigning] = useState<Plan>();
  const [busy, setBusy] = useState<string>();
  useLive(useCallback((t: string) => { if (t === 'bridge.plans' || t === 'bridge.online' || t === 'bridge.offline' || t === 'bridge.removed') p.reload(); }, [p.reload])); // eslint-disable-line react-hooks/exhaustive-deps

  const bridges = p.data?.bridges ?? [];
  const plans = p.data?.plans ?? [];
  const online = bridges.filter((b) => b.online);
  const refresh = async () => {
    setBusy('check');
    try { await post('/api/plans/check'); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const remove = async (x: Plan) => {
    if (!confirm(`Remove ${CLIS[x.cli].name} · ${x.label}? Its sign-in on ${x.bridgeName} is deleted too.`)) return;
    setBusy(x.id);
    try { await del(`/api/plans/${x.bridgeId}/${x.id}`); toast({ kind: 'done', title: 'Removed' }); p.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };

  return (
    <section className="card pad plan-accts" aria-labelledby="plans-h">
      <div className="row between center-y wrap gap8">
        <div>
          <h2 id="plans-h" className="h2">Your plan accounts</h2>
          <p className="faint" style={{ margin: '4px 0 0' }}>Chat with your own Claude, ChatGPT and Google AI plans from any device. Add as many accounts as you have, and pick one in the chat.</p>
        </div>
        <div className="row gap8">
          {plans.length > 0 && <button className="btn quiet sm" disabled={busy === 'check' || !online.length} onClick={() => void refresh()}>{busy === 'check' && <Spinner />}Check</button>}
          {canAdd && bridges.length > 0 && <button className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" />Add account</button>}
        </div>
      </div>

      {!p.data ? null : bridges.length === 0 ? (
        <div className="learn">
        <ol className="plan-how">
          <li><b>Pick where your accounts live.</b><span className="faint">Your own computer, a free GitHub Codespace (works with your laptop off), or any server. Hive’s server never holds your logins.</span></li>
          <li><b>Connect it to Hive.</b><span className="faint">One command. It dials out to Hive; nothing on it is opened to the internet.</span></li>
          <li><b>Add your accounts and sign in here.</b><span className="faint">Hive shows each company’s own sign-in page. Then use them in any chat, anywhere.</span></li>
          <li className="plan-how-go"><span className="row gap8 wrap"><a className="btn primary sm" href="#box-h"><Icon name="cloud" size={14} />Use a cloud box</a><Link className="btn sm" to="/bridges">Use my own computer</Link></span></li>
        </ol>
        <Walkthrough title="Add a plan account" steps={planSteps()} />
        </div>
      ) : plans.length === 0 ? (
        <div className="learn">
          <p className="faint" style={{ margin: 0, flex: '1 1 280px' }}>No accounts yet. {canAdd && <button className="linkish" onClick={() => setAdding(true)}>Add your first one</button>}</p>
          <Walkthrough title="Add a plan account" steps={planSteps()} />
        </div>
      ) : (
        <ul className="plan-list">
          {plans.map((x) => {
            const ok = x.online && x.installed && x.signedIn === 'yes';
            const state = !x.online ? `${x.bridgeName} is offline` : !x.installed ? `${CLIS[x.cli].program} isn’t installed on ${x.bridgeName}` : x.signedIn === 'yes' ? `Signed in · on ${x.bridgeName}` : `Not signed in · on ${x.bridgeName}`;
            return (
              <li key={`${x.bridgeId}:${x.id}`}>
                <Logo of={`plan:${x.cli}`} size={32} />
                <div className="grow">
                  <b>{CLIS[x.cli].name} · {x.label}</b>
                  <small className="faint state"><St kind={ok ? 'done' : !x.online ? 'need' : 'warn'} />{state}{x.version ? ` · ${CLIS[x.cli].program} ${x.version}` : ''}</small>
                  {ok && <LimitMeters limits={x.limits ?? []} />}
                  {x.online && !x.installed && <CopyBox value={CLIS[x.cli].install} label="install command" />}
                </div>
                <div className="row gap8">
                  {x.online && x.installed && x.signedIn !== 'yes' && canAdd && <button className="btn primary sm" onClick={() => setSigning(x)}>Sign in</button>}
                  {ok && <Link className="btn ghost sm" to="/">Use in chat</Link>}
                  {ok && canAdd && <button className="btn quiet sm" onClick={() => setSigning(x)}>Sign in again</button>}
                  {canAdd && <button className="btn quiet sm icon-only" aria-label={`Remove ${CLIS[x.cli].name} · ${x.label}`} disabled={busy === x.id || !x.online} onClick={() => void remove(x)}><Icon name="x" /></button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {p.data && bridges.length > 0 && <p className="faint plan-fine">Use only your own accounts: each company’s terms apply. Hive never shares an account or switches between them for you; you pick which one answers.</p>}

      {adding && <AddPlan bridges={online} onClose={() => setAdding(false)} onAdded={(x) => { setAdding(false); p.reload(); if (x.installed) setSigning(x); }} />}
      {signing && <SignIn plan={signing} onClose={() => { setSigning(undefined); p.reload(); }} />}
    </section>
  );
}

function AddPlan({ bridges, onClose, onAdded }: { bridges: { id: string; name: string }[]; onClose: () => void; onAdded: (p: Plan) => void }) {
  const toast = useToast();
  const [cli, setCli] = useState<Cli>('claude');
  const [label, setLabel] = useState('');
  const [bridgeId, setBridgeId] = useState(bridges[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const r = await post<{ plan: Plan }>('/api/plans', { bridgeId, cli, label: label.trim() || 'Main' });
      const b = bridges.find((x) => x.id === bridgeId);
      onAdded({ ...r.plan, bridgeId, bridgeName: b?.name ?? 'Bridge', online: true });
    } catch (e) { toast({ kind: 'fail', title: message(e) }); setBusy(false); }
  };
  return (
    <Dialog open title="Add a plan account" onClose={onClose} footer={<><button className="btn quiet" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !bridgeId} onClick={() => void add()}>{busy && <Spinner />}Add and sign in</button></>}>
      {!bridges.length ? <Banner kind="warn" title="Your Bridge is offline">Start it on its computer (hive-bridge start), then add the account.</Banner> : (
        <div className="vstack">
          <div className="plan-pick" role="radiogroup" aria-label="Which plan">
            {(Object.keys(CLIS) as Cli[]).map((k) => (
              <button key={k} role="radio" aria-checked={cli === k} className={`plan-opt${cli === k ? ' on' : ''}`} onClick={() => setCli(k)}>
                <Logo of={`plan:${k}`} size={32} />
                <span><b>{CLIS[k].name}</b><small className="faint">{CLIS[k].plans}</small></span>
              </button>
            ))}
          </div>
          <Field id="plan-label" label="Name" hint="So you can tell your accounts apart, e.g. Work or Personal.">
            <input id="plan-label" className="input" value={label} maxLength={40} placeholder="Work" onChange={(e) => setLabel(e.target.value)} />
          </Field>
          {bridges.length > 1 && (
            <Field id="plan-bridge" label="Runs on">
              <select id="plan-bridge" className="input" value={bridgeId} onChange={(e) => setBridgeId(e.target.value)}>{bridges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** The company's own sign-in, step by step: open their page, sign in, paste the code back. */
function SignIn({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const [loginId, setLoginId] = useState<string>();
  const [st, setSt] = useState<Login>({ state: 'working' });
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string>();
  const [sending, setSending] = useState(false);
  const c = CLIS[plan.cli];

  const start = useCallback(async () => {
    setErr(undefined); setSt({ state: 'working' }); setCode('');
    try { setLoginId((await post<{ loginId: string }>(`/api/plans/${plan.bridgeId}/${plan.id}/login`)).loginId); } catch (e) { setSt({ state: 'failed', text: message(e) }); }
  }, [plan.bridgeId, plan.id]);
  useEffect(() => { void start(); }, [start]);

  useLive(useCallback((t: string, p: { data: any }) => {
    if (t !== 'bridge.event') return;
    const e = p.data?.event;
    if (e?.kind !== 'login' || e.sessionId !== loginId) return;
    setSt((old) => ({ state: e.state === 'working' && old.state === 'open' ? 'open' : e.state, url: e.url ?? old.url, code: e.code ?? old.code, text: e.text }));
    if (e.state !== 'working') setSending(false);
  }, [loginId]));

  const paste = async () => {
    if (!loginId) return;
    setSending(true); setErr(undefined);
    try { await post(`/api/plans/${plan.bridgeId}/paste`, { loginId, code }); } catch (e) { setErr(message(e)); setSending(false); }
  };
  const step = st.state === 'done' ? 3 : st.state === 'paste' ? 2 : st.url ? 1 : 0;

  return (
    <Dialog open title={`Sign in: ${c.name} · ${plan.label}`} onClose={onClose} footer={st.state === 'done' ? <button className="btn primary" onClick={onClose}>Done</button> : <button className="btn quiet" onClick={onClose}>Close</button>}>
      <ol className="signin-steps" aria-live="polite">
        <li className={step > 0 ? 'done' : 'now'}>
          <span className="dot">{step > 0 ? <Icon name="check" size={14} /> : st.state === 'failed' ? '!' : <Spinner />}</span>
          <div><b>Start {c.program} on {plan.bridgeName}</b>{step === 0 && st.state !== 'failed' && <small className="faint">Asking it for a sign-in page…</small>}</div>
        </li>
        <li className={step > 1 || st.state === 'done' ? 'done' : step === 1 ? 'now' : ''}>
          <span className="dot">{step > 1 ? <Icon name="check" size={14} /> : '2'}</span>
          <div>
            <b>Sign in on {c.name}’s own page</b>
            {st.url && step <= 2 && (
              <div className="vstack" style={{ gap: 8, marginTop: 8 }}>
                <small className="faint">Use the account you want for “{plan.label}”. It’s {new URL(st.url).host}: check the address before you type your password.</small>
                <a className="btn primary sm" style={{ alignSelf: 'flex-start' }} href={st.url} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size={14} />Open sign-in page</a>
                {st.code && <><small className="faint">Type this code on that page:</small><CopyBox value={st.code} label="sign-in code" /></>}
                {st.code && st.state === 'open' && <small className="faint"><Spinner /> Waiting for you to finish on that page…</small>}
              </div>
            )}
          </div>
        </li>
        {(plan.cli !== 'codex' || st.state === 'paste') && (
          <li className={st.state === 'done' ? 'done' : st.state === 'paste' ? 'now' : ''}>
            <span className="dot">{st.state === 'done' ? <Icon name="check" size={14} /> : '3'}</span>
            <div>
              <b>Paste the code it gives you</b>
              {st.state === 'paste' && (
                <form className="row gap8 wrap" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void paste(); }}>
                  <input className="input grow" aria-label="Code from the sign-in page" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste code" />
                  <button className="btn primary" disabled={!code.trim() || sending}>{sending && <Spinner />}Sign in</button>
                </form>
              )}
              {err && <small className="err"><St kind="fail" />{err}</small>}
            </div>
          </li>
        )}
      </ol>
      {st.state === 'done' && <Banner kind="info" title="Signed in">Pick “{c.name} · {plan.label}” in any chat, on any device.</Banner>}
      {st.state === 'failed' && <Banner kind="warn" title="Sign-in didn’t finish" action={<button className="btn sm" onClick={() => void start()}>Try again</button>}>{st.text ?? 'Try again.'}</Banner>}
      <details className="plan-alt">
        <summary>Or sign in on {plan.bridgeName} itself</summary>
        <p className="faint">In a terminal there, run this and follow {c.program}’s own steps:</p>
        <CopyBox value={`hive-bridge plans login ${plan.id}`} label="command" />
      </details>
    </Dialog>
  );
}
