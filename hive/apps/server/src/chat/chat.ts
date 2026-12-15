// Chat: a normal conversation with any AI you connected. Auto tries your free sources first and moves on when one is
// out; with nothing connected, a free no-key model answers. What a reply makes (slides, a document, a chart, a picture,
// a web page) is written as fenced blocks in its text; the web app shows them in the side panel.
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Hive } from '../app.js';
import { chatMessages, chats, type ChatMeta } from '../db/schema.js';
import { newId } from '../lib/ids.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { sourcesPrompt, webSearch, type Hit } from './search.js';
import { canOpen } from '../lib/lock.js';
import { vaultItems } from '../db/schema.js';
import { provider } from '../providers/catalog.js';
import { listModels, type ChatResult, type Target } from '../providers/client.js';
import { entriesOf, recordRequest } from '../providers/fuel.js';
import { blockReason, couldCost } from '../providers/guard.js';
import { targetFor, type Entry } from '../providers/target.js';

/** The free no-key fallback. The owner can turn it off (setting chat.house = false) or point it elsewhere. */
export const HOUSE = { name: 'Hive free', baseUrl: 'https://text.pollinations.ai/openai', model: 'openai' };
export const houseOn = (hive: Hive) => getSetting<boolean>(hive.db, 'chat.house') !== false;

// Memory: short facts about you that Scout keeps between chats. You see and delete them in Settings → Memory.
export type MemoryItem = { id: string; text: string; at: number };
export type Memory = { on: boolean; items: MemoryItem[] };
export const memoryOf = (hive: Hive, userId: string): Memory => ({ on: true, items: [], ...(getSetting<Partial<Memory>>(hive.db, `memory.${userId}`) ?? {}) });
export const saveMemory = (hive: Hive, userId: string, m: Memory) => setSetting(hive.db, `memory.${userId}`, { on: m.on, items: m.items.slice(-200) });
const REMEMBER = /<remember>([\s\S]*?)(?:<\/remember>|$)/gi;
/** Pulls <remember> lines out of an answer: the text to keep, and the new facts. */
export function takeMemories(text: string) {
  const facts = [...text.matchAll(REMEMBER)].map((m) => m[1]!.replace(/\s+/g, ' ').trim()).filter((f) => f.length > 2 && f.length < 300).slice(0, 3);
  return { text: text.replace(REMEMBER, '').replace(/\s+$/, ''), facts };
}
const memoryPrompt = (m: Memory) => !m.on ? '' : `${m.items.length ? `\n\nWhat you remember about the user from earlier chats (use it when it helps, don't recite it):\n${m.items.map((i) => `- ${i.text}`).join('\n')}` : ''}
When the user tells you a lasting fact or preference about themselves (their name, work, studies, city, tastes, how they like answers), add one last line: <remember>the fact, short, in third person</remember>. Only lasting facts, at most one per reply, and never secrets such as passwords.`;

export const TOOLS = ['slides', 'doc', 'chart', 'image', 'html'] as const;
export type Tool = (typeof TOOLS)[number];

const SYSTEM = `You are Scout, the assistant inside Hive. Be warm, clear and brief; use Markdown (headings, lists, tables, code blocks) when it helps.
When the user asks you to MAKE something, put it in ONE fenced block of the matching kind, then add one short sentence after it. Never explain the format.
- Slides: \`\`\`slides — Markdown slides separated by a line with only ---. Start each slide with "# " (first slide) or "## ". 6–10 slides, short bullets, no walls of text. Optional "Note:" line per slide for speaker notes.
- Document, report, letter, essay, resume: \`\`\`doc — a full Markdown document starting with "# Title".
- Chart or graph: \`\`\`chart — JSON only: {"type":"bar"|"line"|"area"|"pie","title":"…","labels":["…"],"series":[{"name":"…","data":[numbers]}],"unit":"optional"}. Use real numbers from the conversation; if you estimate, say so in the title with "~".
- Picture, photo, logo, drawing: \`\`\`image — one line: a rich visual prompt in English (subject, style, light, colours). No other text inside.
- Web page, small app, game, calculator: \`\`\`html — one complete self-contained HTML file (inline CSS and JS, no external files), polished and responsive.
To change something you made earlier, output the whole new version in a new block of the same kind.`;

const TOOL_HINT: Record<Tool, string> = {
  slides: 'Make this as slides (one ```slides block).',
  doc: 'Make this as a document (one ```doc block).',
  chart: 'Make this as a chart (one ```chart block).',
  image: 'Make a picture of this (one ```image block).',
  html: 'Make this as a web page (one ```html block).',
};

export type Source = { kind: 'entry'; entry: Entry; name: string; model: string; free: boolean } | { kind: 'house'; name: string; model: string; free: true };
export type Event =
  | { t: 'user'; message: typeof chatMessages.$inferSelect }
  | { t: 'source'; source: string; model: string; note?: string }
  | { t: 'delta'; d: string }
  | { t: 'searching' }
  | { t: 'sources'; hits: Hit[]; via: string; note?: string }
  | { t: 'done'; message: typeof chatMessages.$inferSelect; chat: typeof chats.$inferSelect }
  | { t: 'error'; message: string };

const modelCache = new Map<string, { model: string; at: number }>();
const SKIP = /embed|whisper|tts|guard|moderation|rerank|image|vision-only|audio|transcri|dall|imagen|veo|sora|search|realtime|computer|codex/i;

/** The model a source answers chat with: the one you picked for it, else a sensible chat model from its list. */
async function chatModel(hive: Hive, e: Entry, t: () => Target): Promise<string | null> {
  if (e.model) return e.model;
  if (e.provider === 'openrouter') return 'openrouter/free';
  const hit = modelCache.get(e.id);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.model;
  try {
    const models = (await listModels(hive, t())).filter((m) => !SKIP.test(m.id) && (e.provider !== 'openrouter' || m.free));
    const rank = (id: string) => (/flash|versatile|instruct|chat|turbo|mini/i.test(id) ? 0 : 1) + (/preview|exp|beta/i.test(id) ? 1 : 0);
    const pick = models.sort((a, b) => rank(a.id) - rank(b.id) || b.id.localeCompare(a.id))[0]?.id;
    if (pick) modelCache.set(e.id, { model: pick, at: Date.now() });
    return pick ?? null;
  } catch { return null; }
}

const usable = (hive: Hive, e: Entry, sessionId?: string) => {
  const def = provider(e.provider);
  if (!def || def.auth === 'bridge' || def.check === 'anthropic' || def.group === 'search' || !e.enabled || !e.vaultItemId) return false;
  const item = hive.db.select().from(vaultItems).where(eq(vaultItems.id, e.vaultItemId)).get();
  return canOpen(hive, item, sessionId);
};

/** Sources you can pick in the chat, in the order Auto tries them: free first, then paid (only if the ₹0 guard allows). */
export async function sourcesFor(hive: Hive, userId: string, sessionId?: string): Promise<Source[]> {
  const out: Source[] = [];
  for (const e of entriesOf(hive, userId).filter((x) => usable(hive, x, sessionId))) {
    const def = provider(e.provider)!;
    const model = await chatModel(hive, e, () => targetFor(hive, e, sessionId));
    if (!model) continue;
    out.push({ kind: 'entry', entry: e, name: e.label && e.label !== 'Main' ? `${def.name} · ${e.label}` : def.name, model, free: !couldCost(def, e, model) });
  }
  out.sort((a, b) => Number(b.free) - Number(a.free));
  if (houseOn(hive)) out.push({ kind: 'house', name: HOUSE.name, model: HOUSE.model, free: true });
  return out;
}

export const sourceId = (s: Source) => (s.kind === 'house' ? 'house' : s.entry.id);

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

/** One streaming request. Calls onDelta as text arrives; resolves with the outcome, like client.chat. */
async function stream(hive: Hive, url: string, headers: Record<string, string>, model: string, messages: Msg[], onDelta: (d: string) => void, signal?: AbortSignal): Promise<ChatResult> {
  const started = Date.now();
  const base = { model, tokensIn: 0, tokensOut: 0, tokensCached: 0, costUsd: null };
  let r: Response;
  try {
    r = await hive.fetch(url, {
      method: 'POST', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
      headers: { 'User-Agent': 'hive-server', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: 8000 }),
    });
  } catch {
    return { ...base, ok: false, status: 0, text: '', headers: new Headers(), latencyMs: Date.now() - started, error: 'Couldn’t reach it.' };
  }
  if (!r.ok || !r.body) {
    const body = await r.json().catch(() => ({})) as any;
    return { ...base, ok: false, status: r.status, text: '', headers: r.headers, latencyMs: Date.now() - started, error: String(body?.error?.message ?? body?.message ?? `It answered ${r.status}.`).slice(0, 300) };
  }
  let text = '', buf = '', outModel = model, tokensIn = 0, tokensOut = 0;
  const dec = new TextDecoder();
  const take = (line: string) => {
    const s = line.trim();
    if (!s.startsWith('data:')) return;
    const data = s.slice(5).trim();
    if (data === '[DONE]') return;
    try {
      const j = JSON.parse(data);
      const d = j.choices?.[0]?.delta?.content;
      if (typeof d === 'string' && d) { text += d; onDelta(d); }
      if (j.model) outModel = String(j.model);
      if (j.usage) { tokensIn = j.usage.prompt_tokens ?? tokensIn; tokensOut = j.usage.completion_tokens ?? tokensOut; }
    } catch { /* a partial or non-JSON line */ }
  };
  try {
    // A JSON reply (a server that ignored stream:true) is read whole.
    if ((r.headers.get('content-type') ?? '').includes('application/json')) {
      const j = await r.json() as any;
      text = String(j.choices?.[0]?.message?.content ?? '');
      if (text) onDelta(text);
      outModel = String(j.model ?? model);
    } else {
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        lines.forEach(take);
      }
      take(buf);
    }
  } catch (e) {
    return { ...base, ok: !!text, status: r.status, text, model: outModel, headers: r.headers, latencyMs: Date.now() - started, error: (e as Error).name === 'AbortError' ? 'Stopped.' : 'The answer was cut off.' };
  }
  return { ok: true, status: r.status, text, model: outModel, tokensIn, tokensOut, tokensCached: 0, costUsd: null, headers: r.headers, latencyMs: Date.now() - started };
}

const retryable = (r: ChatResult) => !r.text && (r.status === 0 || r.status === 429 || r.status === 402 || r.status === 401 || r.status === 403 || r.status >= 500 || r.status === 404);
const why = (r: ChatResult) => r.status === 429 || r.status === 402 ? 'is out for now' : r.status === 401 || r.status === 403 ? 'rejected its key' : 'didn’t answer';

export class ChatService {
  constructor(private hive: Hive) {}

  list(userId: string) {
    return this.hive.db.select().from(chats).where(eq(chats.userId, userId)).orderBy(desc(chats.pinned), desc(chats.updatedAt)).limit(300).all();
  }
  get(userId: string, id: string) {
    return this.hive.db.select().from(chats).where(and(eq(chats.id, id), eq(chats.userId, userId))).get();
  }
  messages(chatId: string) {
    return this.hive.db.select().from(chatMessages).where(eq(chatMessages.chatId, chatId)).orderBy(asc(chatMessages.at)).all();
  }
  create(userId: string, title = 'New chat') {
    return this.hive.db.insert(chats).values({ id: newId('ch_'), userId, title: title.slice(0, 120) }).returning().get();
  }

  /** Your message, then the answer, streamed through `emit`. With retry, the last answer is replaced. */
  async send(userId: string, chatId: string, req: { text: string; source?: string; tool?: Tool; web?: boolean; files?: { name: string; text: string }[]; retry?: boolean; sessionId?: string; signal?: AbortSignal }, emit: (e: Event) => void) {
    const db = this.hive.db;
    let chat = this.get(userId, chatId)!;
    let history = this.messages(chatId);
    if (req.retry) {
      const last = history.at(-1);
      if (last?.role === 'assistant') { db.delete(chatMessages).where(eq(chatMessages.id, last.id)).run(); history = history.slice(0, -1); }
    } else {
      const files = (req.files ?? []).slice(0, 5);
      const body = req.text + files.map((f) => `\n\n<file name="${f.name.replace(/"/g, '')}">\n${f.text.slice(0, 60_000)}\n</file>`).join('');
      const meta: ChatMeta | null = req.tool || files.length || req.web ? { tool: req.tool, files: files.map((f) => f.name), web: req.web || undefined } : null;
      const m = db.insert(chatMessages).values({ id: newId('cm_'), chatId, role: 'user', text: body.slice(0, 200_000), meta, at: Date.now() }).returning().get();
      history.push(m);
      emit({ t: 'user', message: m });
      if (history.length === 1 || chat.title === 'New chat') {
        const title = req.text.replace(/\s+/g, ' ').trim().slice(0, 60) || files[0]?.name || 'New chat';
        chat = db.update(chats).set({ title }).where(eq(chats.id, chatId)).returning().get();
      }
    }
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    const tool = req.tool ?? lastUser?.meta?.tool as Tool | undefined;
    // The last ~24k characters of the conversation; older turns drop off first.
    const msgs: Msg[] = [];
    let budget = 24_000;
    for (const m of [...history].reverse()) {
      const c = m.text.length > budget ? m.text.slice(-budget) : m.text;
      if (budget <= 0) break;
      msgs.unshift({ role: m.role, content: c });
      budget -= c.length;
    }
    if (tool && msgs.length) msgs[msgs.length - 1] = { ...msgs[msgs.length - 1]!, content: `${msgs[msgs.length - 1]!.content}\n\n(${TOOL_HINT[tool]})` };
    const mem = memoryOf(this.hive, userId);
    let system = SYSTEM + memoryPrompt(mem);
    let hits: Hit[] = [], searchNote: string | undefined;
    if (req.web ?? lastUser?.meta?.web) {
      emit({ t: 'searching' });
      const r = await webSearch(this.hive, userId, lastUser?.text.replace(/\n\n<file[\s\S]*$/, '') ?? req.text, req.sessionId);
      hits = r.hits;
      searchNote = r.hits.length ? undefined : 'Couldn’t search the web this time.';
      emit({ t: 'sources', hits: r.hits, via: r.via, note: searchNote });
      system += `\n\n${sourcesPrompt(r)}`;
    }
    msgs.unshift({ role: 'system', content: system });

    const all = await sourcesFor(this.hive, userId, req.sessionId);
    const picked = req.source && req.source !== 'auto' ? all.filter((s) => sourceId(s) === req.source) : all;
    if (!picked.length) {
      emit({ t: 'error', message: req.source && req.source !== 'auto' ? 'That AI can’t answer right now. Pick another or use Auto.' : 'No AI is connected yet. Add a free key in Keyring (Groq or Gemini take a minute).' });
      return;
    }
    const notes: string[] = [];
    for (const s of picked) {
      let url: string, headers: Record<string, string>;
      if (s.kind === 'entry') {
        const blocked = blockReason(this.hive, s.entry, s.model);
        if (blocked) { notes.push(`${s.name}: ${blocked}`); continue; }
        const t = targetFor(this.hive, s.entry, req.sessionId);
        url = `${t.baseUrl}/chat/completions`; headers = { Authorization: `Bearer ${t.secret}` };
      } else { url = HOUSE.baseUrl; headers = {}; }
      emit({ t: 'source', source: s.name, model: s.model, note: notes.at(-1) });
      const r = await stream(this.hive, url, headers, s.model, msgs, (d) => emit({ t: 'delta', d }), req.signal);
      if (s.kind === 'entry') recordRequest(this.hive, s.entry, s.model, 'chat', r);
      if (!r.ok && retryable(r) && !req.signal?.aborted) { notes.push(`${s.name} ${why(r)}`); continue; }
      const kept = takeMemories(r.text);
      let memory: string[] | undefined;
      if (kept.facts.length && mem.on) {
        const fresh = memoryOf(this.hive, userId);
        const have = new Set(fresh.items.map((i) => i.text.toLowerCase()));
        const add = kept.facts.filter((f) => !have.has(f.toLowerCase()));
        if (add.length) { saveMemory(this.hive, userId, { ...fresh, items: [...fresh.items, ...add.map((text) => ({ id: newId('mem_'), text, at: Date.now() }))] }); memory = add; }
      }
      const meta: ChatMeta = {
        source: s.name, model: r.model || s.model, entryId: s.kind === 'entry' ? s.entry.id : null, note: notes.length ? `${notes.join('; ')}, so ${s.name} answered.` : undefined, error: !r.ok || undefined,
        sources: hits.length ? hits.map((h) => ({ title: h.title, url: h.url })) : undefined, searchNote, memory,
      };
      const text = kept.text || (r.error ? `_${r.error}_` : '_No answer came back._');
      const m = this.hive.db.insert(chatMessages).values({ id: newId('cm_'), chatId, role: 'assistant', text, meta, at: Date.now() }).returning().get();
      chat = this.hive.db.update(chats).set({ updatedAt: Date.now() }).where(eq(chats.id, chatId)).returning().get();
      emit({ t: 'done', message: m, chat });
      return;
    }
    emit({ t: 'error', message: `Every AI is busy or out right now (${notes.join('; ')}). Try again in a minute, or add another free key in Keyring.` });
  }
}
