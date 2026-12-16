import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { get, message, post } from '../api';
import { readPicked } from '../build/lib';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { Dialog, HexLoad, Spinner, When, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import '../styles/builder.css';

export type BuildBrief = { id: string; name: string; kind: 'site' | 'app' | 'pwa' | 'python' | 'blank'; source: 'chat' | 'template' | 'github' | 'upload'; repo: string | null; createdAt: number; updatedAt: number; files: number; busy: boolean; task: string | null; by: string[] };
type Tpl = { kind: BuildBrief['kind']; name: string; blurb: string; files: string[] };
type Repo = { installationId: number; account: string; fullName: string; defaultBranch: string; private: boolean };
type Start = 'chat' | 'template' | 'github' | 'upload';

export const KIND_LABEL: Record<BuildBrief['kind'], string> = { site: 'Website', app: 'Web app', pwa: 'Installable app', python: 'Python', blank: 'Project' };
const KIND_ICON: Record<BuildBrief['kind'], string> = { site: 'globe', app: 'lock', pwa: 'download', python: 'chart', blank: 'make' };

const STARTS: { id: Start; icon: string; title: string; text: string }[] = [
  { id: 'chat', icon: 'chat', title: 'Describe it', text: 'Say what you want. An AI writes the first version while you watch.' },
  { id: 'template', icon: 'layers', title: 'Start from a template', text: 'A site, a web app with sign-in, an installable app or a Python report.' },
  { id: 'github', icon: 'github', title: 'Open a GitHub repository', text: 'Bring in a repository. Each task becomes its own pull request.' },
  { id: 'upload', icon: 'folder', title: 'Use files from your device', text: 'Pick files or a whole folder. Text files only, up to 2 MB.' },
];

/** Builder: make a site, app or script by chatting, see it live, and check every change. */
export function Builder() {
  const [list, setList] = useState<BuildBrief[] | null>(null);
  const [start, setStart] = useState<Start | null>(null);
  useEffect(() => { void get<{ builds: BuildBrief[] }>('/api/builds').then((r) => setList(r.builds), () => setList([])); }, []);

  return (
    <div className="bd-home">
      <div className="page-h">
        <div><h1>Builder</h1><p className="lede">Make a website, app or script by chatting. See it live as it’s written, check every change, and send it to GitHub.</p></div>
      </div>
      <section className="bd-starts" aria-label="Start something new">
        {STARTS.map((s) => (
          <button key={s.id} className="bd-start" onClick={() => setStart(s.id)}>
            <span className="bd-start-ic"><Icon name={s.icon} size={18} /></span>
            <b>{s.title}</b>
            <span className="faint">{s.text}</span>
          </button>
        ))}
      </section>

      <div className="bd-list-h"><h2 className="h2">Your projects</h2>{list && list.length > 0 && <span className="faint">{list.length}</span>}</div>
      {!list ? <HexLoad label="Loading your projects…" /> : list.length === 0 ? (
        <section className="card pad empty-ring"><RestingBee size={88} /><b>Nothing built yet</b><p className="faint">Pick a way to start above. Your first project can be a one-page site in a minute.</p></section>
      ) : (
        <section className="bd-grid">
          {list.map((b) => (
            <Link key={b.id} to={`/make/${b.id}`} className="bd-card">
              <div className="bd-card-top">
                <span className="bd-kind"><Icon name={KIND_ICON[b.kind]} size={14} />{KIND_LABEL[b.kind]}</span>
                {b.busy ? <span className="bd-live"><span className="dot" />Writing</span> : <span className="faint"><When ms={b.updatedAt} /></span>}
              </div>
              <b className="bd-card-name">{b.name}</b>
              <span className="faint bd-card-sub">{b.task ? <><Icon name="branch" size={12} />{b.task}</> : `${b.files} file${b.files === 1 ? '' : 's'}${b.repo ? ` · ${b.repo}` : ''}`}</span>
              <div className="bd-card-by">
                {b.by.slice(0, 4).map((k) => <Logo key={k} of={k} size={20} />)}
                {b.repo && <span className="chip"><Icon name="github" size={12} />GitHub</span>}
              </div>
            </Link>
          ))}
        </section>
      )}
      {start && <NewBuild start={start} onClose={() => setStart(null)} />}
    </div>
  );
}

function NewBuild({ start, onClose }: { start: Start; onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState('');
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [kind, setKind] = useState<Tpl['kind']>('site');
  const [repos, setRepos] = useState<{ connected: boolean; repos: Repo[] } | null>(null);
  const [repo, setRepo] = useState('');
  const [picked, setPicked] = useState<{ files: Record<string, string>; skipped: string[] } | null>(null);
  const [name, setName] = useState('');
  const fileIn = useRef<HTMLInputElement>(null), dirIn = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (start === 'template') void get<{ templates: Tpl[] }>('/api/builds/templates').then((r) => setTpls(r.templates), () => undefined);
    if (start === 'github') void get<{ connected: boolean; repos: Repo[] }>('/api/github/repos').then(setRepos, () => setRepos({ connected: false, repos: [] }));
  }, [start]);

  const go = async () => {
    setBusy(true); setErr('');
    try {
      const r = repos?.repos.find((x) => x.fullName === repo);
      const body = start === 'chat' ? { from: 'chat', ask } : start === 'template' ? { from: 'template', kind, name: name.trim() || undefined }
        : start === 'github' ? { from: 'github', repo: r?.fullName, installationId: r?.installationId } : { from: 'upload', files: picked?.files, name: name.trim() || undefined };
      const { id } = await post<{ id: string }>('/api/builds', body);
      toast({ kind: 'done', title: start === 'chat' ? 'Started: the first version is being written' : 'Project ready' });
      nav(`/make/${id}`);
    } catch (e) { setErr(message(e)); setBusy(false); }
  };
  const pick = async (list: FileList | null) => { if (list?.length) { const p = await readPicked(list); setPicked(p); if (!name) setName(((list[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '').split('/')[0] || ''); } };
  const ready = start === 'chat' ? ask.trim().length > 3 : start === 'template' ? !!kind : start === 'github' ? !!repo : !!picked && Object.keys(picked.files).length > 0;
  const title = STARTS.find((s) => s.id === start)!.title;

  return (
    <Dialog open title={title} onClose={onClose} wide={start === 'template'} footer={<>
      <button className="btn quiet" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!ready || busy} onClick={() => void go()}>{busy ? <Spinner /> : <Icon name={start === 'chat' ? 'send' : 'arrow'} />}{start === 'chat' ? 'Build it' : 'Open it'}</button>
    </>}>
      {start === 'chat' && (
        <label className="bd-field"><span>What should it be?</span>
          <textarea className="input" rows={5} value={ask} onChange={(e) => setAsk(e.target.value)} autoFocus placeholder="A one-page site for a home bakery in Pune: a menu with prices, opening hours and an order form." />
          <small className="faint">Web pages show in a live preview. Python scripts run on your computer through Bridge or in your free cloud box.</small>
        </label>
      )}
      {start === 'template' && (
        <>
          <div className="bd-tpls" role="radiogroup" aria-label="Template">
            {tpls.length === 0 ? <HexLoad label="Loading templates…" rows={2} /> : tpls.map((t) => (
              <button key={t.kind} role="radio" aria-checked={kind === t.kind} className={`bd-tpl${kind === t.kind ? ' on' : ''}`} onClick={() => setKind(t.kind)}>
                <span className="bd-start-ic"><Icon name={KIND_ICON[t.kind]} size={16} /></span>
                <b>{t.name}</b><span className="faint">{t.blurb}</span>
                <span className="bd-tpl-files mono">{t.files.slice(0, 5).join(' · ')}{t.files.length > 5 ? ` +${t.files.length - 5}` : ''}</span>
              </button>
            ))}
          </div>
          <label className="bd-field"><span>Name <small className="faint">(optional)</small></span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
        </>
      )}
      {start === 'github' && (!repos ? <HexLoad label="Looking for repositories…" rows={2} /> : !repos.connected ? (
        <p className="faint">The Hive GitHub App isn’t connected yet. An owner connects it in <Link to="/admin#github">Admin panel → GitHub</Link>, then installs it on the repositories you want.</p>
      ) : repos.repos.length === 0 ? <p className="faint">The Hive GitHub App isn’t installed on any repository yet. Install it on GitHub, then come back.</p> : (
        <label className="bd-field"><span>Repository</span>
          <select className="input" value={repo} onChange={(e) => setRepo(e.target.value)}><option value="">Pick one…</option>{repos.repos.map((r) => <option key={r.fullName} value={r.fullName}>{r.fullName}{r.private ? ' (private)' : ''}</option>)}</select>
          <small className="faint">Text files come in (up to 300 files, 2 MB). Each task you start becomes its own branch and pull request.</small>
        </label>
      ))}
      {start === 'upload' && (
        <>
          <div className="bd-pick">
            <button className="btn ghost" onClick={() => fileIn.current?.click()}><Icon name="doc" />Pick files</button>
            <button className="btn ghost" onClick={() => dirIn.current?.click()}><Icon name="folder" />Pick a folder</button>
            <input ref={fileIn} type="file" multiple hidden onChange={(e) => void pick(e.target.files)} />
            <input ref={dirIn} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={(e) => void pick(e.target.files)} />
          </div>
          {picked && <p className="faint">{Object.keys(picked.files).length} text file{Object.keys(picked.files).length === 1 ? '' : 's'} ready{picked.skipped.length ? `; ${picked.skipped.length} skipped (pictures, build output or too big)` : ''}.</p>}
          {picked && <ul className="bd-picked mono">{Object.keys(picked.files).slice(0, 8).map((p) => <li key={p}>{p}</li>)}{Object.keys(picked.files).length > 8 && <li className="faint">and {Object.keys(picked.files).length - 8} more</li>}</ul>}
          <label className="bd-field"><span>Name <small className="faint">(optional)</small></span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
        </>
      )}
      {err && <p className="err-text" role="alert">{err}</p>}
    </Dialog>
  );
}
