import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { del, get, message, post } from '../api';
import { canvasOf, chartOf, imageUrl, KIND_ICON, KIND_LABEL, slidesOf, titleOf, type Kind } from '../chat/artifacts';
import { Chart, SlideCard } from '../chat/Panel';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { Dialog, Field, HexLoad, useToast, When } from '../ui/kit';

type Item = { key: string; chatId: string; chatTitle: string; messageId: string; index: number; kind: Kind; body: string; at: number };
const FILTERS: [Kind | 'all', string][] = [['all', 'All'], ['slides', 'Slides'], ['doc', 'Documents'], ['chart', 'Charts'], ['image', 'Pictures'], ['html', 'Web pages'], ['canvas', 'Canvas']];
const ICON = KIND_ICON;

/** Everything Scout made, from every chat, in one grid. */
export function Library() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'prompts' ? 'prompts' : 'made';
  const tabs = (
    <div className="seg lib-view" role="tablist" aria-label="Library">
      {([['made', 'What Scout made'], ['prompts', 'Prompts']] as const).map(([k, label]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : undefined} onClick={() => setParams(k === 'made' ? {} : { view: k }, { replace: true })}>{label}</button>)}
    </div>
  );
  if (view === 'prompts') return <><div className="page-h"><div><h1>Library</h1><p className="lede">Prompts anyone in this Hive shared. Use one to start a chat, or share your own.</p></div></div>{tabs}<Prompts /></>;
  return <Made tabs={tabs} />;
}

function Made({ tabs }: { tabs: React.ReactNode }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [f, setF] = useState<Kind | 'all'>('all');
  const [q, setQ] = useState('');
  useEffect(() => { get<{ items: Item[] }>('/api/library').then((r) => setItems(r.items), () => setItems([])); }, []);
  const shown = useMemo(() => (items ?? []).filter((i) => (f === 'all' || i.kind === f) && (!q || `${titleOf(i.kind, i.body)} ${i.chatTitle}`.toLowerCase().includes(q.toLowerCase()))), [items, f, q]);
  return (
    <>
      <div className="page-h"><div><h1>Library</h1><p className="lede">Everything Scout made for you, from every chat. Open one to see it, change it or download it.</p></div></div>
      {tabs}
      <div className="lib-bar">
        <div className="seg" role="group" aria-label="Show">{FILTERS.map(([k, label]) => <button key={k} className={f === k ? 'on' : undefined} aria-pressed={f === k} onClick={() => setF(k)}>{label}</button>)}</div>
        <label className="cl-search lib-search"><Icon name="search" /><span className="sr-only">Search the library</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" /></label>
      </div>
      {items === null ? <HexLoad label="Loading your library" rows={3} />
        : items.length === 0 ? (
          <div className="card pad empty-ring"><RestingBee size={96} /><b>Nothing here yet</b><p>Ask Scout for slides, a document, a chart, a picture or a web page, and it shows up here.</p><Link className="btn primary" to="/">Start a chat</Link></div>
        ) : shown.length === 0 ? <p className="faint">Nothing matches.</p> : (
          <ul className="lib-grid">
            {shown.map((i) => (
              <li key={i.key}>
                <Link className="lib-card" to={`/c/${i.chatId}?open=${encodeURIComponent(i.key)}`}>
                  <div className="lib-thumb" aria-hidden="true"><Thumb i={i} /></div>
                  <div className="lib-meta">
                    <b title={titleOf(i.kind, i.body)}>{titleOf(i.kind, i.body)}</b>
                    <small><Icon name={ICON[i.kind]} size={12} />{KIND_LABEL[i.kind]} · <When ms={i.at} /></small>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}

/** A small, real picture of a canvas: the map's branches, the plan's columns, the board's tiles, the comparison's winner. */
function CanvasThumb({ c }: { c: NonNullable<ReturnType<typeof canvasOf>> }) {
  if (c.type === 'mindmap') {
    const kids = c.root.children.slice(0, 6);
    return (
      <div className="lt lt-map" data-artifact>
        <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet">
          {kids.map((_, k) => { const a = (Math.PI * 2 * k) / kids.length - Math.PI / 2; return <path key={k} d={`M100 60 Q ${100 + Math.cos(a) * 30} ${60 + Math.sin(a) * 10} ${100 + Math.cos(a) * 70} ${60 + Math.sin(a) * 40}`} />; })}
        </svg>
        <span className="lt-root" style={{ left: '50%', top: '50%' }}>{c.root.text}</span>
        {kids.map((n, k) => { const a = (Math.PI * 2 * k) / kids.length - Math.PI / 2; return <span key={n.id} style={{ left: `${50 + Math.cos(a) * 35}%`, top: `${50 + Math.sin(a) * 33}%` }}>{n.text}</span>; })}
      </div>
    );
  }
  if (c.type === 'plan') return <div className="lt lt-plan" data-artifact>{c.columns.slice(0, 3).map((col) => <div key={col.name}><b>{col.name}</b>{col.cards.slice(0, 3).map((x) => <i key={x.id}>{x.text}</i>)}</div>)}</div>;
  if (c.type === 'compare') return <div className="lt lt-cmp" data-artifact>{c.options.slice(0, 3).map((o, k) => { const w = c.rows.filter((r) => r.best === k).length; return <div key={o} style={{ '--w': `${Math.max(12, (w / Math.max(1, c.rows.length)) * 100)}%` } as React.CSSProperties}><b>{o}</b><span /><small>{w} of {c.rows.length}</small></div>; })}</div>;
  return <div className="lt lt-board" data-artifact>{c.items.slice(0, 8).map((x) => <span key={x.id} style={'color' in x ? { background: x.color } : undefined}>{'word' in x ? x.word : 'note' in x ? x.note : ''}</span>)}</div>;
}

function Thumb({ i }: { i: Item }) {
  if (i.kind === 'slides') { const s = slidesOf(i.body)[0]; return s ? <SlideCard s={s} i={0} theme="hive" /> : null; }
  if (i.kind === 'chart') { const c = chartOf(i.body); return c ? <div className="lib-chart"><Chart spec={c} mini /></div> : null; }
  if (i.kind === 'image') return <img src={imageUrl(i.body, Math.abs([...`${i.messageId}:${i.index}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 100000, 384)} alt="" loading="lazy" />;
  if (i.kind === 'canvas') { const c = canvasOf(i.body); return c ? <CanvasThumb c={c} /> : null; }
  if (i.kind === 'doc') return <div className="lib-doc" data-artifact>{i.body.replace(/^#.*$/m, '').replace(/[#*_`>\-]/g, '').trim().slice(0, 320)}</div>;
  return <div className="lib-web"><Icon name="globe" size={28} /></div>;
}

type Prompt = { id: string; title: string; text: string; tag: string | null; uses: number; by: string | null; mine: boolean; hidden: boolean; at: number };
/** The prompt library: publish a prompt, find one, use it in a new chat. Admins can hide one. */
function Prompts() {
  const nav = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<{ prompts: Prompt[]; tags: { tag: string; n: number }[]; admin: boolean } | null>(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ title: '', text: '', tag: '' });
  const load = () => { get<NonNullable<typeof data>>(`/api/prompts?${new URLSearchParams({ ...(q ? { q } : {}), ...(tag ? { tag } : {}) })}`).then(setData, () => setData({ prompts: [], tags: [], admin: false })); };
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [q, tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); toast({ kind: 'done', title: done }); load(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  const use = async (p: Prompt) => { try { const r = await post<{ text: string }>(`/api/prompts/${p.id}/use`); nav(`/?q=${encodeURIComponent(r.text)}`); } catch (e) { toast({ kind: 'fail', title: message(e) }); } };
  return (
    <>
      <div className="lib-bar">
        <div className="seg" role="group" aria-label="Topic">
          <button className={!tag ? 'on' : undefined} aria-pressed={!tag} onClick={() => setTag(null)}>All</button>
          {(data?.tags ?? []).slice(0, 8).map((t) => <button key={t.tag} className={tag === t.tag ? 'on' : undefined} aria-pressed={tag === t.tag} onClick={() => setTag(t.tag)}>{t.tag}</button>)}
        </div>
        <label className="cl-search lib-search"><Icon name="search" /><span className="sr-only">Search prompts</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search prompts…" /></label>
        <button className="btn primary sm" onClick={() => setAdding(true)}><Icon name="plus" />Share a prompt</button>
      </div>
      {data === null ? <HexLoad label="Loading prompts" rows={3} />
        : data.prompts.length === 0 ? <div className="card pad empty-ring"><RestingBee size={96} /><b>{q || tag ? 'No prompt matches' : 'No prompts yet'}</b><p>Share a prompt that works well for you, and everyone in this Hive can use it.</p></div>
        : (
          <ul className="rows card">
            {data.prompts.map((p) => (
              <li key={p.id}>
                <Icon name="chat" />
                <div className="grow"><b>{p.title}{p.hidden && <span className="tag">Hidden</span>}</b><small className="pr-text">{p.text}</small><small>{[p.tag, p.by && `by ${p.by}`, `${p.uses} use${p.uses === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</small></div>
                <button className="btn ghost sm" onClick={() => void use(p)}>Use</button>
                {data.admin && !p.mine && <button className="btn quiet sm" onClick={() => void run(() => post(`/api/prompts/${p.id}/hide`, { hidden: !p.hidden }), p.hidden ? 'Shown again' : 'Hidden from everyone')}>{p.hidden ? 'Show' : 'Hide'}</button>}
                {(p.mine || data.admin) && <button className="btn quiet icon-only" aria-label={`Delete “${p.title}”`} onClick={() => void run(() => del(`/api/prompts/${p.id}`), 'Deleted')}><Icon name="trash" /></button>}
              </li>
            ))}
          </ul>
        )}
      <Dialog open={adding} title="Share a prompt" onClose={() => setAdding(false)} footer={<><button className="btn ghost" onClick={() => setAdding(false)}>Cancel</button><button className="btn primary" disabled={f.title.trim().length < 3 || f.text.trim().length < 10} onClick={() => void run(() => post('/api/prompts', { title: f.title, text: f.text, ...(f.tag.trim() ? { tag: f.tag.trim() } : {}) }), 'Shared with everyone in this Hive').then(() => { setAdding(false); setF({ title: '', text: '', tag: '' }); })}>Share</button></>}>
        <div className="stack16">
          <Field id="pr-title" label="Name"><input id="pr-title" className="input" maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Viva practice" autoFocus /></Field>
          <Field id="pr-text" label="The prompt" hint="Everyone in this Hive will see it. Leave out anything private."><textarea id="pr-text" className="input" rows={6} maxLength={4000} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
          <Field id="pr-tag" label="Topic (optional)"><input id="pr-tag" className="input" maxLength={30} value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })} placeholder="Study, Code, Writing…" list="pr-tags" /></Field>
          <datalist id="pr-tags">{(data?.tags ?? []).map((t) => <option key={t.tag} value={t.tag} />)}</datalist>
        </div>
      </Dialog>
    </>
  );
}
