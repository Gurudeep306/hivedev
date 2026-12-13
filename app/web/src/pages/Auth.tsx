import { useState, type FormEvent } from "react";
import { api } from "../api";

export default function AuthPage({ setup, codeRequired, onIn }: { setup: boolean; codeRequired: boolean; onIn: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", setup ? "/auth/setup" : "/auth/login", { username, password, setupCode });
      onIn();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center">
      <form className="card auth" onSubmit={submit}>
        <h1>⬡ Hive</h1>
        <p className="muted">{setup ? "Create the owner account. Only this account can ever sign in." : "Private workspace. Sign in to continue."}</p>
        {setup && codeRequired && (
          <label>
            Setup code
            <input type="password" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} placeholder="The SETUP_CODE set on the server" required />
          </label>
        )}
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? 10 : undefined} required />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>{setup ? "Create owner account" : "Sign in"}</button>
      </form>
    </div>
  );
}
