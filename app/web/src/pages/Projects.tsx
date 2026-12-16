import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type Project } from "../api";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [available, setAvailable] = useState<{ fullName: string; private: boolean }[]>([]);
  const [repo, setRepo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api<{ projects: Project[] }>("GET", "/projects").then((d) => setProjects(d.projects));
  useEffect(() => {
    load();
    api<{ repos: any[] }>("GET", "/projects/available").then((d) => setAvailable(d.repos)).catch((e) => setError(e.message));
  }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", "/projects", { repo });
      setRepo("");
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <h1>Projects</h1>
      <p className="muted">A project is one of your GitHub repositories. Agents work on it and hand you a pull request.</p>
      <form className="inline" onSubmit={add}>
        <input list="repos" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repository" required />
        <datalist id="repos">{available.map((r) => <option key={r.fullName} value={r.fullName} />)}</datalist>
        <button className="primary" disabled={busy}>Add project</button>
      </form>
      {error && <div className="error">{error}</div>}
      <div className="grid">
        {projects.map((p) => (
          <Link key={p.id} to={`/projects/${p.id}`} className="card tile">
            <div className="title">{p.owner}/{p.repo}</div>
            <div className="muted small">{p.description || "No description"}</div>
            <div className="small">{p.private ? "Private" : "Public"} · {p.default_branch}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
