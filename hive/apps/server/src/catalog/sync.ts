// Living catalogs: what Hive knows about AI providers, models, agents and extensions comes from public registries,
// refreshed every day, so new providers, models and extensions show up without a new Hive release.
// If a registry can't be reached, the last copy stays (or, on a brand-new Hive, the built-in list).
import { eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { catalogs } from '../db/schema.js';
import { setDynamicProviders, type ProviderDef } from '../providers/catalog.js';

export type CatalogId = 'providers' | 'free-models' | 'extensions' | 'agents' | 'hive';
export const DAY = 864e5;
const T = 30_000;
const UA = 'hive-server (catalog sync)';

export const SOURCES: Record<CatalogId, { label: string; url: string; about: string }> = {
  providers: { label: 'AI providers and models', url: 'https://models.dev/api.json', about: 'models.dev, an open-source community catalog of providers, models, prices and context sizes.' },
  'free-models': { label: 'Free models on OpenRouter', url: 'https://openrouter.ai/api/v1/models', about: 'OpenRouter’s public model list; models priced at 0 are free.' },
  extensions: { label: 'Extensions (MCP servers)', url: 'https://registry.modelcontextprotocol.io/v0.1/servers', about: 'The official MCP Registry.' },
  agents: { label: 'Coding agents', url: 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json', about: 'The Agent Client Protocol registry.' },
  hive: { label: 'Hive’s own notes', url: 'https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/catalog/hive.json', about: 'Sign-in guides, key shapes and fixes published with Hive.' },
};

// ── Slim shapes kept in the database ──
export type CatModel = { id: string; name: string; ctx?: number; in?: number; out?: number; free: boolean; tools?: boolean; reasoning?: boolean; vision?: boolean; released?: string };
export type CatProvider = { id: string; name: string; api?: string; doc?: string; env: string[]; models: CatModel[] };
export type CatExtension = {
  name: string; title: string; description: string; version: string; repo?: string; website?: string; icon?: string; updatedAt?: string; oauth?: boolean;
  remotes: { type: string; url: string; headers: { name: string; secret: boolean; description?: string }[] }[];
  packages: { registryType: string; identifier: string; version: string; transport: string; env: { name: string; secret: boolean; required: boolean; description?: string }[] }[];
};
export type CatAgent = { id: string; name: string; version: string; description?: string; repository?: string };
export type HiveFeed = { providers?: Partial<ProviderDef>[]; notes?: Record<string, string> };

const get = async (hive: Hive, url: string) => {
  const r = await hive.fetch(url, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json() as Promise<any>;
};
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const https = (v: unknown) => { const s = str(v, 500); try { return s && new URL(s).protocol === 'https:' ? s : undefined; } catch { return undefined; } };

const FETCH: Record<CatalogId, (hive: Hive) => Promise<{ data: unknown; ids: string[] }>> = {
  async providers(hive) {
    const raw = await get(hive, SOURCES.providers.url) as Record<string, any>;
    const list: CatProvider[] = Object.values(raw).filter((p) => p && typeof p.id === 'string').slice(0, 1000).map((p) => ({
      id: str(p.id, 80)!, name: str(p.name, 120) ?? p.id, api: https(p.api), doc: https(p.doc), env: Array.isArray(p.env) ? p.env.filter((e: unknown) => typeof e === 'string').slice(0, 4) : [],
      models: Object.values(p.models ?? {}).filter((m: any) => m && typeof m.id === 'string' && (!m.modalities?.output || m.modalities.output.includes('text'))).slice(0, 600).map((m: any) => ({
        id: str(m.id, 200)!, name: str(m.name, 200) ?? m.id, ctx: typeof m.limit?.context === 'number' ? m.limit.context : undefined,
        in: typeof m.cost?.input === 'number' ? m.cost.input : undefined, out: typeof m.cost?.output === 'number' ? m.cost.output : undefined,
        free: m.cost?.input === 0 && m.cost?.output === 0, tools: !!m.tool_call || undefined, reasoning: !!m.reasoning || undefined,
        vision: Array.isArray(m.modalities?.input) && m.modalities.input.includes('image') || undefined, released: str(m.release_date, 20),
      })),
    }));
    return { data: list, ids: list.flatMap((p) => [p.id, ...p.models.map((m) => `${p.id}/${m.id}`)]) };
  },
  async 'free-models'(hive) {
    const raw = await get(hive, SOURCES['free-models'].url);
    const list = (Array.isArray(raw?.data) ? raw.data : []).filter((m: any) => typeof m?.id === 'string' && (m.id.endsWith(':free') || (m.pricing?.prompt === '0' && m.pricing?.completion === '0')))
      .slice(0, 1000).map((m: any) => ({ id: str(m.id, 200)!, name: str(m.name, 200) ?? m.id, ctx: typeof m.context_length === 'number' ? m.context_length : undefined }));
    return { data: list, ids: list.map((m: { id: string }) => m.id) };
  },
  async extensions(hive) {
    const out: CatExtension[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 80; page++) {
      const raw = await get(hive, `${SOURCES.extensions.url}?limit=100&version=latest${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      for (const it of Array.isArray(raw?.servers) ? raw.servers : []) {
        const s = it?.server; const meta = it?._meta?.['io.modelcontextprotocol.registry/official'];
        if (!s || typeof s.name !== 'string' || meta?.status === 'deleted' || meta?.status === 'deprecated') continue;
        const pub = Object.values(s._meta?.['io.modelcontextprotocol.registry/publisher-provided'] ?? {})[0] as any;
        out.push({
          name: str(s.name, 200)!, title: str(s.title, 200) ?? s.name.split('/').pop(), description: str(s.description, 400) ?? '', version: str(s.version, 60) ?? '0',
          repo: https(s.repository?.url), website: https(s.websiteUrl), icon: https(s.icons?.[0]?.src), updatedAt: str(meta?.updatedAt, 40), oauth: pub?.authentication?.type === 'oauth2' || undefined,
          remotes: (Array.isArray(s.remotes) ? s.remotes : []).filter((r: any) => https(r?.url) && /^(streamable-http|sse)$/.test(r?.type)).slice(0, 3).map((r: any) => ({
            type: r.type, url: r.url, headers: (Array.isArray(r.headers) ? r.headers : []).slice(0, 6).map((h: any) => ({ name: str(h?.name, 80) ?? 'Authorization', secret: !!h?.isSecret, description: str(h?.description, 200) })),
          })),
          packages: (Array.isArray(s.packages) ? s.packages : []).filter((p: any) => /^(npm|pypi|oci)$/.test(p?.registryType) && typeof p?.identifier === 'string').slice(0, 3).map((p: any) => ({
            registryType: p.registryType, identifier: str(p.identifier, 200)!, version: str(p.version, 60) ?? 'latest', transport: str(p.transport?.type, 30) ?? 'stdio',
            env: (Array.isArray(p.environmentVariables) ? p.environmentVariables : []).slice(0, 12).map((e: any) => ({ name: str(e?.name, 80) ?? '', secret: !!e?.isSecret, required: !!e?.isRequired, description: str(e?.description, 200) })).filter((e: { name: string }) => /^[A-Z_][A-Z0-9_]*$/i.test(e.name)),
          })),
        });
      }
      cursor = raw?.metadata?.nextCursor;
      if (!cursor) break;
    }
    // One entry per server (the registry can list old versions too).
    const seen = new Map<string, CatExtension>();
    for (const e of out) seen.set(e.name, e);
    const list = [...seen.values()].filter((e) => e.remotes.length || e.packages.length);
    return { data: list, ids: list.map((e) => e.name) };
  },
  async agents(hive) {
    const raw = await get(hive, SOURCES.agents.url);
    const list: CatAgent[] = (Array.isArray(raw?.agents) ? raw.agents : []).filter((a: any) => typeof a?.id === 'string').slice(0, 500)
      .map((a: any) => ({ id: str(a.id, 80)!, name: str(a.name, 120) ?? a.id, version: str(a.version, 60) ?? '', description: str(a.description, 400), repository: https(a.repository) }));
    return { data: list, ids: list.map((a) => a.id) };
  },
  async hive(hive) {
    const raw = await get(hive, SOURCES.hive.url) as HiveFeed;
    const feed: HiveFeed = { providers: Array.isArray(raw?.providers) ? raw.providers.slice(0, 200) : [], notes: typeof raw?.notes === 'object' && raw.notes ? raw.notes : {} };
    return { data: feed, ids: (feed.providers ?? []).map((p) => String(p.id)) };
  },
};

export function readCatalog<T>(hive: Hive, id: CatalogId): T | undefined {
  return hive.db.select().from(catalogs).where(eq(catalogs.id, id)).get()?.data as T | undefined;
}

/** Fetches one catalog. Keeps the old copy on failure; remembers what is new since the last copy. */
export async function syncCatalog(hive: Hive, id: CatalogId) {
  const db = hive.db;
  const before = db.select().from(catalogs).where(eq(catalogs.id, id)).get();
  try {
    const { data, ids } = await FETCH[id](hive);
    const old = new Set<string>();
    if (before?.data) for (const x of (await FETCH_IDS(id, before.data))) old.add(x);
    const added = before?.fetchedAt ? ids.filter((x) => !old.has(x)).slice(0, 500) : [];
    const row = { id, data, count: ids.length, added, fetchedAt: Date.now(), checkedAt: Date.now(), error: null };
    db.insert(catalogs).values(row).onConflictDoUpdate({ target: catalogs.id, set: row }).run();
  } catch (e) {
    const error = `${SOURCES[id].label}: ${e instanceof Error && !/fetch failed|aborted|timeout/i.test(e.message) ? e.message : 'couldn’t be reached'}`;
    db.insert(catalogs).values({ id, checkedAt: Date.now(), error }).onConflictDoUpdate({ target: catalogs.id, set: { checkedAt: Date.now(), error } }).run();
  }
  if (id === 'providers' || id === 'hive') applyCatalogs(hive);
  return catalogStatus(hive).find((c) => c.id === id)!;
}

/** Ids inside a stored copy, to tell what is new. */
async function FETCH_IDS(id: CatalogId, data: unknown): Promise<string[]> {
  if (id === 'providers') return (data as CatProvider[]).flatMap((p) => [p.id, ...p.models.map((m) => `${p.id}/${m.id}`)]);
  if (id === 'extensions') return (data as CatExtension[]).map((e) => e.name);
  if (id === 'hive') return ((data as HiveFeed).providers ?? []).map((p) => String(p.id));
  return (data as { id: string }[]).map((x) => x.id);
}

export async function syncAll(hive: Hive, opts: { onlyStale?: boolean } = {}) {
  const rows = new Map(hive.db.select({ id: catalogs.id, fetchedAt: catalogs.fetchedAt, checkedAt: catalogs.checkedAt }).from(catalogs).all().map((r) => [r.id, r]));
  for (const id of Object.keys(SOURCES) as CatalogId[]) {
    const r = rows.get(id);
    // Stale after a day; after a failure, wait an hour before trying again.
    if (opts.onlyStale && r && ((r.fetchedAt && Date.now() - r.fetchedAt < DAY) || Date.now() - r.checkedAt < 3600_000)) continue;
    await syncCatalog(hive, id);
  }
}

export function catalogStatus(hive: Hive) {
  const rows = new Map(hive.db.select({ id: catalogs.id, count: catalogs.count, added: catalogs.added, fetchedAt: catalogs.fetchedAt, checkedAt: catalogs.checkedAt, error: catalogs.error }).from(catalogs).all().map((r) => [r.id, r]));
  return (Object.keys(SOURCES) as CatalogId[]).map((id) => {
    const r = rows.get(id);
    return { id, ...SOURCES[id], count: r?.count ?? 0, added: r?.added?.length ?? 0, newest: (r?.added ?? []).slice(0, 12), fetchedAt: r?.fetchedAt ?? null, checkedAt: r?.checkedAt ?? null, error: r?.error ?? null, stale: !r?.fetchedAt || Date.now() - r.fetchedAt > 2 * DAY };
  });
}

// ── Providers from the catalogs ──
/** Built-in sources and their models.dev ids, so prices and new models line up. */
export const MODELS_DEV_ID: Record<string, string> = {
  groq: 'groq', gemini: 'google', cerebras: 'cerebras', nvidia: 'nvidia', kimi: 'moonshotai', zai: 'zai', alibaba: 'alibaba', minimax: 'minimax', openai: 'openai',
  anthropic: 'anthropic', mistral: 'mistral', xai: 'xai', deepseek: 'deepseek', together: 'togetherai', openrouter: 'openrouter',
};
const mono = (name: string) => { const w = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/); return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).replace(/^./, (c) => c.toUpperCase()); };

/** Turns the stored catalogs into extra sources: any OpenAI-compatible provider in models.dev, plus Hive's own feed. */
export function applyCatalogs(hive: Hive) {
  const md = readCatalog<CatProvider[]>(hive, 'providers') ?? [];
  const feed = readCatalog<HiveFeed>(hive, 'hive');
  const known = new Set(Object.values(MODELS_DEV_ID));
  const community: ProviderDef[] = md.filter((p) => p.api && !known.has(p.id) && p.models.length).map((p) => {
    const free = p.models.every((m) => m.free);
    return {
      id: `md-${p.id}`, name: p.name, mono: mono(p.name), group: 'community', cost: free ? 'free-tier' : 'pay-per-use', auth: 'api-key', baseUrl: p.api!.replace(/\/+$/, ''), check: 'models',
      fuel: free ? 'count' : 'spend', training: 'see-terms', keyUrl: p.doc, aka: p.env.map((e) => e.replace(/_API_KEY$|_KEY$/, '').toLowerCase()),
      note: `From the community catalog (models.dev): ${p.models.length} models${free ? ', listed as free (~)' : ''}. Hive hasn’t checked its terms.`,
    } satisfies ProviderDef;
  });
  setDynamicProviders(community, feed?.providers ?? []);
}

/** Models the catalog lists for a source, newest first, with prices per million tokens (US$, ~). */
export function catalogModels(hive: Hive, providerId: string) {
  const mdId = providerId.startsWith('md-') ? providerId.slice(3) : MODELS_DEV_ID[providerId];
  if (!mdId) return null;
  const row = hive.db.select({ data: catalogs.data, added: catalogs.added }).from(catalogs).where(eq(catalogs.id, 'providers')).get();
  const p = (row?.data as CatProvider[] | undefined)?.find((x) => x.id === mdId);
  if (!p) return null;
  const fresh = new Set((row?.added ?? []).filter((a) => a.startsWith(`${mdId}/`)).map((a) => a.slice(mdId.length + 1)));
  return p.models.map((m) => ({ ...m, new: fresh.has(m.id) || undefined })).sort((a, b) => (b.released ?? '').localeCompare(a.released ?? ''));
}
