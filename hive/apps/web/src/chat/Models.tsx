import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { get, put } from '../api';
import { useLive } from '../live';
import { Icon } from '../ui/icons';
import { Logo } from '../ui/Logo';
/** A model's logo: its maker, with a small badge for where it runs. */
export const ModelLogo = ({ m, size = 22, working }: { m: Pick<Model, 'model' | 'maker' | 'provider' | 'access'>; size?: number; working?: boolean }) => (
  <Logo of={m.access === 'house' ? 'house' : [m.model, m.maker, m.provider]} badge={m.access === 'house' ? null : m.provider} size={size} working={working} />
);

/*
 * The model picker in the chat box and the "Your models" list in the side bar.
 * Both read /api/chat/models: who made each model, what it can do, its free limit left and today's use.
 */

export type Model = {
  id: string; name: string; model: string; free: boolean; provider: string; providerName: string;
  access: 'key' | 'shared' | 'plan' | 'house'; maker: string; strengths: string[]; sees: boolean; tools: boolean; ctx: number | null;
  left: number | null; resetsAt: number | null; exact: boolean; today: { requests: number; failed: number };
  status: 'ok' | 'low' | 'trouble' | 'out'; star: boolean;
  /** Set on the other models of a key: the key's own id. They share its limit. */
  of?: string; thinks?: boolean;
  /** Why this model can't be used now (a paid one behind the ₹0 guard), or null. */
  locked?: string | null;
};
type Models = { models: Model[]; next: string | null; stars: string[]; auto?: 'best' | 'picks' };
/** A model id without its maker folder: "meta-llama/llama-4-scout" → "llama-4-scout". */
export const shortModel = (id: string) => id.split('/').pop() || id;

let shared: Models | null = null;
const subs = new Set<(m: Models) => void>();
/** One list for the whole app: the picker and the side bar update together, after each answer and when a key changes. */
export function useModels(tick?: unknown) {
  const [m, setM] = useState<Models | null>(shared);
  const load = useCallback(() => { get<Models>('/api/chat/models').then((x) => { shared = x; subs.forEach((f) => f(x)); }, () => undefined); }, []);
  useEffect(() => { subs.add(setM); return () => { subs.delete(setM); }; }, []);
  useEffect(load, [load, tick]);
  useLive(useCallback((t) => { if (/^(keyring|fuel|bridge)\./.test(t)) load(); }, [load]));
  const star = useCallback(async (id: string, on: boolean) => {
    if (!shared) return;
    const stars = on ? [...shared.stars, id] : shared.stars.filter((x) => x !== id);
    const x = { ...shared, stars, models: shared.models.map((r) => (r.id === id ? { ...r, star: on } : r)) };
    shared = x; subs.forEach((f) => f(x));
    await put('/api/chat/stars', { ids: stars }).catch(load);
  }, [load]);
  return { data: m, reload: load, star };
}

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
/** % left as a small ring. Empty ring when there's no reading yet. */
export function Ring({ m, size = 16 }: { m: Pick<Model, 'left' | 'status'> | null | undefined; size?: number }) {
  const r = size / 2 - 2, C = 2 * Math.PI * r, pct = m?.left ?? null;
  return (
    <svg className={`ring s-${m?.status ?? 'ok'}`} viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="rg-t" />
      {pct != null && <circle cx={size / 2} cy={size / 2} r={r} className="rg-f" strokeDasharray={`${(pct / 100) * C} ${C}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
    </svg>
  );
}
/** "62% left", "Back 05:30", "No reading yet". */
export const leftText = (m: Model) => (m.status === 'out' ? (m.resetsAt ? `Back ${hhmm(m.resetsAt)}` : 'Out for now') : m.left != null ? `${m.exact ? '' : '~'}${m.left}% left` : m.access === 'plan' ? 'Your plan' : m.free ? 'Free' : 'Paid');
const STATUS = { ok: 'Working', low: 'Running low', trouble: 'Failing often today', out: 'Out for now' } as const;
export const describe = (m: Model) => [m.name, m.model, STATUS[m.status], m.left != null ? `${m.left}% of the free limit left` : null, m.resetsAt ? `resets ${hhmm(m.resetsAt)}` : null, `${m.today.requests} request${m.today.requests === 1 ? '' : 's'} today`].filter(Boolean).join(' · ');

type By = 'service' | 'access' | 'maker' | 'strength';
/** Rows shown per group before "Show all": a key can offer hundreds. Searching shows everything. */
const FOLD = 6;
const ACCESS: Record<Model['access'], string> = { key: 'Your AIs', shared: 'Shared with you', plan: 'Plans on your computer', house: 'Hive free' };
const STRENGTH: Record<string, string> = { code: 'Code', reasoning: 'Reasoning', fast: 'Fast', pictures: 'Sees pictures', general: 'General' };
function groups(list: Model[], by: By): [string, Model[]][] {
  const key = (m: Model) => (by === 'service' ? m.name : by === 'access' ? ACCESS[m.access] : by === 'maker' ? m.maker : STRENGTH[m.strengths[0] ?? 'general'] ?? 'General');
  const out = new Map<string, Model[]>();
  for (const m of list) { const k = key(m); out.set(k, [...(out.get(k) ?? []), m]); }
  return [...out];
}

/** The chat box's AI picker: a button that opens a panel with search, grouping, stars, limits and what each model can do. */
export function ModelPicker({ value, onChange, tick }: { value: string; onChange: (id: string) => void; tick?: unknown }) {
  const { data, star } = useModels(tick);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [by, setBy] = useState<By>(() => (localStorage.getItem('hive.picker.by') as By | null) ?? 'service');
  const [unfold, setUnfold] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const list = data?.models ?? [];
  const cur = list.find((m) => m.id === value);
  const next = list.find((m) => m.id === data?.next);
  const shown = useMemo(() => {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    return w.length ? list.filter((m) => w.every((x) => `${m.name} ${m.model} ${m.maker} ${m.providerName} ${m.strengths.join(' ')}`.toLowerCase().includes(x))) : list;
  }, [q, list]);
  const starred = shown.filter((m) => m.star);
  const grouped = useMemo(() => groups(shown.filter((m) => !m.star), by).map(([g, ms]) => [g, ms, q || unfold.has(g) ? ms : ms.slice(0, FOLD)] as const), [shown, by, q, unfold]);
  const order = [...(q ? [] : ['auto']), ...starred.map((m) => m.id), ...grouped.flatMap(([, , ms]) => ms.filter((m) => !m.locked).map((m) => m.id))];

  useEffect(() => { localStorage.setItem('hive.picker.by', by); }, [by]);
  // Open up or down, whichever has more room, and never under the page header.
  const [place, setPlace] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || matchMedia('(max-width: 760px), (pointer: coarse)').matches) { setPlace({}); return; }
    const r = box.current!.getBoundingClientRect();
    const above = r.top - 76, below = innerHeight - r.bottom - 16;
    setPlace(above >= below ? { bottom: 'calc(100% + 10px)', top: 'auto', maxHeight: Math.min(560, above) } : { top: 'calc(100% + 10px)', bottom: 'auto', maxHeight: Math.min(560, below) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setQ(''); setUnfold(new Set()); requestAnimationFrame(() => find.current?.focus());
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const pick = (id: string) => { onChange(id); setOpen(false); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); box.current?.querySelector<HTMLButtonElement>('.mp-btn')?.focus(); return; }
    const btns = [...(box.current?.querySelectorAll<HTMLButtonElement>('.mp-pick') ?? [])];
    const at = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); btns[Math.max(0, Math.min(btns.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
    if (e.target === find.current) {
      if (e.key === 'Enter' && order[0]) { e.preventDefault(); pick(order[0]); }
      if (!q && /^[1-9]$/.test(e.key) && order[Number(e.key) - 1]) { e.preventDefault(); pick(order[Number(e.key) - 1]!); }
    }
  };
  const label = value === 'auto' || !cur ? 'Auto' : cur.of ? `${cur.name} · ${shortModel(cur.model)}` : cur.name;
  const ringOf = value === 'auto' || !cur ? next : cur;
  const n = (id: string) => { const i = order.indexOf(id); return i >= 0 && i < 9 ? <kbd className="mp-n" aria-hidden="true">{i + 1}</kbd> : <span className="mp-n" />; };

  // Grouped by service, the group says the service, so the row leads with the model.
  const lead = (m: Model) => by === 'service' && (m.access === 'key' || m.access === 'shared');
  const row = (m: Model) => (
    <li key={m.id} className={`mp-row${m.status === 'out' ? ' out' : ''}${m.id === value ? ' on' : ''}${m.locked ? ' locked' : ''}`}>
      <button type="button" className="mp-pick" aria-current={m.id === value || undefined} aria-disabled={m.locked ? true : undefined}
        title={m.locked ?? describe(m)} onClick={() => { if (!m.locked) pick(m.id); }}>
        {n(m.id)}<ModelLogo m={m} size={28} />
        <span className="mp-name"><b>{lead(m) ? shortModel(m.model) : m.name}</b>{lead(m) ? (!m.of ? <small className="mp-auto">Set on this key</small> : m.model !== shortModel(m.model) && <small>{m.model}</small>) : <small>{m.model}</small>}</span>
        <span className="mp-can">
          {m.sees && <i title="Sees pictures"><Icon name="image" size={14} /></i>}{m.tools && <i title="Uses tools"><Icon name="wand" size={14} /></i>}{m.thinks && <i title="Thinks before answering"><Icon name="brain" size={14} /></i>}
        </span>
        {m.access === 'plan' || m.access === 'house' ? null : <span className={`mp-tag${m.free ? '' : ' paid'}`}>{m.locked ? <><Icon name="lock" size={12} />Paid</> : m.free ? 'Free' : 'Paid'}</span>}
        <span className="mp-left"><Ring m={m} size={14} />{m.left != null || m.status === 'out' || m.access === 'plan' || m.access === 'house' ? leftText(m) : ''}</span>
      </button>
      <button type="button" className={`mp-star${m.star ? ' on' : ''}`} aria-pressed={m.star} aria-label={`${m.star ? 'Unstar' : 'Star'} ${m.name}`} onClick={() => void star(m.id, !m.star)}><Icon name="star" size={14} /></button>
    </li>
  );

  return (
    <div className="mp" ref={box} onKeyDown={open ? keys : undefined}>
      <button type="button" className="mp-btn" aria-haspopup="dialog" aria-expanded={open} aria-label={`Which AI answers: ${label}`} title={ringOf ? describe(ringOf) : 'Which AI answers'} onClick={() => setOpen((o) => !o)}>
        {ringOf ? <ModelLogo m={ringOf} size={20} /> : <Logo of="house" size={20} />}<span className="mp-l">{label}</span><Ring m={ringOf} size={14} /><Icon name="down" size={14} />
      </button>
      {open && (
        <div className="mp-pop" role="dialog" aria-label="Pick the AI that answers" style={place}>
          <div className="mp-top">
            <label className="mp-find"><Icon name="search" size={15} /><input ref={find} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models, makers, “code”…" aria-label="Search models" /></label>
            <div className="seg" role="radiogroup" aria-label="Group by">
              {(['service', 'maker', 'strength', 'access'] as const).map((b) => <button key={b} type="button" role="radio" aria-checked={by === b} className={by === b ? 'on' : ''} onClick={() => setBy(b)}>{b === 'service' ? 'Service' : b === 'access' ? 'Access' : b === 'maker' ? 'Maker' : 'Strength'}</button>)}
            </div>
          </div>
          <div className="mp-list">
            {!q && (
              <ul><li className={`mp-row${value === 'auto' ? ' on' : ''}`}>
                <button type="button" className="mp-pick" aria-current={value === 'auto' || undefined} onClick={() => pick('auto')}>
                  {n('auto')}<Logo of="house" size={28} />
                  <span className="mp-name"><b>Auto</b><small className="mp-auto">{data?.auto === 'picks' ? (next ? `Your picks, free first · now ${next.name}` : 'Your picks, free first') : 'Best free model for each ask, from every key'}</small></span>
                  <span className="mp-left">Moves on by itself</span>
                </button>
              </li></ul>
            )}
            {starred.length > 0 && <><div className="mp-h">Starred</div><ul>{starred.map(row)}</ul></>}
            {grouped.map(([g, ms, vis]) => (
              <div key={g}>
                <div className="mp-h">{g}{ms.length > 1 && <span className="mp-hn">{ms.length}</span>}</div>
                <ul>{vis.map(row)}</ul>
                {vis.length < ms.length && <button type="button" className="mp-more" onClick={() => setUnfold((u) => new Set(u).add(g))}>Show all {ms.length} from {g}<Icon name="down" size={14} /></button>}
              </div>
            ))}
            {!data && <p className="mp-empty">Loading models…</p>}
            {data && shown.length === 0 && <p className="mp-empty">No model matches “{q}”.</p>}
          </div>
          <div className="mp-foot">
            <span className="faint">Type to search · 1–9 picks · ↑↓ move</span>
            <Link to="/radar" onClick={() => setOpen(false)}>Free limits</Link>
            <Link to="/keyring" onClick={() => setOpen(false)}><Icon name="plus" size={14} />Add an AI</Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Side bar: every model you can use, with its ring, status and today's requests. Click starts a new chat with it. */
export function ModelsPanel({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useModels();
  const nav = useNavigate();
  const [open, setOpen] = useState(() => localStorage.getItem('hive.side.models') !== '0');
  useEffect(() => { localStorage.setItem('hive.side.models', open ? '1' : '0'); }, [open]);
  if (!data?.models.length) return null;
  const next = data.models.find((m) => m.id === data.next);
  const keys = data.models.filter((m) => !m.of);
  const list = [...keys].sort((a, b) => Number(b.star) - Number(a.star));
  return (
    <section className="mp-side" aria-label="Your models">
      <button type="button" className="mp-side-h" aria-expanded={open} title={next ? `Auto answers with ${describe(next)}` : 'Your models'} onClick={() => setOpen((o) => !o)}>
        <Ring m={next} size={18} /><span className="nl">Your models</span><span className="nl faint mono">{keys.length}</span><Icon name="down" size={14} />
      </button>
      {open && (
        <ul>
          {list.map((m) => (
            <li key={m.id}>
              <button type="button" className={m.status === 'out' ? 'out' : undefined} title={describe(m)} onClick={() => { onNavigate?.(); nav(`/?ai=${encodeURIComponent(m.id)}`); }}>
                <i className={`dot s-${m.status}`} aria-hidden="true" /><ModelLogo m={m} size={20} />
                <span className="mp-sn">{m.star && <Icon name="star" size={12} />}{m.name}</span><Ring m={m} size={14} />
                <span className="mono faint">{m.today.requests || ''}</span>
                <span className="sr-only">{describe(m)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
