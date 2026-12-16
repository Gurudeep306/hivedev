import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, type AgentEvent, type Project } from "../api";

type Session = { id: number; title: string; status: string; model: string; base_branch: string; summary: string; error: string; pr_url: string; input_tokens: number; output_tokens: number; running: boolean };
type Change = { path: string; kind: string; patch?: string };

export default function SessionPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const [diff, setDiff] = useState<Change[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastId = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);

  const poll = async () => {
    const d = await api("GET", `/sessions/${id}?after=${lastId.current}`);
    setSession(d.session);
    setProject(d.project);
    setChanges(d.changes);
    if (d.events.length) {
      lastId.current = d.events[d.events.length - 1].id;
      setEvents((e) => [...e, ...d.events]);
    }
    return d.session as Session;
  };

  useEffect(() => {
    lastId.current = 0;
    setEvents([]);
    setDiff(null);
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      try {
        const s = await poll();
        if (!stop) timer = setTimeout(loop, s.running || s.status === "queued" ? 1200 : 5000);
      } catch (e: any) {
        setError(e.message);
      }
    };
    loop();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [events.length]);
  useEffect(() => {
    if (diff) api("GET", `/sessions/${id}/diff`).then((d) => setDiff(d.changes));
  }, [changes.length, session?.status]);

  const act = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await poll();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    act(async () => {
      await api("POST", `/sessions/${id}/messages`, { content: draft });
      setDraft("");
    });
  };

  if (!session) return <div className="page muted">{error || "Loading…"}</div>;
  const working = session.running || session.status === "queued";

  return (
    <div className="page session">
      <div className="heading">
        <span className={`badge ${session.status}`}>{working ? "working" : session.status}</span>
        <h1 className="ellipsis">{session.title}</h1>
        <div className="grow" />
        {working && <button onClick={() => act(() => api("POST", `/sessions/${id}/stop`))} disabled={busy}>Stop</button>}
        <button className="link danger" onClick={async () => { if (confirm("Delete this session and its staged changes?")) { await api("DELETE", `/sessions/${id}`); nav(project ? `/projects/${project.id}` : "/sessions"); } }}>Delete</button>
      </div>
      <div className="muted small">
        {project && <Link to={`/projects/${project.id}`}>{project.owner}/{project.repo}</Link>} · from {session.base_branch} · {session.model} · {(session.input_tokens / 1000).toFixed(1)}k in / {(session.output_tokens / 1000).toFixed(1)}k out tokens
      </div>

      <div className="two wide-left">
        <div className="stream">
          {events.map((e) => <EventRow key={e.id} e={e} />)}
          {working && <div className="muted pulse">Working…</div>}
          <div ref={bottom} />
          <form className="composer" onSubmit={send}>
            <textarea rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={working ? "Wait for the agent, or stop it to give new directions." : "Ask for changes or give it the next task"} disabled={working} />
            <button className="primary" disabled={working || busy || !draft.trim()}>Send</button>
          </form>
          {error && <div className="error">{error}</div>}
        </div>
        <div className="card changes">
          <h2>Changes ({changes.length})</h2>
          {!changes.length && <p className="muted small">No changes yet.</p>}
          {changes.map((c) => (
            <div key={c.path} className="change">
              <span className={`kind ${c.kind}`}>{c.kind[0].toUpperCase()}</span>
              <span className="ellipsis grow">{c.path}</span>
              {!working && !session.pr_url && <button className="link small" title="Discard this change" onClick={() => act(() => api("DELETE", `/sessions/${id}/changes?path=${encodeURIComponent(c.path)}`))}>✕</button>}
            </div>
          ))}
          {changes.length > 0 && (
            <div className="stack">
              <button onClick={() => (diff ? setDiff(null) : api("GET", `/sessions/${id}/diff`).then((d) => setDiff(d.changes)))}>{diff ? "Hide diff" : "Review diff"}</button>
              {session.pr_url ? (
                <a className="button primary" href={session.pr_url} target="_blank" rel="noreferrer">Open the pull request ↗</a>
              ) : (
                <button className="primary" disabled={working || busy} onClick={() => act(() => api("POST", `/sessions/${id}/pr`, {}))}>Open pull request</button>
              )}
            </div>
          )}
        </div>
      </div>
      {diff && (
        <div className="diffs">
          {diff.map((c) => <Diff key={c.path} change={c} />)}
        </div>
      )}
    </div>
  );
}

function EventRow({ e }: { e: AgentEvent }) {
  if (e.kind === "user") return <div className="msg user"><div className="pre">{e.text}</div></div>;
  if (e.kind === "text") return <div className="msg assistant"><div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{e.text}</ReactMarkdown></div></div>;
  if (e.kind === "tool") return <div className="step">→ {e.text}</div>;
  if (e.kind === "edit") return <div className="step edit">✎ {e.data?.deleted ? "deleted" : "changed"} {e.text}</div>;
  if (e.kind === "tool_error") return <div className="step warn">⚠ {e.text}</div>;
  if (e.kind === "error") return <div className="error">{e.text}</div>;
  return <div className="step muted">{e.data?.url ? <a href={e.data.url} target="_blank" rel="noreferrer">{e.text} ↗</a> : e.text}</div>;
}

function Diff({ change }: { change: Change }) {
  const lines = (change.patch || "").split("\n").slice(3);
  return (
    <div className="card diff">
      <div className="title">{change.path} <span className="muted small">{change.kind}</span></div>
      <pre className="code">
        {lines.map((l, i) => (
          <div key={i} className={l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : l.startsWith("@@") ? "hunk" : ""}>{l || " "}</div>
        ))}
      </pre>
    </div>
  );
}
