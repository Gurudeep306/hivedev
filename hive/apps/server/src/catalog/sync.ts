// Living catalogs: what Hive knows about AI providers, models, agents and extensions comes from public registries,
// refreshed every day, so new providers, models and extensions show up without a new Hive release.
// If a registry can't be reached, the last copy stays (or, on a brand-new Hive, the built-in list).
import { eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { catalogs } from '../db/schema.js';
import { setDynamicProviders, type ProviderDef } from '../providers/catalog.js';

export type CatalogId = 'providers' | 'free-models' | 'extensions' | 'agents' | 'hive' | 'skills' | 'plugins' | 'or-models' | 'arena' | 'hf' | 'rates';
export const DAY = 864e5;
const T = 30_000;
const UA = 'hive-server (catalog sync)';

export const SOURCES: Record<CatalogId, { label: string; url: string; about: string }> = {
  providers: { label: 'AI providers and models', url: 'https://models.dev/api.json', about: 'models.dev, an open-source community catalog of providers, models, prices and context sizes.' },
  'free-models': { label: 'Free models on OpenRouter', url: 'https://openrouter.ai/api/v1/models', about: 'OpenRouter’s public model list; models priced at 0 are free.' },
  extensions: { label: 'Extensions (MCP servers)', url: 'https://registry.modelcontextprotocol.io/v0.1/servers', about: 'The official MCP Registry.' },
  agents: { label: 'Coding agents', url: 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json', about: 'The Agent Client Protocol registry.' },
  hive: { label: 'Hive’s own notes', url: 'https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/catalog/hive.json', about: 'Sign-in guides, key shapes and fixes published with Hive.' },
  // After `hive`: its feed can add more skill repositories.
  skills: { label: 'Skills', url: 'https://github.com/anthropics/skills', about: 'Agent Skills (a folder with a SKILL.md, the open agentskills.io format) from open-source GitHub repositories.' },
  // For the Models page: every model with prices, public scores and popularity, and the rupee rate.
  'or-models': { label: 'All models on OpenRouter', url: 'https://openrouter.ai/api/v1/models', about: 'OpenRouter’s public model list, with prices, context sizes and Artificial Analysis scores.' },
  arena: { label: 'LMArena scores', url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset', about: 'The LMArena leaderboard (people voting between two answers), published daily on Hugging Face (CC BY 4.0).' },
  hf: { label: 'Hugging Face downloads', url: 'https://huggingface.co/api/models?pipeline_tag=text-generation&sort=downloads&direction=-1&limit=1000', about: 'The 1,000 most-downloaded open text models on Hugging Face.' },
  rates: { label: 'Rupee rate', url: 'https://open.er-api.com/v6/latest/USD', about: 'A free daily US dollar to rupee rate (ExchangeRate-API), for prices in ₹.' },
  plugins: { label: 'Plugins', url: 'https://github.com/anthropics/claude-plugins-official', about: 'Open plugin marketplaces (.claude-plugin/marketplace.json): bundles of tools, skills and commands.' },
};
/** Plugin marketplaces read daily (owner/name, public). Hive’s own feed can add more. */
export const PLUGIN_MARKETS = ['anthropics/claude-plugins-official'];
/** Repositories skills are read from. Hive’s own feed can add more (owner/name, public). */
export const SKILL_REPOS = ['anthropics/skills'];
/** “New” means first seen within this many days. */
export const NEW_DAYS = 14;

// ── Slim shapes kept in the database ──
export type CatModel = { id: string; name: string; ctx?: number; in?: number; out?: number; free: boolean; tools?: boolean; reasoning?: boolean; vision?: boolean; released?: string };
export type CatProvider = { id: string; name: string; api?: string; doc?: string; env: string[]; models: CatModel[] };
export type CatExtension = {
  name: string; title: string; description: string; version: string; repo?: string; website?: string; icon?: string; updatedAt?: string; oauth?: boolean;
  remotes: { type: string; url: string; headers: { name: string; secret: boolean; description?: string }[] }[];
  packages: { registryType: string; identifier: string; version: string; transport: string; env: { name: string; secret: boolean; required: boolean; description?: string }[] }[];
};
/** A plugin from an open marketplace. `src` is where its files live on GitHub, when Hive can open it. */
export type CatPlugin = {
  id: string; name: string; description: string; category?: string; author?: string; homepage?: string; market: string;
  src?: { repo: string; path: string; ref: string }; inlineMcp?: boolean; lsp?: boolean;
};
export type CatAgent = { id: string; name: string; version: string; description?: string; repository?: string };
export type HiveFeed = { providers?: Partial<ProviderDef>[]; notes?: Record<string, string>; skillRepos?: string[]; pluginMarkets?: string[] };
/** One model on OpenRouter, slimmed. Prices are US$ per million tokens. `aa` is the Artificial Analysis intelligence index. */
export type OrModel = { id: string; name: string; hf?: string; open?: boolean; ctx?: number; in?: number; out?: number; free: boolean; vision?: boolean; tools?: boolean; reasoning?: boolean; created?: string; expires?: string; aa?: number };
/** LMArena: per category, every model's rating and rank. */
export type ArenaRow = { name: string; org?: string; license?: string; rating: number; rank: number };
export type Arena = { date?: string; cats: Partial<Record<ArenaCat, ArenaRow[]>> };
export const ARENA_CATS = { overall: ['text', 'overall'], coding: ['text', 'coding'], math: ['text', 'math'], hard: ['text', 'hard_prompts'], writing: ['text', 'creative_writing'], webdev: ['webdev', 'overall'], vision: ['vision', 'overall'] } as const;
export type ArenaCat = keyof typeof ARENA_CATS;
export type HfModel = { id: string; downloads: number; likes: number };
/** A skill: a folder with a SKILL.md. Its tools list is only ever a request, never a grant. */
export type CatSkill = { id: string; name: string; description: string; repo: string; path: string; url: string; license?: string; compatibility?: string; allowedTools?: string[] };

const get = async (hive: Hive, url: string) => {
  const r = await hive.fetch(url, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json() as Promise<any>;
};
const getText = async (hive: Hive, url: string, max = 64_000) => {
  const r = await hive.fetch(url, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return (await r.text()).slice(0, max);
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
  async 'or-models'(hive) {
    const raw = await get(hive, SOURCES['or-models'].url);
    const per = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 1000) / 1000 : undefined; };
    const list: OrModel[] = (Array.isArray(raw?.data) ? raw.data : []).filter((m: any) => typeof m?.id === 'string' && (m.architecture?.output_modalities ?? ['text']).includes('text') && !/:batch$/.test(m.id))
      .slice(0, 2000).map((m: any) => {
        const ins: string[] = Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities : [];
        const params: string[] = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
        const aa = m.benchmarks?.artificial_analysis?.intelligence_index;
        const i = per(m.pricing?.prompt), o = per(m.pricing?.completion);
        return {
          id: str(m.id, 200)!, name: str(m.name, 200) ?? m.id, hf: str(m.hugging_face_id, 200) || undefined, open: m.is_open_weight === true || undefined,
          ctx: typeof m.context_length === 'number' ? m.context_length : undefined, in: i, out: o, free: m.id.endsWith(':free') || (i === 0 && o === 0),
          vision: ins.includes('image') || undefined, tools: params.includes('tools') || undefined, reasoning: params.includes('reasoning') || undefined,
          created: typeof m.created === 'number' ? new Date(m.created * 1000).toISOString().slice(0, 10) : undefined,
          expires: str(m.expiration_date, 30) || undefined, aa: typeof aa === 'number' && aa >= 0 && aa <= 100 ? aa : undefined,
        };
      });
    return { data: list, ids: list.map((m) => m.id) };
  },
  async arena(hive) {
    const out: Arena = { cats: {} };
    const ok: string[] = [];
    for (const [cat, [config, category]] of Object.entries(ARENA_CATS) as [ArenaCat, readonly [string, string]][]) {
      const rows: ArenaRow[] = [];
      try {
        for (let offset = 0; offset < 1000; offset += 100) {
          const q = new URLSearchParams({ dataset: 'lmarena-ai/leaderboard-dataset', config, split: 'latest', where: `"category"='${category}'`, offset: String(offset), length: '100' });
          const raw = await get(hive, `https://datasets-server.huggingface.co/filter?${q}`);
          const page = Array.isArray(raw?.rows) ? raw.rows : [];
          for (const { row: r } of page) {
            if (typeof r?.model_name !== 'string' || typeof r.rating !== 'number') continue;
            rows.push({ name: str(r.model_name, 200)!, org: str(r.organization, 80), license: str(r.license, 80), rating: Math.round(r.rating * 10) / 10, rank: Number(r.rank) || 0 });
            out.date ??= str(r.leaderboard_publish_date, 20);
          }
          if (page.length < 100 || offset + 100 >= (raw?.num_rows_total ?? 0)) break;
        }
      } catch { continue; }
      if (rows.length) { out.cats[cat] = rows.sort((a, b) => b.rating - a.rating); ok.push(cat); }
    }
    if (!ok.length) throw new Error('couldn’t read the leaderboard');
    return { data: out, ids: (out.cats.overall ?? []).map((r) => r.name) };
  },
  async hf(hive) {
    const raw = await get(hive, SOURCES.hf.url);
    const list: HfModel[] = (Array.isArray(raw) ? raw : []).filter((m: any) => typeof m?.id === 'string').slice(0, 1000)
      .map((m: any) => ({ id: str(m.id, 200)!, downloads: Number(m.downloads) || 0, likes: Number(m.likes) || 0 }));
    return { data: list, ids: list.map((m) => m.id) };
  },
  async rates(hive) {
    const raw = await get(hive, SOURCES.rates.url);
    const inr = Number(raw?.rates?.INR);
    if (!Number.isFinite(inr) || inr < 10 || inr > 1000) throw new Error('no rupee rate');
    return { data: { inr, at: str(raw?.time_last_update_utc, 60) }, ids: ['INR'] };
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
    const feed: HiveFeed = {
      providers: Array.isArray(raw?.providers) ? raw.providers.slice(0, 200) : [], notes: typeof raw?.notes === 'object' && raw.notes ? raw.notes : {},
      skillRepos: Array.isArray(raw?.skillRepos) ? raw.skillRepos.filter((r): r is string => typeof r === 'string' && REPO.test(r)).slice(0, 10) : [],
      pluginMarkets: Array.isArray(raw?.pluginMarkets) ? raw.pluginMarkets.filter((r): r is string => typeof r === 'string' && REPO.test(r)).slice(0, 5) : [],
    };
    return { data: feed, ids: (feed.providers ?? []).map((p) => String(p.id)) };
  },
  async skills(hive) {
    const repos = [...new Set([...SKILL_REPOS, ...(readCatalog<HiveFeed>(hive, 'hive')?.skillRepos ?? [])])];
    const list: CatSkill[] = [];
    const failed: string[] = [];
    for (const repo of repos) {
      try {
        const tree = await get(hive, `https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`);
        const paths = (Array.isArray(tree?.tree) ? tree.tree : []).filter((x: any) => x?.type === 'blob' && typeof x.path === 'string' && /(^|\/)SKILL\.md$/.test(x.path) && x.path.includes('/'))
          .map((x: any) => x.path as string).slice(0, 80);
        // A few at a time: raw files are not rate-limited like the API, but stay polite.
        for (let i = 0; i < paths.length && list.length < 300; i += 8) {
          const got = await Promise.all(paths.slice(i, i + 8).map(async (path: string) => {
            try { return parseSkill(repo, path, await getText(hive, `https://raw.githubusercontent.com/${repo}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`)); } catch { return null; }
          }));
          for (const s of got) if (s && !list.some((x) => x.id === s.id)) list.push(s);
        }
      } catch { failed.push(repo); }
    }
    if (failed.length === repos.length) throw new Error(`couldn’t read ${failed.join(', ')}`);
    return { data: list, ids: list.map((s) => s.id) };
  },
  async plugins(hive) {
    const markets = [...new Set([...PLUGIN_MARKETS, ...(readCatalog<HiveFeed>(hive, 'hive')?.pluginMarkets ?? [])])];
    const list: CatPlugin[] = [];
    const failed: string[] = [];
    for (const market of markets) {
      try {
        const raw = JSON.parse(await getText(hive, `https://raw.githubusercontent.com/${market}/HEAD/.claude-plugin/marketplace.json`, 2_000_000));
        for (const p of (Array.isArray(raw?.plugins) ? raw.plugins : []).slice(0, 600)) {
          if (!p || typeof p.name !== 'string' || !/^[\w.@-]{1,80}$/.test(p.name)) continue;
          const id = `${market}/${p.name}`;
          if (list.some((x) => x.id === id)) continue;
          list.push({
            id, name: p.name, description: str(p.description, 600) ?? '', category: str(p.category, 40), author: str(p.author?.name, 80), homepage: https(p.homepage), market,
            src: pluginSource(market, p.source), inlineMcp: !!p.mcpServers || undefined, lsp: !!p.lspServers || undefined,
          });
        }
      } catch { failed.push(market); }
    }
    if (failed.length === markets.length) throw new Error(`couldn’t read ${failed.join(', ')}`);
    return { data: list, ids: list.map((p) => p.id) };
  },
};

/** Where a plugin's files are on GitHub: a folder of the marketplace, a folder of another repo, or a repo's root. */
export function pluginSource(market: string, src: unknown): CatPlugin['src'] {
  const clean = (p: string) => p.replace(/^\.\//, '').replace(/\/+$/, '');
  const gh = (u: unknown) => { const m = typeof u === 'string' ? /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(u) : null; return m?.[1]; };
  const safe = (p: string) => !p.split('/').some((x) => x === '..') && p.length < 200;
  if (typeof src === 'string') return src.startsWith('./') && safe(clean(src)) ? { repo: market, path: clean(src), ref: 'HEAD' } : undefined;
  const s = src as { source?: string; url?: string; repo?: string; path?: string; ref?: string } | null;
  if (!s) return undefined;
  const ref = typeof s.ref === 'string' && /^[\w./-]{1,80}$/.test(s.ref) ? s.ref : 'HEAD';
  if (s.source === 'github' && typeof s.repo === 'string' && REPO.test(s.repo)) return { repo: s.repo, path: '', ref };
  const repo = gh(s.url);
  if (!repo) return undefined;
  if (s.source === 'git-subdir' && typeof s.path === 'string' && safe(clean(s.path))) return { repo, path: clean(s.path), ref };
  if (s.source === 'url') return { repo, path: '', ref };
  return undefined;
}

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Reads the small YAML block at the top of a SKILL.md: plain, quoted, folded (`>`/`|`) values and simple lists. */
export function frontmatter(text: string): Record<string, string | string[]> {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text);
  if (!m) return {};
  const out: Record<string, string | string[]> = {};
  const lines = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]!);
    if (!kv) continue;
    const key = kv[1]!; let v = kv[2]!.trim();
    const block: string[] = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || lines[i + 1] === '')) block.push(lines[++i]!);
    if (/^[>|][+-]?$/.test(v)) { out[key] = v.startsWith('>') ? block.map((l) => l.trim()).join(' ').replace(/\s+/g, ' ').trim() : block.map((l) => l.trim()).join('\n').trim(); continue; }
    if (!v && block.length && block.every((l) => !l.trim() || /^\s*-\s/.test(l))) { out[key] = block.filter((l) => l.trim()).map((l) => unquote(l.replace(/^\s*-\s*/, ''))); continue; }
    if (!v && block.length) continue; // a nested map (metadata): not needed
    if (/^\[.*\]$/.test(v)) { out[key] = v.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean); continue; }
    if (block.length && !/^["']/.test(v)) v = [v, ...block.map((l) => l.trim())].join(' ').trim(); // a plain value that wraps
    out[key] = unquote(v);
  }
  return out;
}
const unquote = (v: string) => (/^"(.*)"$/s.test(v) ? v.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n') : /^'(.*)'$/s.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v);

/** One SKILL.md, checked against the agentskills.io rules: a lowercase name that matches its folder and a description. */
export function parseSkill(repo: string, path: string, text: string): CatSkill | null {
  const fm = frontmatter(text);
  const folder = path.split('/').slice(-2, -1)[0] ?? '';
  const name = typeof fm.name === 'string' ? fm.name.trim() : '';
  const description = typeof fm.description === 'string' ? fm.description.trim() : '';
  if (!SKILL_NAME.test(name) || name.length > 64 || name !== folder || !description || description.length > 1024) return null;
  const tools = fm['allowed-tools'];
  const allowedTools = (Array.isArray(tools) ? tools : typeof tools === 'string' ? tools.split(/[\s,]+/) : []).map((t) => t.slice(0, 80)).filter(Boolean).slice(0, 20);
  return {
    id: `${repo}/${name}`, name, description, repo, path: path.slice(0, 300), url: `https://github.com/${repo}/tree/HEAD/${path.split('/').slice(0, -1).join('/')}`,
    license: typeof fm.license === 'string' ? fm.license.slice(0, 200) : undefined, compatibility: typeof fm.compatibility === 'string' ? fm.compatibility.slice(0, 500) : undefined,
    allowedTools: allowedTools.length ? allowedTools : undefined,
  };
}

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
    // First-seen times: everything on the very first fetch counts as “always there” (0).
    const now = Date.now();
    const prev = before?.seen ?? (before?.fetchedAt ? Object.fromEntries([...old].map((x) => [x, 0])) : null);
    const seen: Record<string, number> = {};
    for (const x of ids) seen[x] = prev ? (prev[x] ?? now) : 0;
    const row = { id, data, count: ids.length, added, seen, fetchedAt: now, checkedAt: now, error: null };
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
  if (id === 'skills') return (data as CatSkill[]).map((x) => x.id);
  if (id === 'plugins') return (data as CatPlugin[]).map((x) => x.id);
  if (id === 'arena') return ((data as Arena).cats?.overall ?? []).map((r) => r.name);
  if (id === 'rates') return ['INR'];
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

/** Ids first seen in the last `days` days, newest first. */
export function recent(hive: Hive, id: CatalogId, days = NEW_DAYS, now = Date.now()) {
  const seen = hive.db.select({ seen: catalogs.seen }).from(catalogs).where(eq(catalogs.id, id)).get()?.seen ?? {};
  return Object.entries(seen).filter(([, at]) => at > 0 && now - at < days * DAY).sort((a, b) => b[1] - a[1]).map(([x, at]) => ({ id: x, at }));
}

export function catalogStatus(hive: Hive) {
  const rows = new Map(hive.db.select({ id: catalogs.id, count: catalogs.count, added: catalogs.added, fetchedAt: catalogs.fetchedAt, checkedAt: catalogs.checkedAt, error: catalogs.error }).from(catalogs).all().map((r) => [r.id, r]));
  return (Object.keys(SOURCES) as CatalogId[]).map((id) => {
    const r = rows.get(id);
    const fresh = recent(hive, id);
    return {
      id, ...SOURCES[id], count: r?.count ?? 0, added: r?.added?.length ?? 0, fresh: fresh.length, newest: fresh.slice(0, 12).map((x) => x.id),
      fetchedAt: r?.fetchedAt ?? null, checkedAt: r?.checkedAt ?? null, error: r?.error ?? null, stale: !r?.fetchedAt || Date.now() - r.fetchedAt > 2 * DAY,
    };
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
  const p = readCatalog<CatProvider[]>(hive, 'providers')?.find((x) => x.id === mdId);
  if (!p) return null;
  const fresh = new Set(recent(hive, 'providers').map((x) => x.id).filter((a) => a.startsWith(`${mdId}/`)).map((a) => a.slice(mdId.length + 1)));
  return p.models.map((m) => ({ ...m, new: fresh.has(m.id) || undefined })).sort((a, b) => (b.released ?? '').localeCompare(a.released ?? ''));
}

/** Model ids of a source first seen lately, for a “New” mark wherever models are listed. */
export function newModels(hive: Hive, providerId: string): Set<string> {
  const out = new Set<string>();
  if (providerId === 'openrouter') for (const x of recent(hive, 'free-models')) out.add(x.id);
  const mdId = providerId.startsWith('md-') ? providerId.slice(3) : MODELS_DEV_ID[providerId];
  if (mdId) for (const x of recent(hive, 'providers')) if (x.id.startsWith(`${mdId}/`)) out.add(x.id.slice(mdId.length + 1));
  return out;
}
