// Web search for chat answers with sources. Your own search key first (Tavily, Brave: free monthly allowances), then
// best-effort searches that need no key (DuckDuckGo's lite page, Wikipedia). Results are short snippets with links;
// the model is told to cite them as [1], [2]…
import type { Hive } from '../app.js';
import { provider } from '../providers/catalog.js';
import type { CheckResult, Target } from '../providers/client.js';
import { entriesOf, recordRequest } from '../providers/fuel.js';
import { blockReason } from '../providers/guard.js';
import { targetFor } from '../providers/target.js';

export type Hit = { title: string; url: string; snippet: string };
export type SearchResult = { hits: Hit[]; via: string; tried: string[] };
const UA = 'hive-server/0.1 (self-hosted; +https://github.com/gurudeep306/hivedev)';
const T = 12_000;

const clean = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const ok = (h: Hit[]) => h.filter((x) => /^https?:\/\//.test(x.url) && x.title).slice(0, 6);

async function tavily(hive: Hive, t: Target, q: string): Promise<Hit[]> {
  const r = await hive.fetch(`${t.baseUrl}/search`, { method: 'POST', signal: AbortSignal.timeout(T), headers: { Authorization: `Bearer ${t.secret}`, 'content-type': 'application/json', 'User-Agent': UA }, body: JSON.stringify({ query: q, max_results: 5, search_depth: 'basic' }) });
  if (!r.ok) throw Object.assign(new Error(`Tavily answered ${r.status}.`), { status: r.status });
  const j = await r.json() as { results?: { title: string; url: string; content?: string }[] };
  return ok((j.results ?? []).map((x) => ({ title: clean(x.title), url: x.url, snippet: clean(x.content ?? '').slice(0, 600) })));
}
async function brave(hive: Hive, t: Target, q: string): Promise<Hit[]> {
  const r = await hive.fetch(`${t.baseUrl}/web/search?q=${encodeURIComponent(q)}&count=5`, { signal: AbortSignal.timeout(T), headers: { 'X-Subscription-Token': t.secret, Accept: 'application/json', 'User-Agent': UA } });
  if (!r.ok) throw Object.assign(new Error(`Brave answered ${r.status}.`), { status: r.status });
  const j = await r.json() as { web?: { results?: { title: string; url: string; description?: string }[] } };
  return ok((j.web?.results ?? []).map((x) => ({ title: clean(x.title), url: x.url, snippet: clean(x.description ?? '').slice(0, 600) })));
}
/** DuckDuckGo's lite page: no key, no JavaScript. Parsed loosely; it may refuse busy servers. */
async function ddg(hive: Hive, q: string): Promise<Hit[]> {
  const r = await hive.fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; hive-server)' } });
  if (r.status !== 200) throw new Error(`DuckDuckGo answered ${r.status}.`);
  const html = await r.text();
  const hits: Hit[] = [];
  const link = /<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g;
  const snip = /<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g;
  const snippets = [...html.matchAll(snip)].map((m) => clean(m[1]!));
  let i = 0;
  for (const m of html.matchAll(link)) {
    let url = m[1]!.replace(/&amp;/g, '&');
    const u = /[?&]uddg=([^&]+)/.exec(url);
    if (u) url = decodeURIComponent(u[1]!);
    if (url.startsWith('//')) url = `https:${url}`;
    hits.push({ title: clean(m[2]!), url, snippet: snippets[i++] ?? '' });
  }
  return ok(hits);
}
async function wikipedia(hive: Hive, q: string): Promise<Hit[]> {
  const r = await hive.fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=4&srsearch=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(T), headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Wikipedia answered ${r.status}.`);
  const j = await r.json() as { query?: { search?: { title: string; snippet: string }[] } };
  return ok((j.query?.search ?? []).map((x) => ({ title: x.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`, snippet: clean(x.snippet) })));
}

/** Searches the web for this person. Never throws: an empty result says what was tried. */
export async function webSearch(hive: Hive, userId: string, q: string, sessionId?: string): Promise<SearchResult> {
  const tried: string[] = [];
  const query = q.replace(/\s+/g, ' ').trim().slice(0, 300);
  for (const e of entriesOf(hive, userId)) {
    const def = provider(e.provider);
    if (def?.group !== 'search' || !e.enabled || !e.vaultItemId) continue;
    const why = blockReason(hive, e, 'search');
    if (why) { tried.push(`${def.name}: ${why}`); continue; }
    const started = Date.now();
    try {
      const t = targetFor(hive, e, sessionId);
      const hits = def.id === 'tavily' ? await tavily(hive, t, query) : await brave(hive, t, query);
      recordRequest(hive, e, 'search', 'search', { ok: true, status: 200, text: '', model: 'search', tokensIn: 0, tokensOut: 0, tokensCached: 0, costUsd: null, headers: new Headers(), latencyMs: Date.now() - started });
      if (hits.length) return { hits, via: def.name, tried };
      tried.push(`${def.name}: nothing found`);
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      recordRequest(hive, e, 'search', 'search', { ok: false, status, text: '', model: 'search', tokensIn: 0, tokensOut: 0, tokensCached: 0, costUsd: null, headers: new Headers(), latencyMs: Date.now() - started, error: (err as Error).message });
      tried.push(`${def.name}: ${(err as Error).message}`);
    }
  }
  for (const [name, fn] of [['DuckDuckGo', ddg], ['Wikipedia', wikipedia]] as const) {
    try {
      const hits = await fn(hive, query);
      if (hits.length) return { hits, via: name, tried };
      tried.push(`${name}: nothing found`);
    } catch (err) { tried.push(`${name}: ${(err as Error).name === 'TimeoutError' ? 'timed out' : (err as Error).message}`); }
  }
  return { hits: [], via: '', tried };
}

/** The sources, for the model: numbered so it can cite them. */
export const sourcesPrompt = (r: SearchResult) => r.hits.length
  ? `Web results (searched just now via ${r.via}). Use them for facts and cite like [1] right after the sentence. If they don't answer the question, say so.\n\n${r.hits.map((h, i) => `[${i + 1}] ${h.title} — ${h.url}\n${h.snippet}`).join('\n\n')}`
  : 'A web search was asked for but found nothing usable. Say that you couldn’t search the web this time, then answer from what you know and say it may be out of date.';

export async function checkSearchKey(hive: Hive, t: Target): Promise<CheckResult> {
  try {
    await (t.def.id === 'tavily' ? tavily(hive, t, 'hive') : brave(hive, t, 'hive'));
    return { ok: true };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403) return { ok: false, reason: 'rejected', status, detail: `${t.def.name} rejected the key.` };
    return { ok: false, reason: 'unreachable', status, detail: `Couldn’t reach ${t.def.name}. Try again later.` };
  }
}
