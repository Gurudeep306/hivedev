import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, streamPost, ago, type Chat, type ChatMessage, type ModelChoice } from "../api";

export default function ChatPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [chats, setChats] = useState<Chat[]>([]);
  const [models, setModels] = useState<ModelChoice[] | null>(null);
  const [model, setModel] = useState(localStorage.getItem("hive.model") || "");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadChats = () => api<{ chats: Chat[] }>("GET", "/chats").then((d) => setChats(d.chats));
  useEffect(() => {
    loadChats();
    api<{ models: ModelChoice[] }>("GET", "/models").then((d) => {
      setModels(d.models);
      setModel((m) => (d.models.some((x) => x.ref === m) ? m : d.models[0]?.ref || ""));
    });
  }, []);
  useEffect(() => {
    setError("");
    if (!id) return setMessages([]);
    api<{ chat: Chat; messages: ChatMessage[] }>("GET", `/chats/${id}`)
      .then((d) => {
        setMessages(d.messages);
        if (models?.some((m) => m.ref === d.chat.model)) setModel(d.chat.model);
      })
      .catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, streaming]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const content = draft.trim();
    if (!content || streaming !== null || !model) return;
    localStorage.setItem("hive.model", model);
    setError("");
    let chatId = id;
    try {
      if (!chatId) {
        const { chat } = await api<{ chat: Chat }>("POST", "/chats", { model });
        chatId = String(chat.id);
        nav(`/chat/${chatId}`, { replace: true });
      }
      setDraft("");
      setMessages((m) => [...m, { id: -Date.now(), role: "user", content }]);
      setStreaming("");
      abort.current = new AbortController();
      let text = "";
      await streamPost(
        `/chats/${chatId}/messages`,
        { content, model },
        (ev) => {
          if (ev.type === "text") setStreaming((text += ev.text));
          if (ev.type === "error") setError(ev.error);
        },
        abort.current.signal,
      );
      if (text) setMessages((m) => [...m, { id: -Date.now() - 1, role: "assistant", content: text }]);
    } catch (err: any) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      setStreaming(null);
      loadChats();
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const remove = async (cid: number) => {
    if (!confirm("Delete this chat?")) return;
    await api("DELETE", `/chats/${cid}`);
    if (String(cid) === id) nav("/chat");
    loadChats();
  };

  return (
    <div className="split">
      <aside className="list">
        <button className="primary block" onClick={() => nav("/chat")}>New chat</button>
        {chats.map((c) => (
          <div key={c.id} className={`row ${String(c.id) === id ? "active" : ""}`}>
            <Link to={`/chat/${c.id}`}>
              <div className="ellipsis">{c.title}</div>
              <div className="muted small">{ago(c.updated_at)}</div>
            </Link>
            <button className="link small" title="Delete" onClick={() => remove(c.id)}>✕</button>
          </div>
        ))}
      </aside>
      <section className="chat">
        <header className="bar">
          {models && models.length === 0 ? (
            <span className="muted">No models yet. <Link to="/settings">Add an API key in Settings.</Link></span>
          ) : (
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models?.map((m) => (
                <option key={m.ref} value={m.ref}>{m.model} · {m.provider}</option>
              ))}
            </select>
          )}
        </header>
        <div className="messages">
          {!messages.length && streaming === null && <div className="empty muted">Ask anything.</div>}
          {messages.map((m) => (
            <Message key={m.id} role={m.role} content={m.content} />
          ))}
          {streaming !== null && <Message role="assistant" content={streaming || "…"} />}
          {error && <div className="error">{error}</div>}
          <div ref={bottom} />
        </div>
        <form className="composer" onSubmit={send}>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} placeholder="Message (Enter to send, Shift+Enter for a new line)" rows={3} />
          {streaming !== null ? (
            <button type="button" onClick={() => abort.current?.abort()}>Stop</button>
          ) : (
            <button className="primary" disabled={!draft.trim() || !model}>Send</button>
          )}
        </form>
      </section>
    </div>
  );
}

export function Message({ role, content }: { role: string; content: string }) {
  return (
    <div className={`msg ${role}`}>
      {role === "user" ? <div className="pre">{content}</div> : <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown></div>}
    </div>
  );
}
