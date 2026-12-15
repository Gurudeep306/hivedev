import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { canvasOf, CANVAS_LABEL, chartOf, imageUrl, KIND_ICON, KIND_LABEL, slidesOf, titleOf, type Kind } from '../chat/artifacts';
import { Chart, SlideCard } from '../chat/Panel';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { HexLoad, When } from '../ui/kit';

type Item = { key: string; chatId: string; chatTitle: string; messageId: string; index: number; kind: Kind; body: string; at: number };
const FILTERS: [Kind | 'all', string][] = [['all', 'All'], ['slides', 'Slides'], ['doc', 'Documents'], ['chart', 'Charts'], ['image', 'Pictures'], ['html', 'Web pages'], ['canvas', 'Canvas']];
const ICON = KIND_ICON;

/** Everything Scout made, from every chat, in one grid. */
export function Library() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [f, setF] = useState<Kind | 'all'>('all');
  const [q, setQ] = useState('');
  useEffect(() => { get<{ items: Item[] }>('/api/library').then((r) => setItems(r.items), () => setItems([])); }, []);
  const shown = useMemo(() => (items ?? []).filter((i) => (f === 'all' || i.kind === f) && (!q || `${titleOf(i.kind, i.body)} ${i.chatTitle}`.toLowerCase().includes(q.toLowerCase()))), [items, f, q]);
  return (
    <>
      <div className="page-h"><div><h1>Library</h1><p className="lede">Everything Scout made for you, from every chat. Open one to see it, change it or download it.</p></div></div>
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

function Thumb({ i }: { i: Item }) {
  if (i.kind === 'slides') { const s = slidesOf(i.body)[0]; return s ? <SlideCard s={s} i={0} theme="hive" /> : null; }
  if (i.kind === 'chart') { const c = chartOf(i.body); return c ? <div className="lib-chart"><Chart spec={c} mini /></div> : null; }
  if (i.kind === 'image') return <img src={imageUrl(i.body, Math.abs([...`${i.messageId}:${i.index}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 100000, 384)} alt="" loading="lazy" />;
  if (i.kind === 'canvas') { const c = canvasOf(i.body); return c ? <div className="lib-doc lib-canvas" data-artifact><b>{CANVAS_LABEL[c.type]}</b>{c.type === 'mindmap' ? c.root.children.map((n) => n.text).join(' · ') : c.type === 'plan' ? c.columns.map((x) => `${x.name} (${x.cards.length})`).join(' · ') : c.type === 'compare' ? c.options.join(' vs ') : c.items.length + ' items'}</div> : null; }
  if (i.kind === 'doc') return <div className="lib-doc" data-artifact>{i.body.replace(/^#.*$/m, '').replace(/[#*_`>\-]/g, '').trim().slice(0, 320)}</div>;
  return <div className="lib-web"><Icon name="globe" size={28} /></div>;
}
