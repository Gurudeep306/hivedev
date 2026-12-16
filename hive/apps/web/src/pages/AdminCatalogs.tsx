import { useState } from 'react';
import { message, post } from '../api';
import { Icon, St } from '../ui/icons';
import { HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';

/*
 * Admin → Catalogs: where Hive's lists of providers, models, extensions, agents and skills come from,
 * how fresh each one is, what is new, and a button to check again now.
 */
export type CatalogRow = {
  id: string; label: string; url: string; about: string; count: number; added: number; fresh: number; newest: string[];
  fetchedAt: number | null; checkedAt: number | null; error: string | null; stale: boolean;
};

const META: Record<string, { icon: string; unit: (n: number) => string; name: (id: string) => string }> = {
  providers: { icon: 'cloud', unit: (n) => `${n.toLocaleString()} providers and models`, name: (id) => (id.includes('/') ? `${id.split('/').slice(1).join('/')} · ${id.split('/')[0]}` : id) },
  'free-models': { icon: 'fuel', unit: (n) => `${n.toLocaleString()} free models`, name: (id) => id.replace(/:free$/, '') },
  extensions: { icon: 'plug', unit: (n) => `${n.toLocaleString()} extensions`, name: (id) => id.split('/').pop() ?? id },
  agents: { icon: 'agents', unit: (n) => `${n.toLocaleString()} coding agents`, name: (id) => id },
  hive: { icon: 'hex', unit: (n) => `${n.toLocaleString()} source fixes and additions`, name: (id) => id },
  skills: { icon: 'wand', unit: (n) => `${n.toLocaleString()} skills`, name: (id) => id.split('/').pop() ?? id },
  'or-models': { icon: 'layers', unit: (n) => `${n.toLocaleString()} models with prices and scores`, name: (id) => id },
  arena: { icon: 'chart', unit: (n) => `${n.toLocaleString()} models ranked`, name: (id) => id },
  hf: { icon: 'download', unit: (n) => `${n.toLocaleString()} open models`, name: (id) => id },
  rates: { icon: 'refresh', unit: () => 'US$ to ₹ rate', name: (id) => id },
  plugins: { icon: 'cards', unit: (n) => `${n.toLocaleString()} plugins`, name: (id) => id.split('/').pop() ?? id },
};

export function Catalogs() {
  const { data, reload } = useLoad<{ catalogs: CatalogRow[] }>('/api/admin/catalogs');
  const [busy, setBusy] = useState<string | null>(null);
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const toast = useToast();
  const list = rows ?? data?.catalogs;
  if (!list) return <HexLoad label="Loading catalogs…" rows={3} />;

  const check = async (id?: string) => {
    setBusy(id ?? 'all');
    try {
      const r = await post<{ catalogs: CatalogRow[] }>('/api/admin/catalogs/sync', id ? { id } : {});
      setRows(r.catalogs);
      const one = id && r.catalogs.find((c) => c.id === id);
      const bad = r.catalogs.filter((c) => c.error).length;
      toast(one ? (one.error ? { kind: 'fail', title: one.error } : { kind: 'done', title: `${one.label}: up to date`, body: one.fresh ? `${one.fresh} new in the last 14 days.` : undefined })
        : { kind: bad ? 'need' : 'done', title: `Checked ${r.catalogs.length} catalogs`, body: bad ? `${bad} couldn’t be reached; they keep their last copy.` : undefined });
    } catch (e) { toast({ kind: 'fail', title: message(e) }); reload(); } finally { setBusy(null); }
  };
  const failing = list.filter((c) => c.error).length;
  const fresh = list.reduce((n, c) => n + c.fresh, 0);
  const last = Math.max(0, ...list.map((c) => c.checkedAt ?? 0));

  return (
    <div className="card cat-adm">
      <div className="cat-adm-top">
        <div className="grow">
          <b>{failing ? <><St kind="warn" />{failing} couldn’t be reached</> : <><St kind="live" />All catalogs are read daily</>}</b>
          <small>Last check <When ms={last || null} /> · {fresh ? `${fresh} new in the last 14 days` : 'nothing new in the last 14 days'}. A catalog that can’t be reached keeps its last copy.</small>
        </div>
        <button className="btn ghost sm" onClick={() => check()} disabled={!!busy}>{busy === 'all' ? <Spinner /> : <Icon name="refresh" />}Check all now</button>
      </div>
      <ul className="cat-adm-list">
        {list.map((c) => {
          const m = META[c.id] ?? { icon: 'hex', unit: (n: number) => `${n} items`, name: (id: string) => id };
          return (
            <li key={c.id}>
              <span className="cat-adm-ic"><Icon name={m.icon} size={18} /></span>
              <div className="grow cat-adm-main">
                <div className="cat-adm-h">
                  <b>{c.label}</b>
                  {c.fresh > 0 && <span className="tag new">{c.fresh} new</span>}
                  {c.error ? <span className="tag warn">Not reached</span> : c.stale && <span className="tag warn">Out of date</span>}
                </div>
                <small className="faint">{c.fetchedAt ? m.unit(c.count) : 'Not read yet'} · updated <When ms={c.fetchedAt} />{c.checkedAt && c.checkedAt !== c.fetchedAt ? <> · tried <When ms={c.checkedAt} /></> : null}</small>
                <small className="faint">{c.about} <a href={c.url} target="_blank" rel="noreferrer noopener">Source<span className="sr-only"> for {c.label} (opens in a new tab)</span></a>
                  {c.id === 'extensions' && <> · This data comes from the Official MCP Registry.</>}</small>
                {c.error && <small className="cat-adm-err">{c.error}. Hive will try again within the hour.</small>}
                {c.newest.length > 0 && (
                  <div className="cat-adm-new" aria-label={`New in ${c.label}`}>
                    {c.newest.map((id) => <span key={id} className="chip" title={id}>{m.name(id)}</span>)}
                    {c.fresh > c.newest.length && <span className="faint">+{c.fresh - c.newest.length} more</span>}
                  </div>
                )}
              </div>
              <button className="btn quiet sm" onClick={() => check(c.id)} disabled={!!busy} aria-label={`Check ${c.label} now`}>{busy === c.id ? <Spinner /> : <Icon name="refresh" />}<span className="cat-adm-btn">Check now</span></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
