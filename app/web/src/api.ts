// Talking to the Hive server.
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-hive": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth")) window.dispatchEvent(new Event("hive:signed-out"));
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

/** POST that answers with Server-Sent Events; calls onEvent for each one. */
export async function streamPost(path: string, body: unknown, onEvent: (e: any) => void, signal?: AbortSignal) {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-hive": "1" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split("\n")) if (line.startsWith("data: ")) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

export type User = { id: number; username: string };
export type Provider = { id: number; kind: "anthropic" | "openai"; name: string; baseUrl: string; keyLast4: string; models: string[] };
export type ModelChoice = { ref: string; model: string; provider: string; kind: string };
export type Chat = { id: number; title: string; model: string; updated_at: number };
export type ChatMessage = { id: number; role: "user" | "assistant"; content: string; model?: string };
export type Project = { id: number; owner: string; repo: string; default_branch: string; description: string; private: number };
export type SessionRow = { id: number; title: string; status: string; model: string; pr_url: string; updated_at: number; owner?: string; repo?: string; project_id?: number };
export type AgentEvent = { id: number; kind: string; text: string; data: any; created_at: number };

export const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};
