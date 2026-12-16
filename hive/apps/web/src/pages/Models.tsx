import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useRouteLoaderData, useSearchParams } from 'react-router';
import { get, message } from '../api';
import { RestingBee } from '../ui/Bees';
import { Logo } from '../ui/Logo';
import { Icon, Mark } from '../ui/icons';
import { Banner, HexLoad, Spinner, When } from '../ui/kit';
import '../styles/models.css';

/*
 * Models: every AI model in the world with a public API or score, refreshed daily, with Hive's blended score,
 * where to get it and what it costs in rupees. Public: anyone can read it; signed in, you also see your own AIs.
 */
type Scores = { hive?: number; coding?: number; reasoning?: number; math?: number; writing?: number; webdev?: number; vision?: number; aa?: number };
type Row = {
  key: string; name: string; maker: string; open: boolean; ctx: number | null; vision: boolean; tools: boolean; reasoning: boolean; released: string | null; expires: string | null;
  free: boolean; in: number | null; out: number | null; scores: Scores; approx: boolean; speed: number | null; downloads: number | null; isNew: boolean; sources: number; inHive: boolean;
};
type Src = { id: string; at: number | null; ok: boolean; published?: string };
type List = { rows: Row[]; total: number; all: number; scored: number; free: number; makers: { name: string; count: number }[]; inr: number | null; sources: Src[] };
type Where = { provider: string; name: string; model: string; free: boolean; in?: number; out?: number; keyUrl?: string; inHive: boolean };
type ArenaCat = 'overall' | 'coding' | 'math' | 'hard' | 'writing' | 'webdev' | 'vision';
type Detail = {
  model: Row & { where: Where[]; arena: Partial<Record<ArenaCat, { rating: number; rank: number; of: number }>>; aaIndex: number | null; hf: string | null; likes: number | null };
  plan: { cli: string; name: string } | null; yours: { id: string; name: string }[] | null; have: string[] | null; inr: number | null; sources: Src[];
};

const SOURCE_NAMES: Record<string, string> = { providers: 'models.dev', 'or-models': 'OpenRouter', arena: 'LMArena', hf: 'Hugging Face', rates: '₹ rate' };
const ctxText = (n: number | null | undefined) => (!n ? '—' : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}K`);
const inr = (usd: number | null | undefined, rate: number | null) => {
  if (usd == null) return null;
  if (!rate) return `$${usd < 1 ? usd.toFixed(2) : usd.toFixed(1)}`;
  const r = usd * rate;
  return `₹${r < 10 ? r.toFixed(1) : Math.round(r).toLocaleString('en-IN')}`;
};
const priceText = (m: { free: boolean; in: number | null; out: number | null }, rate: number | null) =>
  m.free ? 'Free' : m.in == null ? '—' : `${inr(m.in, rate)} / ${inr(m.out ?? 0, rate)}`;
const dl = (n: number | null) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

/** A 0–100 score with a thin honey bar; “~” when it rests on one source. */
function Score({ v, approx, label }: { v?: number; approx?: boolean; label: string }) {
  if (v == null) return <span className="faint" aria-label={`${label}: no score`}>—</span>;
  return (
    <span className="mdl-score" aria-label={`${label}: ${approx ? 'about ' : ''}${v} of 100`}>
      <span className="num">{approx ? '~' : ''}{v}</span><span className="mdl-bar" aria-hidden="true"><i style={{ width: `${Math.max(3, v)}%` }} /></span>
    </span>
  );
}

const COLS = {
  hive: 'Hive score', coding: 'Coding', reasoning: 'Reasoning', math: 'Maths', writing: 'Writing', speed: 'Speed', ctx: 'Context', price: 'Price (in / out)',
  free: 'Free', released: 'Released', open: 'Open weights', downloads: 'Downloads', abilities: 'Abilities', sources: 'Where',
} as const;
type Col = keyof typeof COLS;
const DEFAULT_COLS: Col[] = ['hive', 'coding', 'reasoning', 'math', 'speed', 'ctx', 'price', 'released'];
const SORTABLE: Partial<Record<Col, string>> = { hive: 'hive', coding: 'coding', reasoning: 'reasoning', math: 'math', writing: 'writing', speed: 'speed', ctx: 'ctx', price: 'price', released: 'released', downloads: 'downloads' };
const FILTERS: [string, string][] = [['free', 'Free'], ['open', 'Open weights'], ['vision', 'Sees pictures'], ['tools', 'Tools'], ['reasoning', 'Thinks'], ['hive', 'Works in Hive']];

/** “Updated 3 h ago · LMArena 15 Dec”: how fresh the list is, source by source. */
function Freshness({ sources }: { sources: Src[] }) {
  const last = Math.max(0, ...sources.map((s) => s.at ?? 0));
  const down = sources.filter((s) => !s.ok || !s.at).map((s) => SOURCE_NAMES[s.id] ?? s.id);
  const arena = sources.find((s) => s.id === 'arena')?.published;
  return (
    <small className="faint mdl-fresh">
      {last ? <>Updated <When ms={last} /></> : 'Not read yet'}{arena && <> · LMArena {new Date(arena).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>}
      {down.length > 0 && <> · {down.join(', ')} not reached; showing the last copy</>}
    </small>
  );
}

export function Models() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<List>();
  const [more, setMore] = useState<Row[]>([]);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cols, setCols] = useState<Col[]>(() => { try { const c = JSON.parse(localStorage.getItem('hive.models.cols') ?? 'null'); return Array.isArray(c) ? c.filter((x) => x in COLS) : DEFAULT_COLS; } catch { return DEFAULT_COLS; } });
  const [pick, setPick] = useState<string[]>([]);
  const [q, setQ] = useState(params.get('q') ?? '');
  const nav = useNavigate();
  const sort = params.get('sort') ?? 'hive';
  const dir = params.get('dir') ?? (sort === 'price' ? 'asc' : 'desc');
  const query = useMemo(() => { const p = new URLSearchParams(params); p.set('limit', '50'); return p.toString(); }, [params]);

  useEffect(() => { document.title = 'Models · Hive'; }, []);
  useEffect(() => {
    let live = true;
    setMore([]); setErr(undefined);
    get<List>(`/api/models?${query}`).then((d) => { if (live) setData(d); }, (e) => live && setErr(message(e)));
    return () => { live = false; };
  }, [query]);
  // Typing filters after a short pause, so the address stays shareable.
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get('q') ?? '') !== q) { const p = new URLSearchParams(params); if (q) p.set('q', q); else p.delete('q'); setParams(p, { replace: true }); } }, 250);
    return () => clearTimeout(t);
  }, [q, params, setParams]);
  useEffect(() => { localStorage.setItem('hive.models.cols', JSON.stringify(cols)); }, [cols]);

  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const sortBy = (k: string) => { const p = new URLSearchParams(params); if (sort === k) p.set('dir', dir === 'asc' ? 'desc' : 'asc'); else { p.set('sort', k); p.delete('dir'); } setParams(p, { replace: true }); };
  const loadMore = async () => {
    if (!data) return;
    setBusy(true);
    try { const p = new URLSearchParams(query); p.set('offset', String(data.rows.length + more.length)); const r = await get<List>(`/api/models?${p}`); setMore((x) => [...x, ...r.rows]); }
    catch (e) { setErr(message(e)); } finally { setBusy(false); }
  };
  const rows = data ? [...data.rows, ...more] : [];
  const toggle = (k: string) => setPick((x) => (x.includes(k) ? x.filter((y) => y !== k) : x.length >= 4 ? x : [...x, k]));
  const shown = (Object.keys(COLS) as Col[]).filter((c) => cols.includes(c));
  const filtered = FILTERS.some(([k]) => params.get(k)) || !!params.get('maker') || !!params.get('q');

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Models</h1>
          <p className="lede">Every AI model with a public API or score, with scores, speed and prices in rupees, and how to get each one. Refreshed every day.</p>
        </div>
        {data && <Freshness sources={data.sources} />}
      </div>

      {data && (
        <section className="mdl-stats" aria-label="The list at a glance">
          <div className="card pad"><span className="l">Models</span><b className="num">{data.all.toLocaleString()}</b><small className="faint">from {Object.keys(SOURCE_NAMES).length - 1} public sources</small></div>
          <div className="card pad"><span className="l">With scores</span><b className="num">{data.scored.toLocaleString()}</b><small className="faint">LMArena and Artificial Analysis</small></div>
          <div className="card pad"><span className="l">Free to use</span><b className="num">{data.free.toLocaleString()}</b><small className="faint">with a free key</small></div>
        </section>
      )}

      <div className="mdl-filters" role="search">
        <label className="mdl-search"><Icon name="search" size={16} /><span className="sr-only">Search models</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models or makers" maxLength={80} /></label>
        <div className="mdl-chips" role="group" aria-label="Show only">
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" className={`mdl-chip${params.get(k) ? ' on' : ''}`} aria-pressed={!!params.get(k)} onClick={() => set(k, params.get(k) ? null : '1')}>{label}</button>
          ))}
        </div>
        <label className="mdl-maker"><span className="sr-only">Maker</span>
          <select value={params.get('maker') ?? ''} onChange={(e) => set('maker', e.target.value || null)}>
            <option value="">All makers</option>
            {data?.makers.map((m) => <option key={m.name} value={m.name}>{m.name} ({m.count})</option>)}
          </select>
        </label>
        <details className="mdl-cols">
          <summary className="btn ghost sm"><Icon name="cards" size={14} />Columns</summary>
          <div className="mdl-cols-pop" role="group" aria-label="Columns to show">
            {(Object.keys(COLS) as Col[]).map((c) => (
              <label key={c}><input type="checkbox" checked={cols.includes(c)} onChange={() => setCols((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))} />{COLS[c]}</label>
            ))}
            <button type="button" className="btn quiet sm" onClick={() => setCols(DEFAULT_COLS)}>Reset</button>
          </div>
        </details>
      </div>

      {err && <Banner kind="warn" title="The list didn’t load">{err} Try again in a minute.</Banner>}
      {!data && !err ? <HexLoad label="Loading every model…" rows={8} /> : data && (
        rows.length === 0 ? (
          <div className="card pad empty-ring">
            <RestingBee size={96} />
            <b>{data.all ? 'No model matches' : 'The list is still being read'}</b>
            <p className="faint">{data.all ? 'Try fewer filters or another word.' : 'Hive reads the public catalogs within a minute of starting, then once a day.'}</p>
            {filtered && <button className="btn ghost sm" onClick={() => { setQ(''); setParams({}, { replace: true }); }}>Clear filters</button>}
          </div>
        ) : (
          <div className="card mdl-card">
            <div className="mdl-scroll">
              <table className="tbl mdl-tbl">
                <caption className="sr-only">AI models, sorted by {COLS[(sort as Col)] ?? sort}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="mdl-pick"><span className="sr-only">Compare</span></th>
                    <th scope="col">Model</th>
                    {shown.map((c) => {
                      const k = SORTABLE[c];
                      const on = k && sort === k;
                      return (
                        <th key={c} scope="col" className={`mdl-c-${c}`} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                          {k ? <button type="button" className={`mdl-sort${on ? ' on' : ''}`} onClick={() => sortBy(k)}>{COLS[c]}{on && <Icon name={dir === 'asc' ? 'up' : 'down'} size={12} />}</button> : COLS[c]}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.key} className={pick.includes(m.key) ? 'picked' : undefined}>
                      <td className="mdl-pick"><label><input type="checkbox" checked={pick.includes(m.key)} disabled={!pick.includes(m.key) && pick.length >= 4} onChange={() => toggle(m.key)} aria-label={`Compare ${m.name}`} /></label></td>
                      <td className="mdl-name">
                        <span className="mdl-nm"><Logo of={[m.name, m.maker]} size={24} />
                        <span><Link to={`/models/${m.key}`}><b>{m.name}</b></Link>
                        <small className="faint">{m.maker}{m.isNew && <span className="tag new">New</span>}{m.expires && <span className="tag warn">Retiring</span>}</small></span></span>
                      </td>
                      {shown.map((c) => <td key={c} className={`mdl-c-${c}`}>{cell(c, m, data.inr)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mdl-foot">
              <small className="faint">Showing {rows.length.toLocaleString()} of {data.total.toLocaleString()}. Prices are per million tokens{data.inr ? ` at ₹${data.inr.toFixed(2)} a dollar` : ' in US$'}. Scores are 0–100; “~” means one source.</small>
              {rows.length < data.total && <button className="btn ghost sm" onClick={() => void loadMore()} disabled={busy}>{busy ? <Spinner /> : <Icon name="down" size={14} />}Show 50 more</button>}
            </div>
          </div>
        )
      )}
      {pick.length > 0 && (
        <div className="mdl-compare-bar" role="region" aria-label="Compare">
          <span><b>{pick.length}</b> of 4 picked</span>
          <button className="btn quiet sm" onClick={() => setPick([])}>Clear</button>
          <button className="btn primary sm" disabled={pick.length < 2} onClick={() => nav(`/models/compare?keys=${pick.join(',')}`)}>Compare</button>
        </div>
      )}
      <p className="faint mdl-credit">Data: <a href="https://models.dev" target="_blank" rel="noreferrer noopener">models.dev</a>, <a href="https://openrouter.ai/models" target="_blank" rel="noreferrer noopener">OpenRouter</a> (with Artificial Analysis scores), <a href="https://lmarena.ai/leaderboard" target="_blank" rel="noreferrer noopener">LMArena</a> (CC BY 4.0) and <a href="https://huggingface.co/models" target="_blank" rel="noreferrer noopener">Hugging Face</a>. Speed is measured in Hive’s own chats.</p>
    </>
  );
}

function cell(c: Col, m: Row, rate: number | null) {
  switch (c) {
    case 'hive': return <Score v={m.scores.hive} approx={m.approx} label="Hive score" />;
    case 'coding': case 'reasoning': case 'math': case 'writing': return <Score v={m.scores[c]} label={COLS[c]} />;
    case 'speed': return m.speed ? <span className="num" title="Measured in Hive’s own chats">~{m.speed} tok/s</span> : <span className="faint">—</span>;
    case 'ctx': return <span className="num">{ctxText(m.ctx)}</span>;
    case 'price': return <span className="num mdl-price">{priceText(m, rate)}</span>;
    case 'free': return m.free ? <span className="tag ok">Free</span> : <span className="faint">—</span>;
    case 'released': return m.released ? <span className="num">{new Date(m.released).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span> : <span className="faint">—</span>;
    case 'open': return m.open ? 'Yes' : <span className="faint">No</span>;
    case 'downloads': return <span className="num">{dl(m.downloads)}</span>;
    case 'abilities': return <span className="mdl-abl">{m.vision && <span title="Sees pictures"><Icon name="image" size={14} /><span className="sr-only">Sees pictures</span></span>}{m.tools && <span title="Uses tools"><Icon name="wand" size={14} /><span className="sr-only">Uses tools</span></span>}{m.reasoning && <span title="Thinks first"><Icon name="brain" size={14} /><span className="sr-only">Thinks first</span></span>}</span>;
    case 'sources': return <span className="num">{m.sources ? `${m.sources} place${m.sources === 1 ? '' : 's'}` : 'Score only'}</span>;
  }
}

const SCORE_ROWS: [keyof Scores, string, ArenaCat | null][] = [['hive', 'Hive score', 'overall'], ['coding', 'Coding', 'coding'], ['reasoning', 'Reasoning', 'hard'], ['math', 'Maths', 'math'], ['writing', 'Writing', 'writing'], ['webdev', 'Web apps', 'webdev'], ['vision', 'Pictures', 'vision']];

export function ModelPage() {
  const signedIn = !!useRouteLoaderData('app');
  const { key = '' } = useParams();
  const [d, setD] = useState<Detail>();
  const [err, setErr] = useState<string>();
  const [ask, setAsk] = useState('');
  const nav = useNavigate();
  useEffect(() => { setD(undefined); setErr(undefined); get<Detail>(`/api/models/m/${encodeURIComponent(key)}`).then(setD, (e) => setErr(message(e))); }, [key]);
  useEffect(() => { if (d) document.title = `${d.model.name} · Models · Hive`; }, [d]);
  if (err) return <><Back /><Banner kind="warn" title="This model isn’t in the list">{err} It may have been renamed or retired.</Banner></>;
  if (!d) return <><Back /><HexLoad label="Loading the model…" rows={5} /></>;
  const m = d.model;
  const free = m.where.filter((w) => w.free);
  const paid = m.where.filter((w) => !w.free && w.in != null).sort((a, b) => (a.in ?? 0) + (a.out ?? 0) - (b.in ?? 0) - (b.out ?? 0));
  const yours = d.yours ?? [];
  const add = (w: Where) => (signedIn ? `/keyring?add=${encodeURIComponent(w.provider)}` : `/sign-in?next=${encodeURIComponent(`/keyring?add=${w.provider}`)}`);
  const tryIt = () => nav(`/?${new URLSearchParams({ ai: yours[0]!.id, q: ask.trim() || `Hi! In two sentences, what are you best at?` })}`);
  const scored = SCORE_ROWS.filter(([k]) => m.scores[k] != null);

  return (
    <>
      <Back />
      <div className="page-h">
        <div className="mdl-hero">
          <Logo of={[m.name, m.maker]} size={40} />
          <div>
          <h1>{m.name}</h1>
          <p className="lede mdl-tags">
            <span>{m.maker}</span>
            {m.free && <span className="tag ok">Free</span>}{m.open && <span className="tag">Open weights</span>}
            {m.vision && <span className="tag">Sees pictures</span>}{m.tools && <span className="tag">Tools</span>}{m.reasoning && <span className="tag">Thinks first</span>}
            {m.isNew && <span className="tag new">New</span>}{m.expires && <span className="tag warn">Retiring {new Date(m.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}
          </p>
          </div>
        </div>
        <Link className="btn ghost sm" to={`/models/compare?keys=${m.key}`}><Icon name="cards" size={14} />Compare</Link>
      </div>

      <div className="mdl-detail">
        <section className="card pad mdl-scores" aria-labelledby="mdl-sc-h">
          <div className="sec-h"><h2 id="mdl-sc-h">Scores</h2><small className="faint">0–100, best model = 100</small></div>
          {scored.length === 0 ? <p className="faint">No public leaderboard has scored this model yet.</p> : (
            <ul className="mdl-bars">
              {scored.map(([k, label, cat]) => {
                const a = cat ? m.arena[cat] : undefined;
                return (
                  <li key={k}>
                    <span className="mdl-bl">{label}</span>
                    <span className="mdl-bt" aria-hidden="true"><i style={{ width: `${Math.max(2, m.scores[k]!)}%` }} /></span>
                    <b className="num">{k === 'hive' && m.approx ? '~' : ''}{m.scores[k]}</b>
                    <small className="faint mdl-bs">{a ? `#${a.rank} of ${a.of} on LMArena · ${Math.round(a.rating)}` : k === 'hive' && m.aaIndex != null ? `Artificial Analysis ${m.aaIndex}` : ''}</small>
                  </li>
                );
              })}
            </ul>
          )}
          {m.aaIndex != null && <small className="faint">Artificial Analysis intelligence index: {m.aaIndex}. The Hive score blends it with the LMArena rating{m.approx ? ' (only one was available, so it’s marked ~)' : ''}.</small>}
        </section>

        <section className="card pad mdl-get" aria-labelledby="mdl-get-h">
          <div className="sec-h"><h2 id="mdl-get-h">How to get it</h2></div>
          {yours.length > 0 && <Banner kind="info" title={`You already have it: ${yours.map((y) => y.name).join(', ')}`}>Pick it in the chat, or try it below.</Banner>}
          {m.where.length === 0 && !d.plan && <p className="faint">This model has a public score but no public API Hive knows of yet.</p>}
          {free.length > 0 && (
            <div className="mdl-route">
              <h3><span className="tag ok">Free</span>With a free key</h3>
              <ol className="mdl-steps">
                <li>Get a free key from <b>{free[0]!.name}</b>{free[0]!.keyUrl && <> at <a href={free[0]!.keyUrl} target="_blank" rel="noreferrer noopener">{new URL(free[0]!.keyUrl).host}<span className="sr-only"> (opens in a new tab)</span></a></>}.</li>
                <li>Paste it in <b>Your AIs</b>. Hive checks it and seals it.</li>
                <li>Pick <code>{free[0]!.model}</code> for it, or let Auto choose.</li>
              </ol>
              {d.have?.includes(free[0]!.provider) ? <small className="faint">You already have {free[0]!.name}: set this model on it in <Link to="/keyring">Your AIs</Link>.</small>
                : free[0]!.inHive && <Link className="btn primary sm" to={add(free[0]!)}><Icon name="plus" size={14} />Add {free[0]!.name} to Hive</Link>}
              {free.length > 1 && <small className="faint">Also free on {free.slice(1, 5).map((w) => w.name).join(', ')}.</small>}
              <small className="faint">Free tiers have daily limits and may train on what you send.</small>
            </div>
          )}
          {paid.length > 0 && (
            <div className="mdl-route">
              <h3>Paid, cheapest first</h3>
              <ul className="mdl-where">
                {paid.slice(0, 4).map((w) => (
                  <li key={w.provider + w.model}>
                    <Logo of={[w.provider, w.name]} size={24} /><span className="grow"><b>{w.name}</b><small className="faint">{inr(w.in, d.inr)} in / {inr(w.out ?? 0, d.inr)} out per million tokens</small></span>
                    {d.have?.includes(w.provider) ? <Link className="btn quiet sm" to="/keyring">You have it</Link> : w.inHive ? <Link className="btn ghost sm" to={add(w)}>Add<span className="sr-only"> {w.name}</span></Link> : w.keyUrl ? <a className="btn ghost sm" href={w.keyUrl} target="_blank" rel="noreferrer noopener">Site<span className="sr-only"> of {w.name} (opens in a new tab)</span></a> : null}
                  </li>
                ))}
              </ul>
              <small className="faint">Hive’s ₹0 guard keeps paid models off until you allow spending.</small>
            </div>
          )}
          {d.plan && (
            <div className="mdl-route">
              <h3>In a plan you may have</h3>
              <p className="faint">{d.plan.name} subscriptions include {m.maker} models. Connect it through the Hive Bridge on your computer and pick it in the chat.</p>
              <Link className="btn ghost sm" to={signedIn ? '/bridges' : '/sign-in'}><Icon name="plug" size={14} />Set up the Bridge</Link>
            </div>
          )}
        </section>

        <section className="card pad mdl-specs" aria-labelledby="mdl-sp-h">
          <div className="sec-h"><h2 id="mdl-sp-h">Details</h2></div>
          <dl className="mdl-dl">
            <dt>Context</dt><dd className="num">{ctxText(m.ctx)} tokens</dd>
            <dt>Cheapest price</dt><dd className="num">{m.in == null ? (m.free ? 'Free' : '—') : `${inr(m.in, d.inr)} in · ${inr(m.out ?? 0, d.inr)} out per 1M`}</dd>
            <dt>Speed</dt><dd>{m.speed ? <span className="num">~{m.speed} tokens a second <small className="faint">(Hive’s chats, 30 days)</small></span> : <span className="faint">Not measured yet</span>}</dd>
            <dt>Released</dt><dd>{m.released ? new Date(m.released).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</dd>
            {m.expires && <><dt>Retiring</dt><dd>{new Date(m.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</dd></>}
            <dt>Weights</dt><dd>{m.open ? (m.hf ? <a href={`https://huggingface.co/${m.hf}`} target="_blank" rel="noreferrer noopener">Open on Hugging Face<span className="sr-only"> (opens in a new tab)</span></a> : 'Open') : 'Closed'}{m.downloads != null && <small className="faint"> · {dl(m.downloads)} downloads</small>}</dd>
            <dt>Served by</dt><dd>{m.sources ? `${m.sources} place${m.sources === 1 ? '' : 's'}` : 'None known'}</dd>
          </dl>
        </section>

        <section className="card pad mdl-try" aria-labelledby="mdl-try-h">
          <div className="sec-h"><h2 id="mdl-try-h">Try it</h2></div>
          {!signedIn ? (
            <><p className="faint">Sign in to ask it something with your own free key or Hive free.</p><Link className="btn ghost sm" to={`/sign-in?next=${encodeURIComponent(`/models/${m.key}`)}`}>Sign in to try it</Link></>
          ) : yours.length ? (
            <form onSubmit={(e) => { e.preventDefault(); tryIt(); }}>
              <label htmlFor="mdl-ask" className="sr-only">Your question</label>
              <textarea id="mdl-ask" rows={3} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask it anything" maxLength={4000} />
              <button className="btn primary sm" type="submit"><Icon name="send" size={14} />Open in a new chat</button>
            </form>
          ) : (
            <p className="faint">None of your AIs runs this model yet. {free.length ? 'Add it with a free key above' : m.where.length ? 'Add one of the places above' : 'It has no public API yet'}{m.where.length ? ', then try it here.' : '.'}</p>
          )}
        </section>
      </div>
    </>
  );
}

const Back = () => <Link className="mdl-back" to="/models"><Icon name="left" size={14} />All models</Link>;

const CMP: [string, (m: Detail['model'], rate: number | null) => React.ReactNode, ((m: Detail['model']) => number | undefined)?][] = [
  ['Hive score', (m) => <Score v={m.scores.hive} approx={m.approx} label="Hive score" />, (m) => m.scores.hive],
  ['Coding', (m) => <Score v={m.scores.coding} label="Coding" />, (m) => m.scores.coding],
  ['Reasoning', (m) => <Score v={m.scores.reasoning} label="Reasoning" />, (m) => m.scores.reasoning],
  ['Maths', (m) => <Score v={m.scores.math} label="Maths" />, (m) => m.scores.math],
  ['Writing', (m) => <Score v={m.scores.writing} label="Writing" />, (m) => m.scores.writing],
  ['Speed', (m) => (m.speed ? `~${m.speed} tok/s` : '—'), (m) => m.speed ?? undefined],
  ['Context', (m) => ctxText(m.ctx), (m) => m.ctx ?? undefined],
  ['Price (in / out per 1M)', (m, r) => priceText(m, r), (m) => (m.free ? -0 : m.in != null ? -(m.in + (m.out ?? 0)) : undefined)],
  ['Free', (m) => (m.free ? 'Yes' : 'No')],
  ['Open weights', (m) => (m.open ? 'Yes' : 'No')],
  ['Sees pictures', (m) => (m.vision ? 'Yes' : 'No')],
  ['Released', (m) => (m.released ? new Date(m.released).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '—')],
];

export function Compare() {
  const [params, setParams] = useSearchParams();
  const keys = (params.get('keys') ?? '').split(',').filter(Boolean).slice(0, 4);
  const [d, setD] = useState<{ models: Detail['model'][]; inr: number | null }>();
  const [err, setErr] = useState<string>();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Row[]>([]);
  const k = keys.join(',');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { document.title = 'Compare models · Hive'; }, []);
  useEffect(() => { if (!k) { setD({ models: [], inr: null }); return; } get<typeof d>(`/api/models/compare?keys=${encodeURIComponent(k)}`).then(setD, (e) => setErr(message(e))); }, [k]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => get<List>(`/api/models?q=${encodeURIComponent(q)}&limit=6`).then((r) => setHits(r.rows), () => undefined), 200);
    return () => clearTimeout(t);
  }, [q]);
  const setKeys = (next: string[]) => setParams(next.length ? { keys: next.join(',') } : {}, { replace: true });

  return (
    <>
      <Back />
      <div className="page-h"><div><h1>Compare models</h1><p className="lede">Up to four side by side. The best value in each row is marked.</p></div></div>
      {keys.length < 4 && (
        <div className="mdl-cmp-add">
          <label className="mdl-search"><Icon name="plus" size={16} /><span className="sr-only">Add a model to compare</span>
            <input ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a model" maxLength={80} /></label>
          {hits.length > 0 && (
            <ul className="mdl-hits">
              {hits.filter((h) => !keys.includes(h.key)).map((h) => <li key={h.key}><button type="button" onClick={() => { setKeys([...keys, h.key]); setQ(''); box.current?.focus(); }}><b>{h.name}</b><small className="faint">{h.maker}</small></button></li>)}
            </ul>
          )}
        </div>
      )}
      {err && <Banner kind="warn" title="Couldn’t compare">{err}</Banner>}
      {!d ? <HexLoad label="Loading…" rows={4} /> : d.models.length === 0 ? (
        <div className="card pad empty-ring"><RestingBee size={96} /><b>Pick models to compare</b><p className="faint">Search above, or tick up to four in the list.</p><Link className="btn ghost sm" to="/models">Open the list</Link></div>
      ) : (
        <div className="card mdl-card">
          <div className="mdl-scroll">
            <table className="tbl mdl-cmp">
              <caption className="sr-only">Comparison of {d.models.map((m) => m.name).join(', ')}</caption>
              <thead><tr><th scope="col"><span className="sr-only">Measure</span></th>{d.models.map((m) => (
                <th key={m.key} scope="col"><span className="mdl-cmp-h"><Logo of={[m.name, m.maker]} size={24} /><Link to={`/models/${m.key}`}><b>{m.name}</b></Link><button type="button" className="btn quiet icon-only sm" aria-label={`Remove ${m.name}`} onClick={() => setKeys(keys.filter((x) => x !== m.key))}><Icon name="x" size={14} /></button></span><small className="faint">{m.maker}</small></th>
              ))}</tr></thead>
              <tbody>
                {CMP.map(([label, show, val]) => {
                  const vals = val ? d.models.map(val) : [];
                  const best = vals.length && vals.filter((x) => x !== undefined).length > 1 ? Math.max(...vals.filter((x): x is number => x !== undefined)) : undefined;
                  return (
                    <tr key={label}><th scope="row">{label}</th>{d.models.map((m, i) => <td key={m.key} className={best !== undefined && vals[i] === best ? 'mdl-best' : undefined}>{show(m, d.inr)}{best !== undefined && vals[i] === best && <span className="sr-only"> (best)</span>}</td>)}</tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/** Signed out: the same pages in a light public frame, like the privacy page. */
export function PublicModels({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <header className="shared-bar">
        <Link to="/" className="shared-brand" style={{ minHeight: 40 }}><Mark size={22} /><b>Hive</b></Link>
        <span className="grow" />
        <Link className="btn ghost sm" to="/models">Models</Link>
        <Link className="btn primary sm" to="/sign-in?next=/models">Sign in</Link>
      </header>
      <main className="page" id="main">{children}</main>
    </div>
  );
}
