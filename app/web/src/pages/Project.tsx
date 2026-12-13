import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ago, type Project, type SessionRow } from "../api";

type Pulse = { pulls: { number: number; title: string; url: string; author: string; draft: boolean }[]; checks: { name: string; status: string; conclusion: string | null; url: string }[] };

export default function ProjectPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [tab, setTab] = useState<"agent" | "files" | "pulse">("agent");
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ project: Project; sessions: SessionRow[] }>("GET", `/projects/${id}`)
      .then((d) => {
        setProject(d.project);
        setSessions(d.sessions);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="page error">{error}</div>;
  if (!project) return <div className="page muted">Loading…</div>;

  const remove = async () => {
    if (!confirm(`Remove ${project.owner}/${project.repo} from Hive? Its agent sessions are deleted too. The GitHub repository is not touched.`)) return;
    await api("DELETE", `/projects/${project.id}`);
    nav("/projects");
  };

  return (
    <div className="page">
      <div className="heading">
        <h1>{project.owner}/{project.repo}</h1>
        <a className="muted" href={`https://github.com/${project.owner}/${project.repo}`} target="_blank" rel="noreferrer">Open on GitHub ↗</a>
        <div className="grow" />
        <button className="link danger" onClick={remove}>Remove</button>
      </div>
      <div className="tabs">
        <button className={tab === "agent" ? "on" : ""} onClick={() => setTab("agent")}>Agent</button>
        <button className={tab === "files" ? "on" : ""} onClick={() => setTab("files")}>Files</button>
        <button className={tab === "pulse" ? "on" : ""} onClick={() => setTab("pulse")}>Pull requests & CI</button>
      </div>
      {tab === "agent" && <AgentTab project={project} sessions={sessions} />}
      {tab === "files" && <FilesTab project={project} />}
      {tab === "pulse" && <PulseTab project={project} />}
    </div>
  );
}

function AgentTab({ project, sessions }: { project: Project; sessions: SessionRow[] }) {
  const nav = useNavigate();
  const [task, setTask] = useState("");
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const [model, setModel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api("GET", "/sessions/models").then((d) => {
      setModels(d.models);
      setModel(d.default);
    });
  }, []);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { session } = await api("POST", "/sessions", { projectId: project.id, task, model });
      nav(`/sessions/${session.id}`);
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <form className="card stack" onSubmit={start}>
        <label>
          What should the agent do?
          <textarea rows={4} value={task} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Add input validation to the signup form and show the errors under each field." required />
        </label>
        <div className="inline">
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <span className="muted small">Works from <b>{project.default_branch}</b>. Changes stay in Hive until you open a pull request.</span>
          <div className="grow" />
          <button className="primary" disabled={busy}>Start agent</button>
        </div>
        {error && <div className="error">{error}</div>}
      </form>
      <h2>Sessions</h2>
      {!sessions.length && <p className="muted">None yet.</p>}
      <SessionList sessions={sessions} />
    </>
  );
}

export function SessionList({ sessions, showRepo }: { sessions: SessionRow[]; showRepo?: boolean }) {
  return (
    <div className="table">
      {sessions.map((s) => (
        <Link key={s.id} to={`/sessions/${s.id}`} className="tr">
          <span className={`badge ${s.status}`}>{s.status}</span>
          <span className="ellipsis grow">{s.title}</span>
          {showRepo && <span className="muted small">{s.owner}/{s.repo}</span>}
          {s.pr_url && <span className="small">PR ✓</span>}
          <span className="muted small">{ago(s.updated_at)}</span>
        </Link>
      ))}
    </div>
  );
}

function FilesTab({ project }: { project: Project }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<{ path: string; content: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api("GET", `/projects/${project.id}/tree`).then((d) => setFiles(d.entries.map((e: any) => e.path))).catch((e) => setError(e.message));
  }, [project.id]);
  const view = (path: string) => api("GET", `/projects/${project.id}/file?path=${encodeURIComponent(path)}`).then(setOpen).catch((e) => setError(e.message));
  const shown = (files || []).filter((f) => f.toLowerCase().includes(filter.toLowerCase())).slice(0, 500);
  return (
    <div className="files">
      <div className="filelist">
        <input placeholder="Filter files" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {!files && !error && <div className="muted">Loading…</div>}
        {shown.map((f) => (
          <button key={f} className={`file ${open?.path === f ? "on" : ""}`} onClick={() => view(f)}>{f}</button>
        ))}
      </div>
      <div className="viewer">
        {error && <div className="error">{error}</div>}
        {open ? (
          <>
            <div className="muted small">{open.path}</div>
            <pre className="code">{open.content}</pre>
          </>
        ) : (
          <div className="muted">Pick a file.</div>
        )}
      </div>
    </div>
  );
}

function PulseTab({ project }: { project: Project }) {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Pulse>("GET", `/projects/${project.id}/pulse`).then(setPulse).catch((e) => setError(e.message));
  }, [project.id]);
  if (error) return <div className="error">{error}</div>;
  if (!pulse) return <div className="muted">Loading…</div>;
  return (
    <div className="two">
      <div>
        <h2>Open pull requests</h2>
        {!pulse.pulls.length && <p className="muted">None.</p>}
        <div className="table">
          {pulse.pulls.map((p) => (
            <a key={p.number} className="tr" href={p.url} target="_blank" rel="noreferrer">
              <span className="muted">#{p.number}</span>
              <span className="ellipsis grow">{p.title}</span>
              <span className="muted small">{p.draft ? "draft · " : ""}{p.author}</span>
            </a>
          ))}
        </div>
      </div>
      <div>
        <h2>CI on {project.default_branch}</h2>
        {!pulse.checks.length && <p className="muted">No checks.</p>}
        <div className="table">
          {pulse.checks.map((c) => (
            <a key={c.name + c.url} className="tr" href={c.url} target="_blank" rel="noreferrer">
              <span className={`badge ${c.conclusion || c.status}`}>{c.conclusion || c.status}</span>
              <span className="ellipsis grow">{c.name}</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
