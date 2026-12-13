import { useEffect, useState } from "react";
import { api, type SessionRow } from "../api";
import { SessionList } from "./Project";

export default function SessionsPage() {
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  useEffect(() => {
    api<{ sessions: SessionRow[] }>("GET", "/sessions").then((d) => setSessions(d.sessions));
  }, []);
  return (
    <div className="page">
      <h1>Agent sessions</h1>
      <p className="muted">Start a session from a project's page.</p>
      {sessions && !sessions.length && <p className="muted">None yet.</p>}
      {sessions && <SessionList sessions={sessions} showRepo />}
    </div>
  );
}
