// Saved chats with any connected model. Replies stream as Server-Sent Events.
import express from "express";
import { httpError } from "./providers.js";

export function chatRouter({ db, providers }) {
  const r = express.Router();
  const getChat = (id) => {
    const c = db.get("SELECT * FROM chats WHERE id = ?", Number(id));
    if (!c) throw httpError(404, "No such chat.");
    return c;
  };

  r.get("/", (_req, res) => res.json({ chats: db.all("SELECT id, title, model, updated_at FROM chats ORDER BY updated_at DESC LIMIT 200") }));

  r.post("/", (req, res) => {
    const model = String(req.body?.model || "");
    providers.resolve(model);
    const now = Date.now();
    const x = db.run("INSERT INTO chats(title, model, created_at, updated_at) VALUES (?, ?, ?, ?)", "New chat", model, now, now);
    res.json({ chat: getChat(x.lastInsertRowid) });
  });

  r.get("/:id", (req, res) => {
    const chat = getChat(req.params.id);
    res.json({ chat, messages: db.all("SELECT id, role, content, model, created_at FROM chat_messages WHERE chat_id = ? ORDER BY id", chat.id) });
  });

  r.patch("/:id", (req, res) => {
    const chat = getChat(req.params.id);
    const title = String(req.body?.title || "").trim().slice(0, 120);
    if (title) db.run("UPDATE chats SET title = ? WHERE id = ?", title, chat.id);
    res.json({ chat: getChat(chat.id) });
  });

  r.delete("/:id", (req, res) => {
    db.run("DELETE FROM chats WHERE id = ?", getChat(req.params.id).id);
    res.json({ ok: true });
  });

  r.post("/:id/messages", async (req, res) => {
    const chat = getChat(req.params.id);
    const content = String(req.body?.content || "").trim();
    if (!content) throw httpError(400, "Write a message first.");
    const model = String(req.body?.model || chat.model);
    providers.resolve(model);
    const now = Date.now();
    db.run("INSERT INTO chat_messages(chat_id, role, content, created_at) VALUES (?, 'user', ?, ?)", chat.id, content, now);
    const isFirst = db.get("SELECT COUNT(*) AS n FROM chat_messages WHERE chat_id = ?", chat.id).n === 1;
    db.run("UPDATE chats SET model = ?, updated_at = ?, title = CASE WHEN ? THEN ? ELSE title END WHERE id = ?", model, now, isFirst ? 1 : 0, content.replace(/\s+/g, " ").slice(0, 60), chat.id);
    const history = db.all("SELECT role, content FROM chat_messages WHERE chat_id = ? ORDER BY id", chat.id);

    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" });
    const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    let partial = "";
    try {
      const reply = await providers.streamChat(model, history, {
        signal: abort.signal,
        onText: (t) => {
          partial += t;
          send({ type: "text", text: t });
        },
      });
      const saved = db.run("INSERT INTO chat_messages(chat_id, role, content, model, created_at) VALUES (?, 'assistant', ?, ?, ?)", chat.id, reply || partial, model, Date.now());
      send({ type: "done", id: Number(saved.lastInsertRowid) });
    } catch (e) {
      // Keep what arrived, so the conversation stays consistent.
      if (partial) db.run("INSERT INTO chat_messages(chat_id, role, content, model, created_at) VALUES (?, 'assistant', ?, ?, ?)", chat.id, partial, model, Date.now());
      if (!abort.signal.aborted) send({ type: "error", error: describeError(e) });
    }
    res.end();
  });

  return r;
}

export function describeError(e) {
  if (e?.status === 401) return "The provider rejected the API key. Check it in Settings.";
  if (e?.status === 429) return "The provider is rate-limiting you. Try again in a minute.";
  return e?.message ? String(e.message).slice(0, 400) : "Something went wrong.";
}
