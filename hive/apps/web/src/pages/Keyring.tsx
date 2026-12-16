import { useCallback, useEffect, useMemo, useState } from 'react';
import { enrollLock, passkeyError, prfSupported, unlockKeys } from '../passkey';
import { dayClock, zoneOf } from '../fmt';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { useLive } from '../live';
import { del, get, message, patch, post, put, api, type Me } from '../api';
import { COST_LABEL, TRAINING_LABEL, usd } from '../fmt';
import { Icon, St } from '../ui/icons';
import { ago, Banner, CopyBox, Dialog, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { RestingBee } from '../ui/Bees';
import { useLoad } from './Settings';
import { PlanAccounts } from './PlanAccounts';
import { CloudBox } from './CloudBox';
import { Walkthrough } from '../ui/Walkthrough';
import { keySteps } from '../guides/guides';
import '../styles/keyring.css';
import { Logo } from '../ui/Logo';

export type Terms = { status: 'ok' | 'caution' | 'blocked'; checkedOn: string | null; summary: string; privacy?: string | null; sources: { label: string; url: string }[]; stale: boolean };
export type Provider = { id: string; name: string; mono: string; group: string; cost: string; auth: 'bridge' | 'api-key' | 'oauth'; fuel: string; training: string; keyUrl?: string; note?: string; aka?: string[]; freeTier: boolean; costsMoney: boolean; terms: Terms | null; new?: boolean };
export type Entry = {
  id: string; provider: string; name: string; mono: string; group: string; cost: string; training: string; auth: string; label: string; plan: string | null; hint: string | null; vaultItemId: string | null; locked: boolean;
  position: number; enabled: boolean; monthlyCapUsd: number | null; dailyRequestCap: number | null; allowPaidModels: boolean; model?: string | null;
  status: 'ok' | 'failing' | 'unknown' | 'waiting'; statusDetail: string | null; checkedAt: number | null; expiresAt: number | null; terms: string | null;
  shares?: { teamId: string; team: string; slug: string }[]; shareBlock?: string | null;
};
type SharedKey = { id: string; provider: string; name: string; mono: string; label: string; by: string; team: string; status: Entry['status'] };
// Free to start: each takes a minute, with a walkthrough. Order: fastest sign-up first.
const START_FREE: [string, string][] = [['openrouter', 'Sign in, no key to copy. Dozens of free models.'], ['groq', 'Very fast answers on a free account.'], ['gemini', 'Google’s models with a free daily allowance.'], ['cerebras', 'Very fast open models on a free tier.']];
const GROUPS: [string, string, string][] = [
  ['membership', 'Memberships', 'Plans you already pay for. Your login stays on your machine; your Bridge runs each plan’s own agent.'],
  ['openrouter', 'OpenRouter', 'Many models, one account. Free models cost nothing.'],
  ['free', 'Free tiers', 'Best effort. May use prompts for training, so private projects skip them.'],
  ['coding-plan', 'Coding plans', 'Subscription plans with an API key. Check each plan’s tool rules.'],
  ['paid', 'Paid APIs', 'Cost money per request. They start turned off.'],
  ['custom', 'Other', 'Any OpenAI-compatible server.'],
  ['search', 'Web search', 'Lets Scout look things up and show sources. Free monthly allowances; without one, Hive tries free searches that need no key.'],
];
const STATUS: Record<Entry['status'], { st: 'done' | 'fail' | 'warn' | 'need'; text: string }> = {
  ok: { st: 'done', text: 'Working' }, failing: { st: 'fail', text: 'Failing' }, unknown: { st: 'warn', text: 'Not checked' }, waiting: { st: 'need', text: 'Waiting for Bridge' },
};

export function TermsNote({ p }: { p: Provider }) {
  const t = p.terms;
  return (
    <div className={`terms ${t?.status ?? 'caution'}`}>
      <div className="row between"><b><Icon name="info" />Terms card</b>
        <span className="faint">{t?.checkedOn ? `Checked ${new Date(t.checkedOn).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Not checked yet'}{t?.stale && t.checkedOn ? ' · re-check due' : ''}</span></div>
      <p>{t?.summary ?? 'No terms card yet.'}</p>
      {t?.privacy && <p><b>Privacy:</b> {t.privacy}</p>}
      {!!t?.sources.length && <p className="links">{t.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a>)}</p>}
    </div>
  );
}

export function Keyring() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const cat = useLoad<{ providers: Provider[]; paidAllowed: boolean }>('/api/catalog');
  const kr = useLoad<{ entries: Entry[] }>('/api/keyring');
  const lock = useLoad<LockState>('/api/lock');
  const [adding, setAdding] = useState<boolean | Provider>(false);
  const shared = useLoad<{ shared: SharedKey[] }>('/api/keyring/shared');
  const [edit, setEdit] = useState<Entry>();
  const [tryOn, setTryOn] = useState<Entry>();
  const [replace, setReplace] = useState<Entry>();
  const [busy, setBusy] = useState<string>();
  const canAdd = me.user.role !== 'viewer';
  const entries = kr.data?.entries ?? [];
  const pmap = useMemo(() => new Map((cat.data?.providers ?? []).map((p) => [p.id, p])), [cat.data]);
  useLive(useCallback((t) => { if (t === 'keyring.changed') kr.reload(); }, [kr.reload])); // eslint-disable-line react-hooks/exhaustive-deps
  // “Add to Hive” on the Models page opens the add form for that source (/keyring?add=groq).
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const id = params.get('add');
    if (!id || !cat.data) return;
    const p = cat.data.providers.find((x) => x.id === id);
    if (p && canAdd) setAdding(p);
    const q = new URLSearchParams(params); q.delete('add'); setParams(q, { replace: true });
  }, [params, setParams, cat.data, canAdd]);

  const act = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { await fn(); if (done) toast({ kind: 'done', title: done }); kr.reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = entries.map((e) => e.id); const j = i + d;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void act('order', () => post('/api/keyring/order', { ids }));
  };

  return (
    <>
      <div className="page-h">
        <div><h1>Your AIs</h1><p className="lede">Your plans and keys, in the order Hive tries them. It skips any that are off, failing or over their cap.</p></div>
        {canAdd && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />Add source</button>}
      </div>
      <div className="vstack">
        {cat.data && !cat.data.paidAllowed && entries.some((e) => e.cost === 'pay-per-use') && <Banner kind="info" title="₹0 guard is on">Paid sources stay off until the owner allows them in the Control Room.</Banner>}
        {lock.data && entries.some((e) => e.vaultItemId) && <PasskeyLock lock={lock.data} passkeys={me.passkeys} tz={zoneOf(me)} onChange={() => { lock.reload(); kr.reload(); }} />}
        {kr.data && cat.data && canAdd && <StartFree providers={cat.data.providers} entries={entries} onPick={(p) => setAdding(p)} />}
        {!kr.data ? <HexLoad label="Loading your AIs…" /> : entries.length === 0 ? (
          <section className="card pad empty-ring">
            <RestingBee />
            <b>No AIs connected yet</b>
            <p className="faint">Start with a membership you already pay for, or connect OpenRouter to use free models today.</p>
            {canAdd && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" />Add source</button>}
          </section>
        ) : (
          <ol className="ring" aria-label="Sources in routing order">
            {entries.map((e, i) => {
              const s = STATUS[e.status];
              return (
                <li key={e.id} className={`ktag${e.enabled ? '' : ' off'}`}>
                  <span className="hole" aria-hidden="true">{i + 1}</span>
                  <Logo of={[e.provider, e.name]} size={32} />
                  <div className="grow">
                    <div className="row gap8 center-y wrap"><b>{e.name}</b><span className="faint">· {e.label}</span>{!e.enabled && <span className="chip">Off</span>}</div>
                    <small className="faint">
                      <span className="state"><St kind={s.st} />{e.status === 'ok' ? s.text : e.statusDetail ?? s.text}</span>
                      {e.hint && <> · <span className="mono">{e.hint}</span></>}
                      {e.dailyRequestCap != null && <> · {e.dailyRequestCap}/day cap</>}
                      {e.monthlyCapUsd != null && <> · {usd(e.monthlyCapUsd)}/month cap</>}
                      {e.expiresAt && <> · <span className={e.expiresAt - Date.now() < 7 * 864e5 ? 'warn-text' : undefined}>{e.expiresAt <= Date.now() ? 'expired' : 'expires'} {new Date(e.expiresAt).toLocaleDateString()}</span></>}
                    </small>
                    <div className="labels">
                      <span className={`tag cost-${e.cost}`}>{COST_LABEL[e.cost] ?? e.cost}</span>
                      <span className="tag">{TRAINING_LABEL[e.training] ?? e.training}</span>
                      {e.provider === 'openrouter' && <span className="tag">{e.allowPaidModels ? 'Paid models allowed' : 'Free models only'}</span>}
                      {e.terms && e.terms !== 'ok' && <span className="tag warn">Terms: {e.terms}</span>}
                      {e.locked && <span className="tag lock"><Icon name="lock" />Locked with passkey</span>}
                      {(e.shares ?? []).map((x) => <span key={x.teamId} className="tag share"><Icon name="team" />Shared with {x.team}</span>)}
                    </div>
                  </div>
                  <div className="ktag-actions">
                    <button className="btn quiet sm icon-only" aria-label={`Move ${e.name} up`} disabled={i === 0 || !!busy} onClick={() => move(i, -1)}><Icon name="up" /></button>
                    <button className="btn quiet sm icon-only" aria-label={`Move ${e.name} down`} disabled={i === entries.length - 1 || !!busy} onClick={() => move(i, 1)}><Icon name="down" /></button>
                    {e.auth === 'bridge' ? <Link className="btn ghost sm" to={e.status === 'waiting' ? '/bridges' : '/agents'}>{e.status === 'waiting' ? 'Bridge' : 'Agents'}</Link> : <button className="btn ghost sm" onClick={() => setTryOn(e)}>Try</button>}
                    {e.auth !== 'bridge' && <button className="btn quiet sm" disabled={busy === e.id} onClick={() => void act(e.id, () => post(`/api/keyring/${e.id}/check`), 'Checked')}>{busy === e.id ? <Spinner /> : null}Check</button>}
                    <button className="btn quiet sm" onClick={() => setEdit(e)}>Settings</button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {(shared.data?.shared.length ?? 0) > 0 && (
          <section className="card pad shared-keys">
            <h2 className="card-t">Shared with you</h2>
            <p className="faint">Teammates shared these with your team. Auto uses them after your own; their owner’s limits and ₹0 guard apply. You never see the keys.</p>
            <ul className="sk-list">
              {shared.data!.shared.map((x) => (
                <li key={x.id}>
                  <Logo of={[x.provider, x.name]} size={32} />
                  <span className="grow"><b>{x.name}</b><span className="faint"> · {x.label}</span><small className="faint">Shared by {x.by} with {x.team}</small></span>
                  <span className="state"><St kind={STATUS[x.status].st} />{STATUS[x.status].text}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {kr.data && cat.data && <NewThisWeek providers={cat.data.providers} entries={entries} onPick={canAdd ? (p) => setAdding(p) : undefined} />}
        <PlanAccounts canAdd={canAdd} />
        <CloudBox canAdd={canAdd} isAdmin={me.user.role === 'owner' || me.user.role === 'admin'} />
        <Secrets />
      </div>
      {adding && cat.data && <AddSource providers={cat.data.providers} paidAllowed={cat.data.paidAllowed} initial={typeof adding === 'object' ? adding : undefined} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); kr.reload(); }} />}
      {edit && <EntrySettings e={edit} p={pmap.get(edit.provider)} paidAllowed={!!cat.data?.paidAllowed} lock={lock.data} onLock={() => { lock.reload(); kr.reload(); }} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); kr.reload(); }} onReplace={() => { setReplace(edit); setEdit(undefined); }} />}
      {tryOn && <TryPrompt e={tryOn} onClose={() => { setTryOn(undefined); kr.reload(); }} />}
      {replace && <ReplaceKey e={replace} onClose={() => setReplace(undefined)} onDone={() => { setReplace(undefined); kr.reload(); }} />}
    </>
  );
}

type Filter = 'all' | 'free' | 'plans' | 'paid' | 'search';
const FILTERS: [Filter, string][] = [['all', 'All'], ['free', 'Free'], ['plans', 'Plans'], ['paid', 'Pay as you go'], ['search', 'Web search']];
type Guess = { provider: string | null; name?: string; guesses: string[]; ok?: boolean; detail?: string | null; costsMoney?: boolean; models?: number; freeModels?: number; sample?: string[] };

/** Steps to get a key, shown when you pick a source. */
function KeySteps({ p }: { p: Provider }) {
  if (!p.keyUrl) return null;
  const host = new URL(p.keyUrl).host;
  return (
    <div className="learn">
    <ol className="key-steps">
      <li><span>Open <b>{host}</b> and sign in{p.freeTier ? ' (free account)' : ''}.</span><a className="btn sm" href={p.keyUrl} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size={14} />Open {host}</a></li>
      <li><span>Create a new key{p.costsMoney ? ', and add credits or a payment method there' : ''}. Copy it.</span></li>
      <li><span>Paste it below. Hive checks it with {p.name} before saving it, sealed with your own key.</span></li>
    </ol>
    <Walkthrough title={`Get a ${p.name} key`} steps={keySteps({ id: p.id, name: p.name, keyUrl: p.keyUrl, freeTier: p.freeTier, costsMoney: p.costsMoney })} />
    </div>
  );
}

/** Free ways to start, each a minute with a walkthrough. Hidden once two free sources are connected. */
function StartFree({ providers, entries, onPick }: { providers: Provider[]; entries: Entry[]; onPick: (p: Provider) => void }) {
  const have = new Set(entries.map((e) => e.provider));
  const list = START_FREE.map(([id, line]) => ({ p: providers.find((x) => x.id === id), line })).filter((x): x is { p: Provider; line: string } => !!x.p);
  if (list.filter((x) => have.has(x.p.id)).length >= 2 || !list.length) return null;
  return (
    <section className="card pad start-free">
      <div className="sf-head"><span className="sf-ico" aria-hidden="true"><Icon name="wand" size={18} /></span><div><h2 className="card-t">Start free</h2><p className="faint">Add one or two of these. Each takes about a minute, and Auto switches between them when one runs out.</p></div></div>
      <ul className="sf-grid">
        {list.map(({ p, line }) => (
          <li key={p.id}>
            <button type="button" className="sf-card" disabled={have.has(p.id)} onClick={() => onPick(p)}>
              <Logo of={[p.id, p.name]} size={32} />
              <span className="sf-txt"><b>{p.name}</b><small>{line}</small></span>
              {have.has(p.id) ? <span className="sf-done"><Icon name="check" size={14} />Added</span> : <span className="sf-go">Add<Icon name="arrow" size={14} /></span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddSource({ providers, paidAllowed, onClose, onAdded, initial }: { providers: Provider[]; paidAllowed: boolean; onClose: () => void; onAdded: () => void; initial?: Provider }) {
  const toast = useToast();
  const [p, setP] = useState<Provider | undefined>(initial);
  const [f, setF] = useState({ label: '', secret: '', plan: '', baseUrl: '', dailyRequestCap: '' });
  const [or, setOr] = useState({ limitUsd: '', expiration: '90-days', paste: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [paste, setPaste] = useState('');
  const [guess, setGuess] = useState<Guess | 'busy'>();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (!p) return;
    setBusy(true); setErr(undefined);
    try {
      await post('/api/keyring', {
        provider: p.id, label: f.label.trim() || undefined, plan: f.plan.trim() || undefined, secret: f.secret.trim() || undefined,
        baseUrl: f.baseUrl.trim() || undefined, dailyRequestCap: f.dailyRequestCap ? Number(f.dailyRequestCap) : undefined,
      });
      toast({ kind: 'done', title: `${p.name} added`, body: p.costsMoney ? 'It starts turned off (₹0 guard).' : undefined });
      onAdded();
    } catch (e) { setErr(message(e)); } finally { setBusy(false); }
  };
  const connect = async () => {
    setBusy(true); setErr(undefined);
    try {
      const r = await post<{ url: string }>('/api/keyring/openrouter/start', { label: f.label.trim() || 'Main', limitUsd: or.limitUsd ? Number(or.limitUsd) : undefined, expiration: or.expiration });
      location.href = r.url;
    } catch (e) { setErr(message(e)); setBusy(false); }
  };

  const footer = p && (
    <>
      <button className="btn quiet" onClick={() => { setP(undefined); setErr(undefined); }}>Back</button>
      {p.auth === 'oauth' && !or.paste
        ? <button className="btn primary" disabled={busy || p.terms?.status === 'blocked'} onClick={() => void connect()}>{busy && <Spinner />}Connect with OpenRouter<Icon name="arrow" /></button>
        : <button className="btn primary" disabled={busy || (p.auth !== 'bridge' && !f.secret.trim()) || p.terms?.status === 'blocked'} onClick={() => void save()}>{busy && <Spinner />}{p.auth === 'bridge' ? 'Add membership' : 'Check and add'}</button>}
    </>
  );
  const shown = (x: Provider) => {
    if (filter === 'free' && !(x.freeTier || x.group === 'openrouter')) return false;
    if (filter === 'plans' && !(x.group === 'membership' || x.group === 'coding-plan')) return false;
    if (filter === 'paid' && !x.costsMoney) return false;
    if (filter === 'search' && x.group !== 'search') return false;
    const q = query.trim().toLowerCase();
    return !q || [x.name, x.id, ...(x.aka ?? [])].some((n) => n.toLowerCase().includes(q));
  };
  const detect = async () => {
    setGuess('busy'); setErr(undefined);
    try { setGuess(await post<Guess>('/api/keyring/detect', { secret: paste.trim() })); } catch (e) { setGuess(undefined); setErr(message(e)); }
  };
  const useGuess = (g: Guess) => { const x = providers.find((y) => y.id === g.provider); if (x) { setP(x); setF((v) => ({ ...v, secret: paste.trim() })); } };
  return (
    <Dialog open title={p ? `Add ${p.name}` : 'Add a source'} onClose={onClose} footer={footer} wide>
      {!p ? (
        <div className="col gap12">
          <div className="paste-key">
            <label className="l" htmlFor="pk">Paste any key</label>
            <div className="pk-row">
              <input id="pk" className="input mono grow" type="password" autoComplete="off" spellCheck={false} value={paste} placeholder="gsk_…, xai-…, sk-or-…, AIza…" onChange={(e) => { setPaste(e.target.value); setGuess(undefined); }} onKeyDown={(e) => { if (e.key === 'Enter' && paste.trim().length >= 8) void detect(); }} />
              <button className="btn" disabled={paste.trim().length < 8 || guess === 'busy'} onClick={() => void detect()}>{guess === 'busy' && <Spinner />}Find out whose</button>
            </div>
            {guess && guess !== 'busy' && (guess.provider ? (
              <div className={`pk-out ${guess.ok ? 'ok' : 'bad'}`} role="status">
                <St kind={guess.ok ? 'done' : 'fail'} />
                <div className="grow"><b>{guess.name} key{guess.ok ? ' · it works' : ''}</b>
                  <small>{guess.ok ? `${guess.models} models${guess.freeModels ? `, ${guess.freeModels} free` : ''}${guess.costsMoney ? '. Costs money per request: it’s added turned off.' : '.'}` : guess.detail}</small></div>
                {guess.ok && <button className="btn primary sm" onClick={() => useGuess(guess)}>Add it</button>}
              </div>
            ) : <small className="faint">Hive can’t tell whose key this is from its shape, so it wasn’t sent anywhere. Pick the source below.</small>)}
            {!guess && <small className="faint">Hive works out whose key it is from its shape and checks it only there. Nothing is saved until you add it.</small>}
          </div>
          <div className="cat-tools">
            <label className="cat-search"><Icon name="search" size={16} /><span className="sr-only">Search sources</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search: grok, gpt, qwen, llama…" /></label>
            <div className="seg" role="group" aria-label="Show">
              {FILTERS.map(([k, label]) => <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
            </div>
          </div>
          <div className="catalog">
            {GROUPS.map(([g, title, hint]) => {
              const list = providers.filter((x) => x.group === g && shown(x));
              if (!list.length) return null;
              return (
                <section key={g}>
                  <div className="cat-h"><b>{title}</b><small className="faint">{hint}</small></div>
                  <div className="cat-grid">
                    {list.map((x) => (
                      <button key={x.id} className="cat-item" onClick={() => setP(x)} disabled={x.terms?.status === 'blocked'}>
                        <Logo of={[x.id, x.name]} size={28} />
                        <span className="grow"><b>{x.name}</b><small>{COST_LABEL[x.cost]}{x.terms?.status === 'caution' ? ' · check terms' : ''}</small></span>
                        {x.new && <span className="tag new">New</span>}
                        {x.costsMoney ? <span className="tag cost">Costs money</span> : x.freeTier || x.group === 'openrouter' ? <span className="tag free">Free</span> : null}
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
            {!providers.some(shown) && <p className="faint" style={{ textAlign: 'center' }}>Nothing matches “{query}”. Try “Other OpenAI-compatible” for any server with an OpenAI-style API.</p>}
          </div>
        </div>
      ) : (
        <div className="col gap12">
          {p.note && <p className="faint" style={{ margin: 0 }}>{p.note}</p>}
          {p.costsMoney && <Banner kind="warn" title="This source costs money per request">It’s added turned off, so nothing is spent by surprise. {paidAllowed ? 'To use it, open its Settings here and set a monthly cap.' : 'To use it: an owner turns on paid sources (Admin panel → Server → ₹0 guard), then you set a monthly cap in its Settings.'}</Banner>}
          {p.auth === 'bridge' ? (
            <Field id="pl" label="Plan" hint="For your own reference, e.g. Max 5x. No login is asked for or stored."><input id="pl" className="input" value={f.plan} onChange={set('plan')} autoFocus maxLength={60} /></Field>
          ) : (
            <>
              {!(p.auth === 'oauth' && !or.paste) && <KeySteps p={p} />}
              <Field id="lb" label="Label" hint="To tell keys apart, e.g. Personal."><input id="lb" className="input" value={f.label} onChange={set('label')} placeholder="Main" maxLength={60} autoFocus /></Field>
              {p.auth === 'oauth' && !or.paste ? (
                <>
                  <div className="form-row">
                    <Field id="cap" label="Key credit cap (US$, optional)" hint="Prefilled on OpenRouter; you confirm it there."><input id="cap" className="input" inputMode="decimal" value={or.limitUsd} onChange={(e) => setOr({ ...or, limitUsd: e.target.value.replace(/[^\d.]/g, '') })} placeholder="No cap" /></Field>
                    <Field id="exp" label="Key expires"><select id="exp" className="input" value={or.expiration} onChange={(e) => setOr({ ...or, expiration: e.target.value })}>{['7-days', '30-days', '90-days', '180-days', '1-year', 'never'].map((x) => <option key={x} value={x}>{x.replace('-', ' ')}</option>)}</select></Field>
                  </div>
                  <p className="faint" style={{ margin: 0, fontSize: 13 }}>You’ll sign in on OpenRouter and approve a new key for Hive. Paid models stay off until you allow them. <button className="linkish" onClick={() => setOr({ ...or, paste: true })}>Paste an existing key instead</button></p>
                </>
              ) : (
                <>
                  {p.id === 'custom' && <Field id="bu" label="Base URL" hint="The part before /chat/completions, https only."><input id="bu" className="input mono" value={f.baseUrl} onChange={set('baseUrl')} placeholder="https://example.com/v1" /></Field>}
                  <Field id="sk" label="API key" hint={p.keyUrl ? undefined : 'Checked with the provider before it’s saved, then sealed with your own key.'}>
                    <input id="sk" className="input mono" type="password" autoComplete="off" spellCheck={false} value={f.secret} onChange={set('secret')} />
                  </Field>
                  {p.fuel === 'count' && <Field id="dc" label="Daily request limit (optional)" hint="This provider has no usage API, so Hive counts requests and stops at this number."><input id="dc" className="input" inputMode="numeric" value={f.dailyRequestCap} onChange={(e) => setF({ ...f, dailyRequestCap: e.target.value.replace(/\D/g, '') })} placeholder="No limit" /></Field>}
                  {p.auth === 'oauth' && <button className="linkish" onClick={() => setOr({ ...or, paste: false })}>Connect with OpenRouter instead</button>}
                </>
              )}
            </>
          )}
          <div className="labels"><span className="tag">{COST_LABEL[p.cost]}</span><span className="tag">{TRAINING_LABEL[p.training]}</span>{p.freeTier && <span className="tag">Skipped for private projects</span>}</div>
          <TermsNote p={p} />
          {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
        </div>
      )}
    </Dialog>
  );
}

function EntrySettings({ e, p, paidAllowed, lock, onLock, onClose, onSaved, onReplace }: { e: Entry; p?: Provider; paidAllowed: boolean; lock?: LockState; onLock: () => void; onClose: () => void; onSaved: () => void; onReplace: () => void }) {
  const toast = useToast();
  const [locked, setLocked] = useState(e.locked);
  const [locking, setLocking] = useState(false);
  const canToggleLock = !!lock?.setUp && !!lock.unlockedUntil && !!e.vaultItemId;
  const toggleLock = async (v: boolean) => {
    setLocking(true);
    try { await post(`/api/lock/items/${e.vaultItemId}`, { locked: v }); setLocked(v); toast({ kind: 'done', title: v ? 'Locked with your passkey' : 'Lock removed' }); onLock(); }
    catch (err) { toast({ kind: 'fail', title: message(err) }); } finally { setLocking(false); }
  };
  const day = (ms: number | null) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : '');
  const [f, setF] = useState({ label: e.label, plan: e.plan ?? '', enabled: e.enabled, daily: e.dailyRequestCap?.toString() ?? '', cap: e.monthlyCapUsd?.toString() ?? '', paid: e.allowPaidModels, model: e.model ?? '', expires: day(e.expiresAt) });
  const [teams, setTeams] = useState<{ id: string; name: string }[] | null>(null);
  const [share, setShare] = useState<Set<string>>(() => new Set((e.shares ?? []).map((x) => x.teamId)));
  useEffect(() => { if (e.auth !== 'bridge') get<{ teams: { id: string; name: string }[] }>('/api/teams').then((r) => setTeams(r.teams), () => setTeams([])); }, [e.auth]);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<Model[] | null>(null);
  useEffect(() => {
    if (e.auth === 'bridge') return;
    get<{ models: Model[] }>(`/api/keyring/${e.id}/models`).then((r) => setModels(r.models), () => setModels([]));
  }, [e.id, e.auth]);
  const mayCost = e.cost === 'pay-per-use' || e.provider === 'openrouter';
  const save = async () => {
    setBusy(true);
    try {
      await patch(`/api/keyring/${e.id}`, {
        label: f.label.trim() || e.label, ...(e.auth === 'bridge' ? { plan: f.plan.trim() || null } : {}), enabled: f.enabled,
        dailyRequestCap: f.daily ? Number(f.daily) : null, monthlyCapUsd: f.cap ? Number(f.cap) : null, ...(e.provider === 'openrouter' ? { allowPaidModels: f.paid } : {}),
        ...(e.auth !== 'bridge' ? { model: f.model.trim() || null } : {}),
        expiresAt: f.expires ? new Date(`${f.expires}T23:59:59`).getTime() : null,
      });
      const before = new Set((e.shares ?? []).map((x) => x.teamId));
      if (teams && (before.size !== share.size || [...share].some((x) => !before.has(x)))) await put(`/api/keyring/${e.id}/shares`, { teamIds: [...share] });
      toast({ kind: 'done', title: 'Saved' }); onSaved();
    } catch (err) { toast({ kind: 'fail', title: message(err) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm(`Remove ${e.name} · ${e.label}? Its key is deleted from Hive.`)) return;
    try { const r = await del<{ note?: string }>(`/api/keyring/${e.id}`); toast({ kind: 'done', title: 'Removed', body: r.note }); onSaved(); } catch (err) { toast({ kind: 'fail', title: message(err) }); }
  };
  const turningOnCost = mayCost && ((f.enabled && !e.enabled && e.cost === 'pay-per-use') || (f.paid && !e.allowPaidModels) || (!!f.cap && Number(f.cap) > (e.monthlyCapUsd ?? 0)));
  return (
    <Dialog open title={`${e.name} · ${e.label}`} onClose={onClose} wide
      footer={<><button className="btn quiet danger" onClick={() => void remove()}>Remove</button><span className="grow" />{e.auth !== 'bridge' && <button className="btn ghost" onClick={onReplace}>Replace key</button>}<button className="btn primary" disabled={busy} onClick={() => void save()}>{busy && <Spinner />}Save</button></>}>
      <div className="col gap12">
        <Field id="el" label="Label"><input id="el" className="input" value={f.label} onChange={(x) => setF({ ...f, label: x.target.value })} maxLength={60} /></Field>
        {e.auth === 'bridge' && <Field id="ep" label="Plan"><input id="ep" className="input" value={f.plan} onChange={(x) => setF({ ...f, plan: x.target.value })} maxLength={60} /></Field>}
        <Switch on={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Use this source" />
        {e.auth !== 'bridge' && (
          <Field id="em" label="Model for leading and reviewing runs" hint="Hive uses this model when this source leads a run or reviews one. Leave it empty and Hive won’t use this source for runs.">
            {models && models.length ? (
              <select id="em" className="input" value={f.model} onChange={(x) => setF({ ...f, model: x.target.value })}>
                <option value="">Not for runs</option>
                {f.model && !models.some((m) => m.id === f.model) && <option value={f.model}>{f.model}</option>}
                {models.map((m) => <option key={m.id} value={m.id}>{m.id}{e.provider === 'openrouter' ? (m.free ? ' · free' : ' · paid') : ''}{m.new ? ' · new' : ''}</option>)}
              </select>
            ) : <input id="em" className="input mono" value={f.model} onChange={(x) => setF({ ...f, model: x.target.value })} placeholder={models === null ? 'Loading models…' : 'Model name'} maxLength={200} />}
          </Field>
        )}
        {e.auth !== 'bridge' && <Field id="ed" label="Daily request limit" hint="Hive stops at this many requests per UTC day."><input id="ed" className="input" inputMode="numeric" value={f.daily} onChange={(x) => setF({ ...f, daily: x.target.value.replace(/\D/g, '') })} placeholder="No limit" /></Field>}
        {mayCost && (
          <>
            {e.provider === 'openrouter' && <Switch on={f.paid} onChange={(v) => setF({ ...f, paid: v })} label="Allow paid models (uses your OpenRouter credits)" disabled={!paidAllowed && !e.allowPaidModels} />}
            <Field id="ec" label="Monthly cap (US$)" hint="Hive stops paid requests from this source at this amount each UTC month."><input id="ec" className="input" inputMode="decimal" value={f.cap} onChange={(x) => setF({ ...f, cap: x.target.value.replace(/[^\d.]/g, '') })} placeholder="No paid use" /></Field>
            {!paidAllowed && <Banner kind="info" title="₹0 guard is on">The owner hasn’t allowed paid sources on this Hive.</Banner>}
            {turningOnCost && paidAllowed && <Banner kind="warn" title="This can cost money">Requests may be charged up to your monthly cap. You’ll confirm with your passkey.</Banner>}
          </>
        )}
        {e.vaultItemId && (
          <div className="col gap8">
            <Switch on={locked} onChange={(v) => void toggleLock(v)} label="Lock this key with my passkey" disabled={!canToggleLock || locking} />
            <small className="faint">{!lock?.setUp ? 'Set up the passkey lock on Your AIs first.' : !lock.unlockedUntil ? 'Unlock your keys first to change this.' : 'Only usable while you’re signed in with your keys unlocked; never by unattended runs.'}</small>
          </div>
        )}
        {e.auth !== 'bridge' && <Field id="ex" label="Key expires on" hint="Hive reminds you in the Inbox a week and a day before, and stops using it after."><input id="ex" className="input" type="date" value={f.expires} onChange={(x) => setF({ ...f, expires: x.target.value })} /></Field>}
        {e.auth !== 'bridge' && teams && teams.length > 0 && (
          <fieldset className="share-teams">
            <legend>Share with your teams</legend>
            <small className="faint">{e.shareBlock ?? 'Teammates can use it in chat; you never share the key itself. Its limits and the ₹0 guard stay yours, and Hive records who asked.'}</small>
            {teams.map((t) => (
              <label key={t.id} className="check-row">
                <input type="checkbox" checked={share.has(t.id)} disabled={!!e.shareBlock && !share.has(t.id)} onChange={(x) => setShare((s) => { const n = new Set(s); if (x.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />
                <span>{t.name}</span>
              </label>
            ))}
          </fieldset>
        )}
        {e.checkedAt && <small className="faint">Last checked <When ms={e.checkedAt} />{e.statusDetail ? ` · ${e.statusDetail}` : ''}</small>}
        {p && <TermsNote p={p} />}
      </div>
    </Dialog>
  );
}

export type LockState = { setUp: boolean; passkeys: { id: string; name: string; since: number }[]; unlockedUntil: number | null; lockedItems: number };

/** Passkey lock (WebAuthn PRF): set up, unlock for this session, lock again. */
function PasskeyLock({ lock, passkeys, tz, onChange }: { lock: LockState; passkeys: number; tz: string; onChange: () => void }) {
  const toast = useToast();
  const [prf, setPrf] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string>();
  useEffect(() => { void prfSupported().then(setPrf); }, []);
  const run = async (k: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(k);
    try { await fn(); toast({ kind: 'done', title: done }); onChange(); } catch (e) { toast({ kind: 'fail', title: e instanceof Error && e.name !== 'Error' ? passkeyError(e) : message(e) }); } finally { setBusy(undefined); }
  };
  const open = !!lock.unlockedUntil;
  const more = passkeys > lock.passkeys.length;
  return (
    <section className={`card pad lockbox${open ? ' open' : ''}`} aria-label="Passkey lock">
      <span className="lock-ico" aria-hidden="true"><Icon name="lock" /></span>
      <div className="grow">
        <div className="row gap8 center-y wrap"><b>Passkey lock</b>
          {lock.setUp && <span className={`chip ${open ? 'ok' : ''}`}>{open ? `Unlocked until ${dayClock(lock.unlockedUntil!, tz)}` : 'Locked'}</span>}
        </div>
        <p className="faint">
          {!lock.setUp ? 'Lock chosen keys behind your passkey. A locked key works only in a session where you unlocked it, never for unattended runs or a copy of the server. If you lose every passkey, add those keys again.'
            : open ? `This session can use your ${lock.lockedItems === 1 ? 'locked key' : `${lock.lockedItems} locked keys`}. Signing out, locking, or a server restart locks ${lock.lockedItems === 1 ? 'it' : 'them'} again.`
            : `${lock.lockedItems === 1 ? '1 key needs' : `${lock.lockedItems} keys need`} your passkey before this session can use ${lock.lockedItems === 1 ? 'it' : 'them'}. Runs skip locked keys.`}
        </p>
        {prf === false && <p className="warn-text" style={{ fontSize: 13, margin: 0 }}>This browser can’t use the passkey lock (no PRF support). Recent Chrome, Edge and Safari can.</p>}
        {!lock.setUp && passkeys === 0 && <p className="faint" style={{ fontSize: 13, margin: 0 }}>Add a passkey in Settings → Security first.</p>}
      </div>
      <div className="row gap8 wrap">
        {!lock.setUp && <button className="btn ghost sm" disabled={passkeys === 0 || prf === false || !!busy} onClick={() => void run('set', enrollLock, 'Passkey lock is set up')}>{busy === 'set' && <Spinner />}Set up</button>}
        {lock.setUp && !open && <button className="btn primary sm" disabled={!!busy} onClick={() => void run('open', unlockKeys, 'Keys unlocked for this session')}>{busy === 'open' ? <Spinner /> : <Icon name="passkey" />}Unlock</button>}
        {lock.setUp && open && more && <button className="btn quiet sm" disabled={!!busy} onClick={() => void run('add', enrollLock, 'That passkey can open your keys too')}>{busy === 'add' && <Spinner />}Add another passkey</button>}
        {lock.setUp && open && <button className="btn ghost sm" disabled={!!busy} onClick={() => void run('lock', () => post('/api/lock/lock'), 'Locked')}>Lock now</button>}
      </div>
    </section>
  );
}

type Model = { id: string; free: boolean; new?: boolean };

type News = { days: number; freeModels: { id: string; name: string; ctx?: number; at: number }[]; providers: { id: string; name: string; models: number; free: boolean; at: number }[] };
/** New free models and sources from the catalogs this week. Hidden once you close it, until something newer shows up. */
function NewThisWeek({ providers, entries, onPick }: { providers: Provider[]; entries: Entry[]; onPick?: (p: Provider) => void }) {
  const { data } = useLoad<News>('/api/catalog/whats-new');
  const [closed, setClosed] = useState(() => Number(localStorage.getItem('hive.news.closed') ?? 0));
  if (!data) return null;
  const items = [...data.freeModels, ...data.providers];
  const latest = Math.max(0, ...items.map((x) => x.at));
  if (!items.length || latest <= closed) return null;
  const or = providers.find((p) => p.id === 'openrouter');
  const hasOr = entries.some((e) => e.provider === 'openrouter');
  const close = () => { localStorage.setItem('hive.news.closed', String(latest)); setClosed(latest); };
  return (
    <section className="card news-card" aria-labelledby="news-h">
      <div className="news-top">
        <span className="news-ic"><Icon name="wand" size={18} /></span>
        <div className="grow"><b id="news-h">New this week</b><small className="faint">From the public catalogs Hive reads every day. Free tiers change and may train on your prompts.</small></div>
        <button className="btn quiet sm icon-only" onClick={close} aria-label="Hide until something new"><Icon name="x" /></button>
      </div>
      <ul className="news-list">
        {data.freeModels.slice(0, 6).map((m) => <li key={m.id}><span className="tag new">Free</span><b>{m.name}</b><small className="faint mono">{m.id}{m.ctx ? ` · ${Math.round(m.ctx / 1000)}K context` : ''}</small></li>)}
        {data.providers.slice(0, 4).map((p) => {
          const def = providers.find((x) => x.id === p.id);
          return <li key={p.id}><span className="tag">Source</span><b>{p.name}</b><small className="faint">{p.models} model{p.models === 1 ? '' : 's'}{p.free ? ', listed as free (~)' : ''}</small>{def && onPick && !entries.some((e) => e.provider === p.id) && <button className="btn ghost sm" onClick={() => onPick(def)}>Connect</button>}</li>;
        })}
      </ul>
      {data.freeModels.length > 0 && (hasOr ? <p className="faint news-foot">Free models work with your OpenRouter key: pick one in chat or press Try.</p>
        : or && onPick ? <div className="news-foot"><button className="btn ghost sm" onClick={() => onPick(or)}><Icon name="plus" />Connect OpenRouter to use them free</button></div> : null)}
    </section>
  );
}
function TryPrompt({ e, onClose }: { e: Entry; onClose: () => void }) {
  const [models, setModels] = useState<Model[]>();
  const [loadErr, setLoadErr] = useState<string>();
  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('Reply with one short sentence: are you working?');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ text: string; model: string; tokensIn: number; tokensOut: number; costUsd: number | null; latencyMs: number }>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    get<{ models: Model[] }>(`/api/keyring/${e.id}/models`).then((r) => {
      const list = e.provider === 'openrouter' ? [...r.models].sort((a, b) => Number(b.free) - Number(a.free) || Number(!!b.new) - Number(!!a.new) || a.id.localeCompare(b.id)) : r.models;
      setModels(list);
      setModel(e.provider === 'openrouter' ? (list.find((m) => m.id === 'openrouter/free') ?? list[0])?.id ?? '' : list[0]?.id ?? '');
    }, (x) => setLoadErr(message(x)));
  }, [e.id, e.provider]);
  const run = async () => {
    setBusy(true); setErr(undefined); setRes(undefined);
    try { setRes(await post(`/api/keyring/${e.id}/try`, { model, prompt })); } catch (x) { setErr(message(x)); } finally { setBusy(false); }
  };
  return (
    <Dialog open title={`Try ${e.name}`} onClose={onClose} wide footer={<button className="btn primary" disabled={busy || !model || !prompt.trim()} onClick={() => void run()}>{busy && <Spinner />}Send</button>}>
      <div className="col gap12">
        {loadErr ? <Banner kind="warn" title={e.locked ? 'This key is locked' : 'Couldn’t list models'}>{e.locked ? 'Unlock your keys with your passkey (top of Your AIs) to use it in this session.' : loadErr}</Banner> : !models ? <HexLoad label="Loading models…" /> : (
          <Field id="tm" label="Model">
            <select id="tm" className="input" value={model} onChange={(x) => setModel(x.target.value)}>
              {models.map((m) => <option key={m.id} value={m.id}>{m.id}{e.provider === 'openrouter' ? (m.free ? ' · free' : ' · paid') : ''}{m.new ? ' · new' : ''}</option>)}
            </select>
          </Field>
        )}
        <Field id="tp" label="Prompt" hint="Recorded in your ledger like any request."><textarea id="tp" className="input" rows={3} value={prompt} onChange={(x) => setPrompt(x.target.value)} maxLength={2000} /></Field>
        {err && <Banner kind="warn" title="Not sent">{err}</Banner>}
        {res && (
          <div className="answer">
            <p>{res.text || <span className="faint">(empty reply)</span>}</p>
            <small className="faint mono">{res.model} · {res.tokensIn}→{res.tokensOut} tokens · {res.costUsd != null ? usd(res.costUsd) : 'cost not reported'} · {(res.latencyMs / 1000).toFixed(1)} s</small>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ReplaceKey({ e, onClose, onDone }: { e: Entry; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open title={`Replace key · ${e.name}`} onClose={onClose} footer={<button className="btn primary" disabled={busy || secret.trim().length < 8} onClick={async () => {
      setBusy(true);
      try { await api('PUT', `/api/keyring/${e.id}/secret`, { secret: secret.trim() }); toast({ kind: 'done', title: 'Key replaced' }); onDone(); } catch (x) { toast({ kind: 'fail', title: message(x) }); } finally { setBusy(false); }
    }}>{busy && <Spinner />}Check and replace</button>}>
      <Field id="rk" label="New key" hint="Checked first. The old key is deleted from Hive; revoke it at the provider too."><input id="rk" className="input mono" type="password" autoComplete="off" value={secret} onChange={(x) => setSecret(x.target.value)} autoFocus /></Field>
    </Dialog>
  );
}

// ── Other secrets: tokens and notes that aren't model sources ──
type Item = { id: string; name: string; kind: 'api-key' | 'token' | 'note'; hint: string | null; updatedAt: number; keyringEntryId: string | null };
function Secrets() {
  const me = useOutletContext<Me>();
  const toast = useToast();
  const { data, reload } = useLoad<{ items: Item[] }>('/api/vault');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', kind: 'token' as Item['kind'], secret: '' });
  const [shown, setShown] = useState<{ name: string; secret: string }>();
  const [busy, setBusy] = useState(false);
  const items = data?.items.filter((i) => !i.keyringEntryId) ?? [];
  return (
    <section className="card pad">
      <div className="sec-h"><h2>Other secrets</h2>{me.user.role !== 'viewer' && <button className="btn ghost sm" onClick={() => { setF({ name: '', kind: 'token', secret: '' }); setOpen(true); }}><Icon name="plus" />Add</button>}</div>
      <p className="faint" style={{ fontSize: 13 }}>Tokens and notes that aren’t AI sources. Sealed with your own key; showing one asks for your passkey.</p>
      {!data ? <HexLoad label="Loading…" /> : items.length === 0 ? <p className="empty">None.</p> : (
        <ul className="rows">
          {items.map((i) => (
            <li key={i.id}>
              <Icon name="lock" />
              <div className="grow"><b>{i.name}</b><small>{i.kind}{i.hint ? ` · ${i.hint}` : ''} · updated <When ms={i.updatedAt} /></small></div>
              <button className="btn quiet sm" onClick={async () => { try { const r = await post<{ secret: string }>(`/api/vault/${i.id}/reveal`); setShown({ name: i.name, secret: r.secret }); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Show</button>
              <button className="btn quiet sm danger" onClick={async () => { if (!confirm(`Delete “${i.name}”?`)) return; try { await del(`/api/vault/${i.id}`); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} title="Add a secret" onClose={() => setOpen(false)} footer={<button className="btn primary" disabled={busy || !f.name.trim() || !f.secret} onClick={async () => {
        setBusy(true);
        try { await post('/api/vault', f); toast({ kind: 'done', title: 'Sealed and saved' }); setOpen(false); reload(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
      }}>{busy && <Spinner />}Save</button>}>
        <div className="col gap12">
          <Field id="sn" label="Name"><input id="sn" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field id="sk2" label="Type"><select id="sk2" className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Item['kind'] })}><option value="token">Token</option><option value="api-key">API key</option><option value="note">Secure note</option></select></Field>
          <Field id="ss" label="Secret"><textarea id="ss" className="input mono" rows={3} value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} autoComplete="off" spellCheck={false} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!shown} title={shown?.name ?? ''} onClose={() => setShown(undefined)}>{shown && <CopyBox value={shown.secret} label={shown.name} />}</Dialog>
    </section>
  );
}
