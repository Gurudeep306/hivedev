// The world list of AI models for the Models page: every chat model that has a known API or a public score,
// joined from models.dev, OpenRouter, LMArena, Hugging Face and Hive's own measured speed. Rebuilt when a catalog changes.
import { and, desc, eq, gt } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { catalogs, ledger } from '../db/schema.js';
import { makerOf } from '../chat/chat.js';
import { provider } from '../providers/catalog.js';
import { ARENA_CATS, MODELS_DEV_ID, readCatalog, recent, type Arena, type ArenaCat, type CatProvider, type HfModel, type OrModel } from './sync.js';

export type Where = { provider: string; name: string; model: string; free: boolean; in?: number; out?: number; keyUrl?: string; inHive: boolean };
export type Scores = { hive?: number; coding?: number; reasoning?: number; math?: number; writing?: number; webdev?: number; vision?: number; aa?: number };
export type WorldModel = {
  key: string; name: string; maker: string; open: boolean; hf?: string; ctx?: number; vision: boolean; tools: boolean; reasoning: boolean;
  released?: string; expires?: string; free: boolean; in?: number; out?: number; where: Where[];
  scores: Scores; arena: Partial<Record<ArenaCat, { rating: number; rank: number; of: number }>>; aaIndex?: number;
  /** The Hive score uses only one source (marked ~). */
  approx: boolean; speed?: number; downloads?: number; likes?: number; isNew: boolean;
};

/** One key per model, whoever serves it: “openai/GPT-6.3 Astra (Max)” and “gpt-6.3-astra:free” both become “gpt-6-3-astra”. */
export function modelKey(s: string) {
  let x = s.toLowerCase().trim();
  x = x.includes('/') ? x.split('/').pop()! : x.replace(/^[^:]{1,40}:\s+/, ''); // “Google: Gemini 4” → “gemini 4”
  x = x.split(':')[0]!.replace(/\s*\([^)]*\)\s*/g, ' ');
  x = x.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  x = x.replace(/-(20\d{2}-?\d{2}-?\d{2}|\d{4})$/, '').replace(/-(latest|instruct|it|chat)$/, '');
  return x.slice(0, 120);
}

const HIVE_ID = Object.fromEntries(Object.entries(MODELS_DEV_ID).map(([h, m]) => [m, h]));
const pretty = (s: string) => s.replace(/^[^:]{1,40}:\s+/, '').trim();
const MAKER_NAMES: Record<string, string> = { openai: 'OpenAI', google: 'Google', anthropic: 'Anthropic', meta: 'Meta', 'meta-llama': 'Meta', mistralai: 'Mistral', qwen: 'Alibaba', alibaba: 'Alibaba', deepseek: 'DeepSeek', 'deepseek-ai': 'DeepSeek', moonshotai: 'Moonshot', 'x-ai': 'xAI', xai: 'xAI', 'z-ai': 'Zhipu', zai: 'Zhipu', microsoft: 'Microsoft', nvidia: 'NVIDIA', minimax: 'MiniMax', cohere: 'Cohere', amazon: 'Amazon', ibm: 'IBM' };
const makerFrom = (id: string, org?: string) => {
  const m = makerOf(id, 'x');
  if (m !== 'Other') return m;
  const o = (org ?? (id.includes('/') ? id.split('/')[0] : '') ?? '').toLowerCase();
  return MAKER_NAMES[o] ?? (o ? o.replace(/(^|[-\s])(\w)/g, (_, a: string, b: string) => `${a ? ' ' : ''}${b.toUpperCase()}`).slice(0, 40) : 'Other');
};

let cache: { stamp: string; ledger: number; at: number; list: WorldModel[]; byKey: Map<string, WorldModel>; makers: { name: string; count: number }[] } | null = null;

/** Hive's own measured speed per model (output tokens a second, last 30 days), from answers long enough to count. */
function speeds(hive: Hive) {
  const rows = hive.db.select({ model: ledger.model, out: ledger.tokensOut, ms: ledger.latencyMs }).from(ledger)
    .where(and(eq(ledger.status, 'ok'), gt(ledger.at, Date.now() - 30 * 864e5), gt(ledger.tokensOut, 40))).all();
  const sum = new Map<string, { out: number; ms: number; n: number }>();
  for (const r of rows) {
    if (!r.ms || r.ms < 200) continue;
    const k = modelKey(r.model); const s = sum.get(k) ?? { out: 0, ms: 0, n: 0 };
    s.out += r.out; s.ms += r.ms; s.n++; sum.set(k, s);
  }
  return new Map([...sum].filter(([, s]) => s.n >= 3).map(([k, s]) => [k, Math.round((s.out / s.ms) * 1000)]));
}

export function world(hive: Hive) {
  // Rebuilt when a catalog changes, at most once a minute for new speed readings, and every hour for “new” marks.
  const last = hive.db.select({ id: ledger.id }).from(ledger).orderBy(desc(ledger.id)).limit(1).get()?.id ?? 0;
  const stamp = hive.db.select({ id: catalogs.id, at: catalogs.fetchedAt }).from(catalogs).all().map((r) => `${r.id}:${r.at}`).join('|') + `|${Math.floor(Date.now() / 3600_000)}`;
  if (cache?.stamp === stamp && (cache.ledger === last || Date.now() - cache.at < 60_000)) return cache;
  const md = readCatalog<CatProvider[]>(hive, 'providers') ?? [];
  const or = readCatalog<OrModel[]>(hive, 'or-models') ?? [];
  const arena = readCatalog<Arena>(hive, 'arena') ?? { cats: {} };
  const hf = new Map((readCatalog<HfModel[]>(hive, 'hf') ?? []).map((m) => [m.id.toLowerCase(), m]));
  const fresh = new Set([...recent(hive, 'or-models').map((x) => modelKey(x.id)), ...recent(hive, 'providers').filter((x) => x.id.includes('/')).map((x) => modelKey(x.id))]);
  const speed = speeds(hive);
  const map = new Map<string, WorldModel>();
  const add = (key: string, name: string, maker: string) => {
    let m = map.get(key);
    if (!m) { m = { key, name, maker, open: false, vision: false, tools: false, reasoning: false, free: false, where: [], scores: {}, arena: {}, approx: false, isNew: fresh.has(key) }; map.set(key, m); }
    return m;
  };
  const place = (m: WorldModel, w: Where) => {
    if (m.where.some((x) => x.provider === w.provider && x.model === w.model)) return;
    m.where.push(w);
    if (w.free) m.free = true;
    if (!w.free && w.in !== undefined && (m.in === undefined || w.in + (w.out ?? 0) < m.in + (m.out ?? 0))) { m.in = w.in; m.out = w.out; }
  };

  // OpenRouter first: its names and makers are the cleanest.
  const orDef = provider('openrouter');
  for (const o of or) {
    const key = modelKey(o.id);
    if (!key || o.id.startsWith('openrouter/')) continue; // its routers pick a model for you; they aren't one
    const m = add(key, pretty(o.name).replace(/\s*\((free|batch)\)$/i, ''), makerFrom(o.id));
    m.open ||= !!o.open; m.hf ??= o.hf; m.ctx = Math.max(m.ctx ?? 0, o.ctx ?? 0) || undefined;
    m.vision ||= !!o.vision; m.tools ||= !!o.tools; m.reasoning ||= !!o.reasoning; m.released ??= o.created; m.expires ??= o.expires;
    if (o.aa !== undefined) m.aaIndex = Math.max(m.aaIndex ?? 0, o.aa);
    place(m, { provider: 'openrouter', name: 'OpenRouter', model: o.id, free: o.free, in: o.free ? 0 : o.in, out: o.free ? 0 : o.out, keyUrl: orDef?.keyUrl, inHive: true });
  }
  // models.dev: who else serves each model, and their prices.
  for (const p of md) {
    const hiveId = HIVE_ID[p.id] ?? (p.api ? `md-${p.id}` : undefined);
    const def = hiveId ? provider(hiveId) : undefined;
    for (const x of p.models) {
      const key = modelKey(x.id);
      if (!key || p.id === 'openrouter') continue;
      if (!map.has(key) && map.size >= 4000) continue;
      let maker = makerFrom(x.id, MAKER_NAMES[p.id] ? p.id : undefined);
      if (maker === 'Other' && !HIVE_ID[p.id]) maker = p.name; // a lab that serves only its own models
      const m = add(key, x.name, maker);
      m.ctx = Math.max(m.ctx ?? 0, x.ctx ?? 0) || undefined;
      m.vision ||= !!x.vision; m.tools ||= !!x.tools; m.reasoning ||= !!x.reasoning; m.released ??= x.released;
      place(m, { provider: def?.id ?? p.id, name: def?.name ?? p.name, model: x.id, free: x.free, in: x.in, out: x.out, keyUrl: def?.keyUrl ?? p.doc, inHive: !!def });
    }
  }
  // LMArena: the best variant of each model in each category, scaled 0–100 within that category.
  for (const cat of Object.keys(ARENA_CATS) as ArenaCat[]) {
    const rows = arena.cats[cat] ?? [];
    if (!rows.length) continue;
    const hi = rows[0]!.rating, lo = rows[rows.length - 1]!.rating;
    const best = new Map<string, { r: typeof rows[number]; i: number }>();
    rows.forEach((r, i) => { const k = modelKey(r.name); if (k && !best.has(k)) best.set(k, { r, i }); });
    for (const [k, { r, i }] of best) {
      if (!map.has(k) && cat !== 'overall') continue;
      const m = add(k, r.name.replace(/\s*\([^)]*\)\s*$/, ''), makerFrom(r.name, r.org));
      if (m.maker === 'Other' && r.org) m.maker = makerFrom(r.name, r.org);
      if (/open|apache|mit|llama|gemma|qwen|cc-by/i.test(r.license ?? '') && !/proprietary/i.test(r.license ?? '')) m.open = true;
      m.arena[cat] = { rating: r.rating, rank: i + 1, of: rows.length };
      const n = Math.round(((r.rating - lo) / Math.max(1, hi - lo)) * 100);
      const slot = ({ overall: 'hive', hard: 'reasoning' } as Record<string, keyof Scores>)[cat] ?? (cat as keyof Scores);
      if (cat === 'overall') m.scores.hive = n; else m.scores[slot] = n;
    }
  }
  // Artificial Analysis, scaled the same way; the Hive score blends it with LMArena.
  const aas = [...map.values()].map((m) => m.aaIndex).filter((x): x is number => x !== undefined);
  const aHi = Math.max(...aas, 1), aLo = Math.min(...aas, 0);
  for (const m of map.values()) {
    if (m.aaIndex !== undefined) m.scores.aa = Math.round(((m.aaIndex - aLo) / Math.max(1, aHi - aLo)) * 100);
    const parts = [m.scores.hive, m.scores.aa].filter((x): x is number => x !== undefined);
    m.scores.hive = parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : undefined;
    m.approx = parts.length === 1;
    m.scores.coding ??= m.scores.webdev;
    const h = m.hf ? hf.get(m.hf.toLowerCase()) : undefined;
    if (h) { m.downloads = h.downloads; m.likes = h.likes; m.open = true; }
    m.speed = speed.get(m.key);
    m.where.sort((a, b) => Number(b.free) - Number(a.free) || Number(b.inHive) - Number(a.inHive) || (a.in ?? 1e9) - (b.in ?? 1e9));
  }
  const list = [...map.values()].filter((m) => m.where.length || m.scores.hive !== undefined);
  const counts = new Map<string, number>();
  for (const m of list) counts.set(m.maker, (counts.get(m.maker) ?? 0) + 1);
  cache = { stamp, ledger: last, at: Date.now(), list, byKey: new Map(list.map((m) => [m.key, m])), makers: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) };
  return cache;
}

/** How fresh each source of the world list is. */
export function worldSources(hive: Hive) {
  const rows = new Map(hive.db.select({ id: catalogs.id, at: catalogs.fetchedAt, error: catalogs.error }).from(catalogs).all().map((r) => [r.id, r]));
  const arena = readCatalog<Arena>(hive, 'arena');
  return (['providers', 'or-models', 'arena', 'hf', 'rates'] as const).map((id) => ({ id, at: rows.get(id)?.at ?? null, ok: !rows.get(id)?.error, ...(id === 'arena' && arena?.date ? { published: arena.date } : {}) }));
}

export const rupees = (hive: Hive) => readCatalog<{ inr: number }>(hive, 'rates')?.inr ?? null;
export const resetWorld = () => { cache = null; };

export type Task = 'code' | 'math' | 'writing' | 'quick' | 'general';
/** What kind of ask this is, so Auto can put the AI that scores best for it first. */
export function taskOf(text: string): Task {
  if (/```|\b(code|coding|function|bug|error|stack ?trace|typescript|python|javascript|java|rust|sql|regex|compile|refactor|html|css|api)\b/i.test(text)) return 'code';
  if (/\b(solve|equation|integral|derivative|probability|prove|theorem|calculate|maths?)\b|\d\s*[+*/^×÷]\s*\d/i.test(text)) return 'math';
  if (/\b(write|essay|story|poem|email|letter|blog|rewrite|draft|caption|speech)\b/i.test(text)) return 'writing';
  return text.trim().length < 80 ? 'quick' : 'general';
}
/** A model's 0–100 score for a kind of task, from the world list; undefined when no source scored it. */
export function taskScore(hive: Hive, model: string, task: Task): number | undefined {
  const m = world(hive).byKey.get(modelKey(model));
  if (!m) return undefined;
  const s = m.scores;
  if (task === 'code') return s.coding ?? s.hive;
  if (task === 'math') return s.math ?? s.reasoning ?? s.hive;
  if (task === 'writing') return s.writing ?? s.hive;
  if (task === 'quick' && m.speed !== undefined) return Math.round(Math.min(100, m.speed) * 0.4 + (s.hive ?? 50) * 0.6);
  return s.hive;
}
