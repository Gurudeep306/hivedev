import { useEffect, useState, type FormEvent } from "react";
import { api, type Provider } from "../api";

export default function SettingsPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [github, setGithub] = useState<{ connected: boolean; login?: string }>({ connected: false });
  const load = async () => {
    const d = await api("GET", "/settings");
    setProviders(d.providers);
    setGithub(d.github);
    if (d.github.connected) api("GET", "/github/me").then((m) => setGithub({ connected: true, login: m.login })).catch(() => {});
  };
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="page narrow">
      <h1>Settings</h1>
      <p className="muted">Keys are encrypted on the server and never shown again; only their last four characters are.</p>

      <section className="card stack">
        <h2>AI providers</h2>
        {providers.map((p) => (
          <div key={p.id} className="tr">
            <span className="grow"><b>{p.name}</b> <span className="muted small">{p.kind === "anthropic" ? "Anthropic" : p.baseUrl} · key …{p.keyLast4}</span><br /><span className="muted small">{p.models.join(", ")}</span></span>
            <button className="link danger" onClick={async () => { if (confirm(`Remove ${p.name}?`)) { await api("DELETE", `/providers/${p.id}`); load(); } }}>Remove</button>
          </div>
        ))}
        <AddProvider onAdded={load} />
      </section>

      <section className="card stack">
        <h2>GitHub</h2>
        <p className="muted small">
          A fine-grained personal access token (github.com → Settings → Developer settings) with access to the repositories you want, and these repository permissions: Contents read & write, Pull requests read & write, Metadata read, Checks read.
        </p>
        {github.connected && <div>Connected{github.login ? ` as ${github.login}` : ""}. <button className="link danger" onClick={async () => { await api("DELETE", "/github/token"); load(); }}>Disconnect</button></div>}
        <GitHubToken onSaved={load} replacing={github.connected} />
      </section>

      <section className="card stack">
        <h2>Password</h2>
        <ChangePassword />
      </section>
    </div>
  );
}

function AddProvider({ onAdded }: { onAdded: () => void }) {
  const [kind, setKind] = useState<"anthropic" | "openai">("anthropic");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("POST", "/providers", { kind, name, baseUrl, apiKey, models });
      setApiKey("");
      setName("");
      setModels("");
      setBaseUrl("");
      onAdded();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <form className="stack sub" onSubmit={submit}>
      <div className="inline">
        <select value={kind} onChange={(e) => setKind(e.target.value as any)}>
          <option value="anthropic">Anthropic (Claude)</option>
          <option value="openai">OpenAI-compatible</option>
        </select>
        <input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {kind === "openai" && (
        <>
          <input placeholder="Base URL, e.g. https://api.openai.com/v1 or https://openrouter.ai/api/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <input placeholder="Model names, comma-separated" value={models} onChange={(e) => setModels(e.target.value)} required />
        </>
      )}
      <input type="password" placeholder="API key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" required />
      {error && <div className="error">{error}</div>}
      <button className="primary">Add provider</button>
    </form>
  );
}

function GitHubToken({ onSaved, replacing }: { onSaved: () => void; replacing: boolean }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("POST", "/github/token", { token });
      setToken("");
      onSaved();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <form className="inline" onSubmit={submit}>
      <input type="password" placeholder={replacing ? "Paste a new token to replace it" : "github_pat_…"} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
      <button className="primary">{replacing ? "Replace" : "Connect"}</button>
      {error && <div className="error">{error}</div>}
    </form>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("POST", "/auth/password", { current, next });
      setCurrent("");
      setNext("");
      setMsg("Password changed. Other devices were signed out.");
    } catch (err: any) {
      setMsg(err.message);
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <input type="password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
      <input type="password" placeholder="New password (10+ characters)" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={10} required />
      {msg && <div className="muted">{msg}</div>}
      <button>Change password</button>
    </form>
  );
}
