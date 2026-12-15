import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router';
import { del, get, message, patch, post, put } from '../api';
import { Icon, St } from '../ui/icons';
import { Dialog, Field, HexLoad, Spinner, Switch, useToast, When } from '../ui/kit';
import { RestingBee } from '../ui/Bees';
import '../styles/extensions.css';

type Kind = 'tool' | 'skill' | 'plugin';
type Server = { name: string; how: 'computer' | 'online'; command?: string; status: 'unchecked' | 'checked' | 'approved' | 'changed'; tools: { name: string; description: string }[] };
type Install = {
  id: string; kind: Kind; ref: string; title: string; version: string; everyone: boolean; mine: boolean; enabled: boolean; autoUpdate: boolean; updateTo: string | null; updatedAt: number;
  skipped: string[]; skills: { name: string; description: string }[]; needs: { name: string; secret: boolean; required: boolean; description?: string; set: boolean }[]; servers: Server[];
};
type Item = {
  kind: Kind; ref: string; title: string; description: string; version: string; source?: string; openSource: boolean; category?: string; author?: string; new?: boolean;
  line: string; try: string; touches: string[]; runnable: boolean; users: number; blocked: { reason: string | null } | null; installed: Install | null;
};
type Page = { items: Item[]; total: number; counts: Record<Kind, number>; installed: number; admin: boolean };

const KINDS: { id: Kind; label: string; about: string }[] = [
  { id: 'tool', label: 'Tools', about: 'MCP servers your agents can call: they run on your computer through the Bridge, or online.' },
  { id: 'skill', label: 'Skills', about: 'Ways of working written as a SKILL.md. Type /name in a chat to use one.' },
  { id: 'plugin', label: 'Plugins', about: 'Bundles from open plugin marketplaces. Hive installs the tools and skills inside them.' },
];

/** A small honeycomb drawn from the extension's name: seven cells, a different pattern and shade for each one. */
export function CombPrint({ seed, size = 44, lit }: { seed: string; size?: number; lit?: boolean }) {
  const cells = useMemo(() => {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const pts = [[0, 0], [0, -1], [0.866, -0.5], [0.866, 0.5], [0, 1], [-0.866, 0.5], [-0.866, -0.5]];
    return pts.map(([x, y], i) => ({ x: 22 + x! * 13.2, y: 22 + y! * 13.2, o: i === 0 ? 1 : ((h >>> (i * 3)) & 7) / 7, i }));
  }, [seed]);
  const hex = (cx: number, cy: number, r = 7.2) => Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 3 * k; return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`; }).join(' ');
  return (
    <svg className={`comb-print${lit ? ' lit' : ''}`} width={size} height={size} viewBox="0 0 44 44" aria-hidden="true">
      {cells.map((c) => <polygon key={c.i} points={hex(c.x, c.y)} className="cp-cell" style={{ '--o': c.o.toFixed(2), '--i': c.i } as React.CSSProperties} />)}
    </svg>
  );
}

export function Extensions() {
  const me = useOutletContext<{ role: string } | undefined>();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>(() => (new URLSearchParams(location.search).get('kind') as Kind) || 'tool');
  const [only, setOnly] = useState<'all' | 'installed' | 'new'>('all');
  const [q, setQ] = useState('');
  const [data, setData] = useState<Page | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Item | null>(null);
  const [justIn, setJustIn] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (offset = 0) => {
    const n = ++seq.current;
    try {
      const r = await get<Page>(`/api/extensions?kind=${kind}&only=${only}&offset=${offset}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`);
      if (n !== seq.current) return;
      setData((d) => (offset && d ? { ...r, items: [...d.items, ...r.items] } : r));
    } catch (e) { toast({ kind: 'fail', title: message(e) }); }
  }, [kind, only, q, toast]);
  useEffect(() => { const t = setTimeout(() => void load(0), q ? 220 : 0); return () => clearTimeout(t); }, [load, q]);

  const refreshOne = (inst: Install | null, ref: string) => setData((d) => d && { ...d, items: d.items.map((x) => (x.ref === ref ? { ...x, installed: inst } : x)) });
  const install = async (it: Item, everyone = false) => {
    setBusy(it.ref);
    try {
      const r = await post<{ install: Install }>('/api/extensions/install', { kind: it.kind, ref: it.ref, everyone });
      refreshOne(r.install, it.ref);
      setJustIn(it.ref);
      setTimeout(() => setJustIn(null), 2400);
      const next = r.install.needs.some((n) => n.required && !n.set) || r.install.servers.length;
      toast({ kind: 'done', title: `${it.title} installed${everyone ? ' for everyone' : ''}`, body: next ? 'Add its keys and check its tools to finish.' : it.kind === 'skill' ? `Type /${it.title} in a chat to use it.` : undefined });
      if (next) setOpen({ ...it, installed: r.install });
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(null); }
  };

  const admin = !!data?.admin || me?.role === 'owner' || me?.role === 'admin';
  const about = KINDS.find((k) => k.id === kind)!;

  return (
    <div className="ext-page">
      <div className="page-h"><div><h1>Extensions</h1><p className="lede">Give your AIs new abilities. Open-source tools, skills and plugins, each installed just for you. Keys stay sealed in your vault.</p></div></div>

      <div className="ext-bar">
        <div className="seg ext-kinds" role="tablist" aria-label="Kind">
          {KINDS.map((k) => (
            <button key={k.id} role="tab" aria-selected={kind === k.id} className={kind === k.id ? 'on' : undefined} onClick={() => { setKind(k.id); setData(null); }}>
              {k.label}{data && <span className="ext-n">{data.counts[k.id].toLocaleString()}</span>}
            </button>
          ))}
        </div>
        <div className="ext-find">
          <Icon name="search" size={16} />
          <input className="input" type="search" aria-label={`Search ${about.label.toLowerCase()}`} placeholder={`Search ${about.label.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
        </div>
        <div className="seg sm" role="group" aria-label="Show">
          {(['all', 'installed', 'new'] as const).map((o) => <button key={o} aria-pressed={only === o} className={only === o ? 'on' : undefined} onClick={() => setOnly(o)}>{o === 'all' ? 'All' : o === 'installed' ? 'Installed' : 'New'}</button>)}
        </div>
      </div>
      <p className="ext-about">{about.about}</p>

      {!data ? <HexLoad label={`Loading ${about.label.toLowerCase()}…`} rows={3} /> : data.items.length === 0 ? (
        <div className="card pad empty-ring"><RestingBee size={96} /><b>{only === 'installed' ? `No ${about.label.toLowerCase()} installed yet` : q ? 'Nothing matches that' : 'The catalog is still loading'}</b>
          <p>{only === 'installed' ? 'Pick one from All and press Install.' : q ? 'Try a shorter word, or another kind above.' : 'Hive reads the open catalogs once a day. An admin can press Check now in Admin → Catalogs.'}</p></div>
      ) : (
        <>
          <ul className="ext-grid">
            {data.items.map((it, i) => (
              <li key={it.ref} className={`card ext-card${it.installed ? ' on' : ''}${it.blocked ? ' blocked' : ''}`} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
                <div className="ext-top">
                  <CombPrint seed={it.ref} lit={!!it.installed || justIn === it.ref} />
                  <div className="ext-name">
                    <b title={it.title}>{it.title}</b>
                    <small title={it.ref}>{it.author ? `by ${it.author}` : it.kind === 'tool' ? it.ref : it.ref.split('/').slice(0, -1).join('/')}{it.category ? ` · ${it.category}` : ''}</small>
                  </div>
                  <div className="ext-tags">
                    {it.new && <span className="tag new">New</span>}
                    {it.openSource && <span className="tag">Open source</span>}
                  </div>
                </div>
                <p className="ext-line">{it.line}</p>
                <p className="ext-try"><span>Try</span>{it.try}</p>
                {it.touches.length > 0 && <ul className="ext-touch" aria-label="What it touches">{it.touches.map((t) => <li key={t}>{t}</li>)}</ul>}
                <div className="ext-foot">
                  {it.blocked ? <span className="ext-state warn"><Icon name="shield" size={14} />Blocked{it.blocked.reason ? `: ${it.blocked.reason}` : ''}</span>
                    : it.installed ? <span className="ext-state ok"><St kind="done" />{status(it.installed)}</span>
                    : <span className="ext-meta">{it.users ? `${it.users} here use it` : it.version !== 'latest' ? `v${it.version}` : ''}</span>}
                  <div className="ext-acts">
                    {it.source && <a className="btn quiet sm icon-only" href={it.source} target="_blank" rel="noreferrer noopener" aria-label={`Source of ${it.title}`}><Icon name="github" size={15} /></a>}
                    {it.installed || (admin && it.blocked) ? <button className="btn ghost sm" onClick={() => setOpen(it)}>Manage</button>
                      : !it.blocked && <button className="btn primary sm" disabled={busy === it.ref || !it.runnable} onClick={() => void install(it)} title={it.runnable ? undefined : 'Nothing in it that Hive can run'}>{busy === it.ref ? <Spinner /> : <Icon name="plus" size={14} />}Install</button>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {data.items.length < data.total && (
            <div className="ext-more"><button className="btn ghost" disabled={more} onClick={async () => { setMore(true); await load(data.items.length); setMore(false); }}>{more ? <Spinner /> : null}Show more ({(data.total - data.items.length).toLocaleString()} left)</button></div>
          )}
          {kind === 'tool' && <p className="ext-credit">Tool data comes from the Official MCP Registry.</p>}
        </>
      )}

      {open && <Manage item={open} admin={admin} onClose={() => setOpen(null)} onInstall={(everyone) => void install(open, everyone)}
        onChange={(inst) => { refreshOne(inst, open.ref); setOpen(inst ? { ...open, installed: inst } : null); }}
        onBlock={async (block, reason) => {
          try {
            if (block) await put('/api/admin/extensions/block', { kind: open.kind, ref: open.ref, reason }); else await del(`/api/admin/extensions/block?kind=${open.kind}&ref=${encodeURIComponent(open.ref)}`);
            toast({ kind: 'done', title: block ? `${open.title} is blocked for everyone` : `${open.title} is allowed again` });
            setOpen(null); void load(0);
          } catch (e) { toast({ kind: 'fail', title: message(e) }); }
        }} />}
    </div>
  );
}

function status(i: Install) {
  if (!i.enabled) return 'Installed · off';
  if (i.needs.some((n) => n.required && !n.set)) return 'Needs a key';
  if (i.servers.some((s) => s.status === 'changed')) return 'Tools changed';
  if (i.servers.some((s) => s.status !== 'approved')) return 'Check its tools';
  if (i.updateTo) return 'Update ready';
  return i.everyone ? 'On for everyone' : 'Installed';
}

function Manage({ item, admin, onClose, onChange, onInstall, onBlock }: { item: Item; admin: boolean; onClose: () => void; onChange: (i: Install | null) => void; onInstall: (everyone: boolean) => void; onBlock: (block: boolean, reason?: string) => void }) {
  const toast = useToast();
  const i = item.installed;
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const act = async (what: string, fn: () => Promise<{ install: Install } | { ok: boolean }>, done?: string) => {
    setBusy(what);
    try { const r = await fn(); if ('install' in r) onChange(r.install); if (done) toast({ kind: 'done', title: done }); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(null); }
  };

  return (
    <Dialog open title={item.title} onClose={onClose} wide footer={<button className="btn ghost" onClick={onClose}>Done</button>}>
      <div className="ext-man">
        <div className="ext-man-head"><CombPrint seed={item.ref} size={56} lit={!!i} /><div><p className="ext-line">{item.line}</p><small className="faint">{item.ref}{i ? ` · v${i.version.slice(0, 12)}` : ''}</small></div></div>

        {!i && !item.blocked && admin && (
          <section className="ext-sec"><h3>Install</h3>
            <div className="row gap8"><button className="btn primary sm" onClick={() => onInstall(false)}>Just for me</button><button className="btn ghost sm" onClick={() => onInstall(true)}>For everyone</button></div>
          </section>
        )}

        {i && i.needs.length > 0 && (
          <section className="ext-sec"><h3>Keys</h3>
            <p className="faint">Sealed in your vault with your own key. Only your Bridge receives them, when it starts this tool.</p>
            <form className="col gap12" onSubmit={(e) => { e.preventDefault(); void act('keys', () => patch(`/api/extensions/${i.id}`, { secrets: keys }), 'Keys saved').then(() => setKeys({})); }}>
              {i.needs.map((n) => (
                <Field key={n.name} id={`k-${n.name}`} label={`${n.name}${n.required ? '' : ' (optional)'}`} hint={n.set ? 'Saved. Type a new value to replace it.' : n.description}>
                  <input id={`k-${n.name}`} className="input" type={n.secret ? 'password' : 'text'} autoComplete="off" value={keys[n.name] ?? ''} placeholder={n.set ? '••••••••' : ''} onChange={(e) => setKeys({ ...keys, [n.name]: e.target.value })} />
                </Field>
              ))}
              <div><button className="btn primary sm" disabled={busy === 'keys' || !Object.values(keys).some(Boolean)}>{busy === 'keys' && <Spinner />}Save keys</button></div>
            </form>
          </section>
        )}

        {i && i.servers.length > 0 && (
          <section className="ext-sec"><h3>Tools</h3>
            <p className="faint">Your Bridge starts each one once and lists its tools. Approve the list; if it ever changes, Hive leaves the tool out and asks you again.</p>
            <ul className="ext-servers">
              {i.servers.map((s) => (
                <li key={s.name}>
                  <div className="ext-srv-h">
                    <b><Icon name={s.how === 'computer' ? 'build' : 'globe'} size={15} />{s.name}</b>
                    <span className={`chip${s.status === 'approved' ? ' ok' : s.status === 'changed' ? ' warn' : ''}`}><St kind={s.status === 'approved' ? 'done' : s.status === 'changed' ? 'warn' : 'need'} />{s.status === 'approved' ? 'Approved' : s.status === 'changed' ? 'Tools changed' : s.status === 'checked' ? 'Ready to approve' : 'Not checked'}</span>
                  </div>
                  {s.command && <code className="ext-cmd">{s.command}</code>}
                  {s.tools.length > 0 && <ul className="ext-tools">{s.tools.slice(0, 30).map((t) => <li key={t.name}><b>{t.name}</b>{t.description && <span>{t.description}</span>}</li>)}</ul>}
                  <div className="row gap8">
                    <button className="btn ghost sm" disabled={!!busy} onClick={() => void act(`check-${s.name}`, async () => {
                      const r = await post<{ results: { server: string; ok: boolean; error?: string; tools: number }[]; install: Install }>(`/api/extensions/${i.id}/check`);
                      const mine = r.results.find((x) => x.server === s.name);
                      if (mine && !mine.ok) toast({ kind: 'fail', title: `${s.name} didn’t start`, body: mine.error });
                      const fresh = await get<{ installs: Install[] }>('/api/extensions/installed');
                      return { install: fresh.installs.find((x) => x.id === i.id)! };
                    })}>{busy === `check-${s.name}` ? <Spinner /> : <Icon name="refresh" size={14} />}Check tools</button>
                    {(s.status === 'checked' || s.status === 'changed') && <button className="btn primary sm" disabled={!!busy} onClick={() => void act('approve', () => post(`/api/extensions/${i.id}/approve`, { server: s.name }), `${s.name} approved`)}>Approve {s.tools.length} tools</button>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {i && i.skills.length > 0 && (
          <section className="ext-sec"><h3>Skills</h3>
            <ul className="ext-skills">{i.skills.map((s) => <li key={s.name}><code>/{s.name}</code><span>{s.description}</span></li>)}</ul>
          </section>
        )}

        {i && i.skipped.length > 0 && (
          <section className="ext-sec"><h3>Left out</h3><ul className="ext-skipped">{i.skipped.map((s) => <li key={s}>{s}</li>)}</ul></section>
        )}

        {i && (i.mine || admin) && (
          <section className="ext-sec"><h3>Settings</h3>
            <Switch on={i.enabled} label={i.everyone ? 'On for everyone' : 'On'} onChange={(v) => void act('on', () => patch(`/api/extensions/${i.id}`, { enabled: v }))} />
            {i.kind === 'tool' && <div className="ext-sw"><Switch on={i.autoUpdate} label="Take safe updates by themselves" onChange={(v) => void act('auto', () => patch(`/api/extensions/${i.id}`, { autoUpdate: v }))} /><small className="faint">Same way of running, no new keys</small></div>}
            <div className="row gap8 wrap">
              <button className="btn ghost sm" disabled={!!busy} onClick={() => void act('update', () => post(`/api/extensions/${i.id}/update`), 'Updated. Check its tools again.')}>{busy === 'update' ? <Spinner /> : <Icon name="download" size={14} />}{i.updateTo ? `Update to ${i.updateTo}` : 'Read it again'}</button>
              <button className="btn quiet sm danger" disabled={!!busy} onClick={() => void act('rm', async () => { await del(`/api/extensions/${i.id}`); onChange(null); return { ok: true }; }, `${item.title} removed`)}><Icon name="trash" size={14} />Remove</button>
            </div>
            <small className="faint">Updated <When ms={i.updatedAt} /></small>
          </section>
        )}

        {admin && (
          <section className="ext-sec"><h3>For admins</h3>
            {item.blocked ? <button className="btn ghost sm" onClick={() => onBlock(false)}>Allow it again</button> : (
              <div className="ext-block">
                <input className="input" aria-label="Why block it (optional)" placeholder="Why block it (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                <button className="btn ghost sm danger" onClick={() => onBlock(true, reason || undefined)}><Icon name="shield" size={14} />Block for everyone</button>
              </div>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}
