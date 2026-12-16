import type { Hive } from '../app.js';
import type { ProviderDef } from './catalog.js';

const TIMEOUT = 20_000;
export type Target = { def: ProviderDef; secret: string; baseUrl: string };
export type CheckResult = { ok: true } | { ok: false; reason: 'rejected' | 'unreachable'; status?: number; detail: string };
export type Model = { id: string; free: boolean; context?: number };
export type ChatResult = {
  ok: boolean; status: number; text: string; thinking?: string; model: string; tokensIn: number; tokensOut: number; tokensCached: number;
  costUsd: number | null; headers: Headers; latencyMs: number; error?: string;
};

export const baseOf = (def: ProviderDef, custom?: string | null) => (custom ?? def.baseUrl ?? '').replace(/\/+$/, '');
const auth = (t: Target): Record<string, string> => t.def.check === 'anthropic'
  ? { 'x-api-key': t.secret, 'anthropic-version': '2023-06-01' }
  : { Authorization: `Bearer ${t.secret}` };

async function call(hive: Hive, url: string, init: RequestInit) {
  return hive.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'hive-server', ...(init.headers as Record<string, string>) } });
}

/** Checks a key without spending anything: list models, or OpenRouter's key endpoint. */
export async function checkKey(hive: Hive, t: Target): Promise<CheckResult> {
  if (t.def.check === 'search') return (await import('../chat/search.js')).checkSearchKey(hive, t);
  const url = t.def.check === 'openrouter' ? `${t.baseUrl}/key` : `${t.baseUrl}/models`;
  try {
    const r = await call(hive, url, { headers: auth(t) });
    if (r.ok) return { ok: true };
    const said = providerSaid(await r.text().catch(() => ''), t.secret);
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /key|auth|token|credential|permission/i.test(said)))
      return { ok: false, reason: 'rejected', status: r.status, detail: `${t.def.name} rejected the key${said ? `: “${said}”` : '.'}` };
    if (r.status === 402 || /credit|billing|balance|quota|payment/i.test(said))
      return { ok: false, reason: 'rejected', status: r.status, detail: `${t.def.name} accepted the key but the account can’t be used yet${said ? `: “${said}”` : ' (no credits).'}` };
    return { ok: false, reason: 'unreachable', status: r.status, detail: `${t.def.name} answered ${r.status}${said ? `: “${said}”` : ''}. Try again later.` };
  } catch (e) {
    return { ok: false, reason: 'unreachable', detail: `Couldn’t reach ${t.def.name} (${(e as Error).name === 'TimeoutError' ? 'timed out' : 'network error'}).` };
  }
}

/** The provider's own error message, short, with any echo of the key removed. */
export function providerSaid(body: string, secret: string) {
  let msg = body;
  try { const j = JSON.parse(body); msg = j?.error?.message ?? j?.error ?? j?.message ?? j?.detail ?? j?.code ?? ''; if (typeof msg !== 'string') msg = JSON.stringify(msg); } catch { if (/<html/i.test(body)) msg = ''; }
  msg = msg.replace(/\s+/g, ' ').trim();
  if (secret.length >= 8) msg = msg.split(secret).join('…');
  // Keys like "xai-AbC…" partly echoed back.
  msg = msg.replace(/\b(sk|xai|gsk|csk|nvapi|AIza)[-_A-Za-z0-9*]{6,}/g, '$1-…');
  return msg.slice(0, 220);
}

export const isFreeModel = (id: string) => id.endsWith(':free') || id === 'openrouter/free';

export async function listModels(hive: Hive, t: Target): Promise<Model[]> {
  const r = await call(hive, `${t.baseUrl}/models`, { headers: auth(t) });
  if (!r.ok) throw new Error(`${t.def.name} answered ${r.status}.`);
  const body = await r.json() as { data?: { id: string; pricing?: { prompt?: string; completion?: string }; context_length?: number }[] };
  return (body.data ?? []).map((m) => ({
    id: m.id,
    free: t.def.id === 'openrouter' ? isFreeModel(m.id) || (m.pricing?.prompt === '0' && m.pricing?.completion === '0') : t.def.cost !== 'pay-per-use' && t.def.cost !== 'credits',
    context: m.context_length,
  })).sort((a, b) => a.id.localeCompare(b.id));
}

/** One non-streaming chat request over the OpenAI-compatible API. Streaming arrives with runs (phase 5). */
export async function chat(hive: Hive, t: Target, req: { model: string; messages: { role: 'system' | 'user' | 'assistant'; content: string }[]; maxTokens?: number }): Promise<ChatResult> {
  const started = Date.now();
  const empty = { text: '', model: req.model, tokensIn: 0, tokensOut: 0, tokensCached: 0, costUsd: null };
  let r: Response;
  try {
    r = await call(hive, `${t.baseUrl}/chat/completions`, {
      method: 'POST', headers: { ...auth(t), 'content-type': 'application/json' },
      body: JSON.stringify({ model: req.model, messages: req.messages, max_tokens: req.maxTokens ?? 256, stream: false }),
    });
  } catch (e) {
    return { ...empty, ok: false, status: 0, headers: new Headers(), latencyMs: Date.now() - started, error: `Couldn’t reach ${t.def.name}.` };
  }
  const body = await r.json().catch(() => ({})) as any;
  const latencyMs = Date.now() - started;
  if (!r.ok) return { ...empty, ok: false, status: r.status, headers: r.headers, latencyMs, error: String(body?.error?.message ?? `${t.def.name} answered ${r.status}.`).slice(0, 300) };
  const u = body.usage ?? {};
  return {
    ok: true, status: r.status, headers: r.headers, latencyMs,
    text: String(body.choices?.[0]?.message?.content ?? ''), model: String(body.model ?? req.model),
    tokensIn: u.prompt_tokens ?? 0, tokensOut: u.completion_tokens ?? 0, tokensCached: u.prompt_tokens_details?.cached_tokens ?? 0,
    costUsd: typeof u.cost === 'number' ? u.cost : null,
  };
}

export type OpenRouterKey = {
  label: string; limit: number | null; limit_reset: string | null; limit_remaining: number | null;
  usage: number; usage_daily: number; usage_weekly: number; usage_monthly: number; is_free_tier: boolean; expires_at?: string | null;
  free_model_daily_requests?: { used: number; limit: number; remaining: number };
};
export async function openRouterKey(hive: Hive, t: Target): Promise<OpenRouterKey> {
  const r = await call(hive, `${t.baseUrl}/key`, { headers: auth(t) });
  if (!r.ok) throw Object.assign(new Error(`OpenRouter answered ${r.status}.`), { status: r.status });
  return ((await r.json()) as { data: OpenRouterKey }).data;
}
export async function openRouterExchange(hive: Hive, code: string, verifier: string): Promise<string> {
  const r = await call(hive, 'https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
  const body = await r.json().catch(() => ({})) as { key?: string };
  if (!r.ok || !body.key) throw new Error(`OpenRouter refused the code (${r.status}). Start again.`);
  return body.key;
}
