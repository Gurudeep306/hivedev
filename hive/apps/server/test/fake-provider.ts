/** A fake of every provider Hive talks to, behind one fetch(). No real AI calls in tests (§15). */
export const GOOD = 'sk-good-key-1234567890';
export type Call = { url: string; method: string; body?: any; auth?: string };

export function fakeProviders(opts: { reasoning?: string; orKey?: Partial<Record<string, unknown>>; chatStatus?: number; groqRemaining?: number; statusFor?: Record<string, number>; reply?: string; respond?: (body: any, url: string) => string | undefined; models?: string[]; refuseModel?: Record<string, number> } = {}) {
  const calls: Call[] = [];
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const state = { orKey: { label: 'sk-or-v1-...234', limit: 10, limit_reset: 'monthly', limit_remaining: 7.5, usage: 2.5, usage_daily: 0.5, usage_weekly: 1, usage_monthly: 2.5, is_free_tier: false, expires_at: null, free_model_daily_requests: { used: 400, limit: 1000, remaining: 600 }, ...opts.orKey }, groqRemaining: opts.groqRemaining ?? 14000 };
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const h = new Headers(init.headers);
    const authz = h.get('authorization') ?? h.get('x-api-key') ?? undefined;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method ?? 'GET', body, auth: authz });
    const keyOk = authz === `Bearer ${GOOD}` || authz === GOOD || authz?.includes('sk-or-v1-fromoauth');
    if (url === 'https://openrouter.ai/api/v1/auth/keys') {
      return body?.code === 'good-code' && body?.code_verifier && body?.code_challenge_method === 'S256' ? json(200, { key: 'sk-or-v1-fromoauth-abcd1234' }) : json(400, { error: { message: 'bad code' } });
    }
    const custom = (model: string) => { const t = opts.respond?.(body, url); return t === undefined ? undefined : new Response(`data: ${JSON.stringify({ model, choices: [{ delta: { content: t } }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } }); };
    const sse = (model: string) => custom(model) ?? new Response((opts.reasoning ? opts.reasoning.match(/[\s\S]{1,7}/g)!.map((r) => `data: ${JSON.stringify({ model, choices: [{ delta: { reasoning: r } }] })}\n\n`).join('') : '') + ['Hel', 'lo ', 'from ', model].map((d) => `data: ${JSON.stringify({ model, choices: [{ delta: { content: d } }] })}\n\n`).join('') + (opts.reply ? `data: ${JSON.stringify({ choices: [{ delta: { content: opts.reply } }] })}\n\n` : '') + 'data: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const forced = Object.entries(opts.statusFor ?? {}).find(([host]) => url.includes(host))?.[1];
    if (url === 'https://text.pollinations.ai/openai' && body?.max_tokens) return json(400, { error: { message: 'Invalid model or alias' } });
    if (url === 'https://text.pollinations.ai/openai') return forced ? json(forced, { error: { message: 'busy' } }) : sse('house');
    if (!keyOk) return json(401, { error: { message: 'Invalid API key' } });
    if (url.endsWith('/key')) return json(200, { data: state.orKey });
    if (url.endsWith('/models') && opts.models) return json(200, { data: opts.models.map((id) => ({ id })) });
    if (url.endsWith('/models')) return json(200, { data: [{ id: 'meta/llama:free', pricing: { prompt: '0', completion: '0' } }, { id: 'openrouter/free' }, { id: 'paid/model', pricing: { prompt: '0.000001', completion: '0.000002' } }] });
    if (url.endsWith('/chat/completions')) {
      if (forced) return json(forced, { error: { message: 'Rate limit reached' } });
      const no = opts.refuseModel?.[body.model];
      if (no) return json(no, { error: { message: `Request too large for model ${body.model} on tokens per minute` } });
      if (body.stream) return sse(body.model);
      if (opts.chatStatus && opts.chatStatus !== 200) return json(opts.chatStatus, { error: { message: 'Rate limit reached' } });
      const groq = url.includes('groq.com') ? { 'x-ratelimit-limit-requests': '14400', 'x-ratelimit-remaining-requests': String(state.groqRemaining), 'x-ratelimit-reset-requests': '2m59.56s', 'x-ratelimit-limit-tokens': '18000', 'x-ratelimit-remaining-tokens': '17000', 'x-ratelimit-reset-tokens': '7.66s' } : {};
      return json(200, { model: body.model, choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 12, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 }, ...(url.includes('openrouter') ? { cost: body.model.endsWith(':free') || body.model === 'openrouter/free' ? 0 : 0.0021 } : {}) } }, groq);
    }
    return json(404, { error: { message: 'not found' } });
  }) as typeof fetch;
  return { fetch: fetchFn, calls, state };
}
