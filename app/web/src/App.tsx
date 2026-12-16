import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, type User } from "./api";
import AuthPage from "./pages/Auth";
import ChatPage from "./pages/Chat";
import ProjectsPage from "./pages/Projects";
import ProjectPage from "./pages/Project";
import SessionsPage from "./pages/Sessions";
import SessionPage from "./pages/Session";
import SettingsPage from "./pages/Settings";

type AuthState = { setupNeeded: boolean; setupCodeRequired: boolean; user: User | null };

export default function App() {
  const [state, setState] = useState<AuthState | null>(null);
  const load = () => api<AuthState>("GET", "/auth/state").then(setState).catch(() => setState({ setupNeeded: false, setupCodeRequired: false, user: null }));
  useEffect(() => {
    load();
    const out = () => setState((s) => (s ? { ...s, user: null } : s));
    window.addEventListener("hive:signed-out", out);
    return () => window.removeEventListener("hive:signed-out", out);
  }, []);

  if (!state) return <div className="center muted">Loading…</div>;
  if (!state.user) return <AuthPage setup={state.setupNeeded} codeRequired={state.setupCodeRequired} onIn={load} />;

  const signOut = async () => {
    await api("POST", "/auth/logout");
    load();
  };

  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">⬡ Hive</div>
        <NavLink to="/chat">Chat</NavLink>
        <NavLink to="/projects">Projects</NavLink>
        <NavLink to="/sessions">Agent sessions</NavLink>
        <NavLink to="/settings">Settings</NavLink>
        <div className="grow" />
        <div className="who">
          <span className="muted">{state.user.username}</span>
          <button className="link" onClick={signOut}>Sign out</button>
        </div>
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/chat" replace />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/chat/:id" element={<ChatPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route path="/sessions/:id" element={<SessionPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/chat" replace />} />
        </Routes>
      </main>
    </div>
  );
}
