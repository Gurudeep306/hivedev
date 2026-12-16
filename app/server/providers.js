// AI providers: Anthropic (through the official SDK) and any OpenAI-compatible
// API (OpenAI, OpenRouter, Groq, Together, a local server...).
import Anthropic from "@anthropic-ai/sdk";
import { last4 } from "./vault.js";

export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
];
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
// Models that accept the server-side refusal fallback ("default" routing).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"]);

export function claudeRequestExtras(model) {
  return FALLBACK_MODELS.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
}

const publicProvider = (p) => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  baseUrl: p.base_url,
  keyLast4: p.key_last4,
  models: p.kind === "anthropic" ? CLAUDE_MODELS.map((m) => m.id) : splitModels(p.models),
});
const splitModels = (s) => String(s || "").split(/[\s,]+/).filter(Boolean);

export function createProviders({ db, vault, config }) {
  const list = () => db.all("SELECT * FROM providers ORDER BY id").map(publicProvider);

  function add({ kind, name, baseUrl, apiKey, models }) {
    if (!["anthropic", "openai"].includes(kind)) throw httpError(400, "Pick Anthropic or OpenAI-compatible.");
    const key = String(apiKey || "").trim();
    if (key.length < 8) throw httpError(400, "Paste the API key.");
    let base = String(baseUrl || "").trim().replace(/\/$/, "");
    if (kind === "openai") {
      if (!base) base = "https://api.openai.com/v1";
      let u;
      try {
        u = new URL(base);
      } catch {
        throw httpError(400, "The base URL isn't a valid URL.");
      }
      if (u.protocol !== "https:" && config.production) throw httpError(400, "Use an https:// base URL.");
      if (!splitModels(models).length) throw httpError(400, "List at least one model name, e.g. gpt-5.");
    }
    const r = db.run(
      "INSERT INTO providers(kind, name, base_url, key_sealed, key_last4, models, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      kind,
      String(name || "").trim() || (kind === "anthropic" ? "Anthropic" : "OpenAI-compatible"),
      kind === "openai" ? base : "",
      vault.seal(key),
      last4(key),
      kind === "openai" ? splitModels(models).join(",") : "",
      Date.now(),
    );
    return publicProvider(db.get("SELECT * FROM providers WHERE id = ?", r.lastInsertRowid));
  }

  const remove = (id) => db.run("DELETE FROM providers WHERE id = ?", id);

  /** "providerId:model" → { provider row, model, apiKey }. */
  function resolve(ref) {
    const s = String(ref || "");
    const i = s.indexOf(":");
    const p = i > 0 ? db.get("SELECT * FROM providers WHERE id = ?", Number(s.slice(0, i))) : null;
    if (!p) throw httpError(400, "That model's provider is gone. Pick another model.");
    const model = s.slice(i + 1);
    if (!publicProvider(p).models.includes(model)) throw httpError(400, "That provider doesn't offer this model.");
    return { provider: p, model, apiKey: vault.open(p.key_sealed) };
  }

  /** The first Anthropic key, for agent sessions. */
  function anthropicClient() {
    const p = db.get("SELECT * FROM providers WHERE kind = 'anthropic' ORDER BY id LIMIT 1");
    if (!p) throw httpError(400, "Add an Anthropic API key in Settings first.");
    return new Anthropic({ apiKey: vault.open(p.key_sealed), baseURL: config.anthropicBaseURL });
  }

  /**
   * Streams a chat reply. onText gets each piece of text; resolves with the
   * whole reply. messages: [{ role: 'user'|'assistant', content: string }].
   */
  async function streamChat(ref, messages, { onText, signal }) {
    const { provider, model, apiKey } = resolve(ref);
    if (provider.kind === "anthropic") {
      const client = new Anthropic({ apiKey, baseURL: config.anthropicBaseURL });
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 64000,
          system: "You are a helpful assistant inside Hive, a private workspace for a software developer. Use Markdown when it helps.",
          output_config: { effort: "medium" },
          messages,
          ...claudeRequestExtras(model),
        },
        { signal },
      );
      stream.on("text", (t) => onText(t));
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") onText("\n\n_The model declined to answer this._");
      return final.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    }
    // OpenAI-compatible: Server-Sent Events from /chat/completions.
    const res = await fetch(`${provider.base_url}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, stream: true }),
      signal,
    });
    if (!res.ok) throw httpError(502, `${provider.name} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    let full = "";
    let buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return full;
        try {
          const piece = JSON.parse(data).choices?.[0]?.delta?.content;
          if (piece) {
            full += piece;
            onText(piece);
          }
        } catch {}
      }
    }
    return full;
  }

  return { list, add, remove, resolve, anthropicClient, streamChat };
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
