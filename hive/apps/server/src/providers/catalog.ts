/**
 * Every source Hive knows how to use. Base URLs were checked on 14 Dec 2026 (each answered at its /models path).
 * Terms, costs and privacy facts live in the terms cards (hive/terms/*.json), which carry their own check dates.
 */
export type Cost = 'subscription' | 'free-tier' | 'trial' | 'credits' | 'pay-per-use';
export type Group = 'membership' | 'openrouter' | 'free' | 'coding-plan' | 'paid' | 'custom' | 'search' | 'community';
/** yes = the provider may use prompts to improve its products; no = it says it doesn't by default; varies = depends on the model or setting; see-terms = not checked yet. */
export type Training = 'yes' | 'no' | 'varies' | 'see-terms';

export type ProviderDef = {
  id: string; name: string; mono: string; group: Group; cost: Cost;
  auth: 'bridge' | 'api-key' | 'oauth';
  baseUrl?: string;
  /** How Hive checks a key: list models, OpenRouter's key endpoint, or Anthropic's models endpoint. */
  check?: 'models' | 'openrouter' | 'anthropic' | 'search';
  /** How Fuel is read: exact from an API, from response headers, counted by Hive, spend against a cap, or from the Bridge. */
  fuel: 'openrouter' | 'groq-headers' | 'count' | 'spend' | 'bridge';
  training: Training;
  keyUrl?: string;
  note?: string;
  /** Other names people search for, e.g. grok for xAI. */
  aka?: string[];
  /** What this provider's keys look like (a regex), so a pasted key finds its provider. */
  keyShape?: string;
};

const P = (d: ProviderDef) => d;
export const CATALOG: ProviderDef[] = [
  // Memberships: logins stay on your own machine; the Bridge (phase 4) runs each vendor's own agent.
  P({ id: 'claude', name: 'Claude', mono: 'Cl', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms', note: 'Pro, Max or Team. Claude Code on your machine, signed in by you.', aka: ['anthropic', 'claude code'] }),
  P({ id: 'codex', name: 'ChatGPT · Codex', mono: 'Cx', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms', note: 'Plus, Pro or Business. Codex shares the ChatGPT allowance.', aka: ['openai', 'gpt', 'chatgpt'] }),
  P({ id: 'copilot', name: 'GitHub Copilot', mono: 'Co', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms', note: 'Pro, Pro+ or Business. Copilot CLI in ACP mode.', aka: ['github', 'microsoft'] }),
  P({ id: 'antigravity', name: 'Google AI · Antigravity', mono: 'Ag', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms', note: 'Google AI Pro or Ultra.', aka: ['gemini', 'google'] }),
  P({ id: 'cursor', name: 'Cursor', mono: 'Cu', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms' }),
  P({ id: 'acp-other', name: 'Another ACP agent', mono: 'Ac', group: 'membership', cost: 'subscription', auth: 'bridge', fuel: 'bridge', training: 'see-terms', note: 'Any agent in the ACP registry: Devin, Amp, Junie, Kimi, GLM, Qwen and more.' }),

  P({ id: 'openrouter', name: 'OpenRouter', mono: 'OR', group: 'openrouter', cost: 'credits', auth: 'oauth', baseUrl: 'https://openrouter.ai/api/v1', check: 'openrouter', fuel: 'openrouter', training: 'varies', keyUrl: 'https://openrouter.ai/settings/keys', note: 'Free models cost nothing (daily request cap). Paid models use your credits and stay off until you allow them.', aka: ['free models', 'llama', 'deepseek', 'qwen'], keyShape: '^sk-or-' }),

  P({ id: 'groq', name: 'Groq', mono: 'Gq', group: 'free', cost: 'free-tier', auth: 'api-key', baseUrl: 'https://api.groq.com/openai/v1', check: 'models', fuel: 'groq-headers', training: 'see-terms', keyUrl: 'https://console.groq.com/keys', aka: ['llama', 'fast'], keyShape: '^gsk_' }),
  P({ id: 'gemini', name: 'Gemini (AI Studio)', mono: 'Gm', group: 'free', cost: 'free-tier', auth: 'api-key', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', check: 'models', fuel: 'count', training: 'yes', keyUrl: 'https://aistudio.google.com/apikey', note: 'No quota API exists, so Hive counts requests (~).', aka: ['google', 'bard', 'ai studio'], keyShape: '^AIza' }),
  P({ id: 'cerebras', name: 'Cerebras', mono: 'Cb', group: 'free', cost: 'trial', auth: 'api-key', baseUrl: 'https://api.cerebras.ai/v1', check: 'models', fuel: 'count', training: 'see-terms', keyUrl: 'https://cloud.cerebras.ai', note: 'Free trial credits, then pay as you go.', aka: ['llama', 'fast'], keyShape: '^csk-' }),
  P({ id: 'nvidia', name: 'NVIDIA Build', mono: 'Nv', group: 'free', cost: 'free-tier', auth: 'api-key', baseUrl: 'https://integrate.api.nvidia.com/v1', check: 'models', fuel: 'count', training: 'see-terms', keyUrl: 'https://build.nvidia.com', aka: ['nim', 'llama'], keyShape: '^nvapi-' }),

  P({ id: 'kimi', name: 'Kimi (Moonshot)', mono: 'Ki', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://api.moonshot.ai/v1', check: 'models', fuel: 'count', training: 'see-terms', note: 'Some coding plans only allow their own tools: check the terms card.', aka: ['moonshot', 'k2'] }),
  P({ id: 'zai', name: 'Z.ai GLM Coding Plan', mono: 'GL', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://api.z.ai/api/coding/paas/v4', check: 'models', fuel: 'count', training: 'see-terms', note: 'Some coding plans only allow their own tools: check the terms card.', aka: ['glm', 'zhipu'], keyShape: '^[0-9a-f]{32}\\.[A-Za-z0-9]{16}$' }),
  P({ id: 'minimax', name: 'MiniMax', mono: 'Mm', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://api.minimax.io/v1', check: 'models', fuel: 'count', training: 'see-terms', aka: ['abab'] }),
  P({ id: 'alibaba', name: 'Alibaba Model Studio', mono: 'Al', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', check: 'models', fuel: 'count', training: 'see-terms', aka: ['qwen', 'dashscope', 'tongyi'] }),
  P({ id: 'ollama', name: 'Ollama Cloud', mono: 'Ol', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://ollama.com/v1', check: 'models', fuel: 'count', training: 'see-terms', aka: ['local', 'llama'] }),
  P({ id: 'opencode-go', name: 'OpenCode Go', mono: 'OC', group: 'coding-plan', cost: 'subscription', auth: 'api-key', baseUrl: 'https://opencode.ai/zen/go/v1', check: 'models', fuel: 'count', training: 'see-terms' }),

  // Web search: lets Scout look things up and cite sources. Not chat models.
  P({ id: 'tavily', name: 'Tavily', mono: 'Tv', group: 'search', cost: 'free-tier', auth: 'api-key', baseUrl: 'https://api.tavily.com', check: 'search', fuel: 'count', training: 'see-terms', keyUrl: 'https://app.tavily.com', note: 'Web search with page extracts. Free monthly allowance.', aka: ['search', 'web'], keyShape: '^tvly-' }),
  P({ id: 'brave', name: 'Brave Search API', mono: 'Br', group: 'search', cost: 'free-tier', auth: 'api-key', baseUrl: 'https://api.search.brave.com/res/v1', check: 'search', fuel: 'count', training: 'see-terms', keyUrl: 'https://api-dashboard.search.brave.com', note: 'Independent web index. Free monthly allowance.', aka: ['search', 'web'], keyShape: '^BSA' }),

  // Paid APIs cost money per request. Hive keeps them off until the owner allows paid sources and you set a cap.
  P({ id: 'openai', name: 'OpenAI API', mono: 'OA', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.openai.com/v1', check: 'models', fuel: 'spend', training: 'see-terms', keyUrl: 'https://platform.openai.com/api-keys', aka: ['gpt', 'chatgpt', 'o3', 'o4'], keyShape: '^sk-(?!or-|ant-)[A-Za-z0-9_-]{20,}' }),
  P({ id: 'anthropic', name: 'Anthropic API', mono: 'An', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.anthropic.com/v1', check: 'anthropic', fuel: 'spend', training: 'see-terms', keyUrl: 'https://console.anthropic.com/settings/keys', note: 'An API key, not your Claude plan. Your plan connects through the Bridge.', aka: ['claude'], keyShape: '^sk-ant-api' }),
  P({ id: 'mistral', name: 'Mistral', mono: 'Mi', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.mistral.ai/v1', check: 'models', fuel: 'spend', training: 'see-terms', aka: ['codestral', 'le chat'] }),
  P({ id: 'xai', name: 'xAI · Grok', mono: 'xA', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.x.ai/v1', check: 'models', fuel: 'spend', training: 'see-terms', keyUrl: 'https://console.x.ai', aka: ['grok', 'x.ai', 'twitter'], note: 'Grok models. A key only works once your xAI team has credits (bought, or a free credit programme).', keyShape: '^xai-' }),
  P({ id: 'deepseek', name: 'DeepSeek', mono: 'DS', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.deepseek.com', check: 'models', fuel: 'spend', training: 'see-terms', aka: ['r1', 'v3'] }),
  P({ id: 'together', name: 'Together AI', mono: 'To', group: 'paid', cost: 'pay-per-use', auth: 'api-key', baseUrl: 'https://api.together.xyz/v1', check: 'models', fuel: 'spend', training: 'see-terms', aka: ['llama', 'open models'], keyShape: '^tgp_v1_' }),
  P({ id: 'custom', name: 'Other OpenAI-compatible', mono: '··', group: 'custom', cost: 'pay-per-use', auth: 'api-key', check: 'models', fuel: 'spend', training: 'see-terms', note: 'Any server with an OpenAI-style /chat/completions. Counted as paid unless the owner says otherwise.', aka: ['vllm', 'lm studio', 'openai compatible'] }),
];

/** Providers whose key shape matches. A key is never tried on a provider it doesn't look like (that would hand it to a stranger). */
export const guessProviders = (secret: string) => allProviders().filter((p) => p.keyShape && new RegExp(p.keyShape).test(secret.trim()));

// Sources added at run time from the living catalogs (models.dev and Hive's own feed), and fixes from the feed.
let DYNAMIC: ProviderDef[] = [];
let OVERRIDES = new Map<string, Partial<ProviderDef>>();
const httpsOk = (u?: string) => { try { return !!u && new URL(u).protocol === 'https:'; } catch { return false; } };
const GROUPS: Group[] = ['free', 'coding-plan', 'paid', 'search', 'community'];
/** Called after a catalog sync. Feed entries may fix names, notes, key pages and key shapes of built-in sources,
 *  and add new API-key sources; they can never change where a built-in source's key is sent. */
export function setDynamicProviders(community: ProviderDef[], feed: Partial<ProviderDef>[]) {
  OVERRIDES = new Map();
  const added: ProviderDef[] = [];
  for (const f of feed) {
    if (typeof f?.id !== 'string') continue;
    const safe: Partial<ProviderDef> = {};
    if (typeof f.name === 'string') safe.name = f.name.slice(0, 80);
    if (typeof f.note === 'string') safe.note = f.note.slice(0, 400);
    if (httpsOk(f.keyUrl)) safe.keyUrl = f.keyUrl;
    if (Array.isArray(f.aka)) safe.aka = f.aka.filter((a) => typeof a === 'string').slice(0, 12);
    if (typeof f.keyShape === 'string') { try { new RegExp(f.keyShape); safe.keyShape = f.keyShape.slice(0, 120); } catch { /* skip a broken shape */ } }
    if (CATALOG.some((p) => p.id === f.id)) { OVERRIDES.set(f.id, safe); continue; }
    if (httpsOk(f.baseUrl) && f.name && GROUPS.includes(f.group as Group) && /^[a-z0-9-]{2,40}$/.test(f.id)) {
      const cost = (['free-tier', 'trial', 'subscription', 'pay-per-use'] as Cost[]).includes(f.cost as Cost) ? f.cost as Cost : 'pay-per-use';
      added.push({ mono: f.id.slice(0, 2), training: 'see-terms', ...safe, id: f.id, name: safe.name!, group: f.group as Group, cost, auth: 'api-key', baseUrl: f.baseUrl!.replace(/\/+$/, ''), check: 'models', fuel: cost === 'pay-per-use' ? 'spend' : 'count' });
    }
  }
  const taken = new Set([...CATALOG, ...added].map((p) => p.id));
  DYNAMIC = [...added, ...community.filter((p) => !taken.has(p.id))];
}
/** Every source: built-in (with feed fixes), then from the catalogs. */
export const allProviders = (): ProviderDef[] => [...CATALOG.map((p) => (OVERRIDES.has(p.id) ? { ...p, ...OVERRIDES.get(p.id) } : p)), ...DYNAMIC];
export const provider = (id: string) => { const b = CATALOG.find((p) => p.id === id); return b ? (OVERRIDES.has(id) ? { ...b, ...OVERRIDES.get(id) } : b) : DYNAMIC.find((p) => p.id === id); };
/** Sources that can cost money beyond a subscription. */
export const costsMoney = (p: ProviderDef) => p.cost === 'pay-per-use';
/** Free tiers may train on prompts; private projects block them (§8, F8). */
export const isFreeTier = (p: ProviderDef) => p.cost === 'free-tier' || p.cost === 'trial';
