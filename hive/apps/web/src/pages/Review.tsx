import { RestingBee } from '../ui/Bees';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { message, post } from '../api';
import { useLive } from '../live';
import { HoldButton } from '../ui/Hold';
import { St } from '../ui/icons';
import { Banner, HexLoad, Spinner, useToast } from '../ui/kit';
import { useCrumb } from '../ui/crumb';
import { useLoad } from './Settings';
import type { InboxItem } from './Inbox';

type File = { path: string; status: string; added: number; removed: number; patch: string };
type Finding = { severity: string; file: string; line: number; message: string };
type Detail = {
  run: { id: string; title: string; state: string; stage: string; prNumber: number | null; masterAgent: string | null; masterName?: string | null; branch: string;
    review: { reviewer: string | null; reviewerName?: string | null; summary: string; findings: Finding[] } | null;
    readiness: { score: number; reasons: { ok: boolean; text: string }[] } | null;
    ci: { checks: { name: string; conclusion: string | null; url: string }[]; rounds: number } | null;
    guard: { hits: { detail: string; file: string }[]; approved?: boolean } | null };
  mine: boolean; inbox: InboxItem[]; receipt: Record<string, unknown> | null;
};

/** One file's patch, with the reviewer's findings under the lines they point at. */
function Patch({ file, findings }: { file: File; findings: Finding[] }) {
  const rows = useMemo(() => {
    const out: { key: string; cls: string; text: string; at: number | null }[] = [];
    let n = 0;
    file.patch.split('\n').forEach((l, i) => {
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
      if (h) { n = Number(h[1]); out.push({ key: `h${i}`, cls: 'hunk', text: l, at: null }); return; }
      if (l.startsWith('+')) { out.push({ key: `l${i}`, cls: 'add', text: l, at: n }); n++; }
      else if (l.startsWith('-')) out.push({ key: `l${i}`, cls: 'del', text: l, at: null });
      else if (l !== '') { out.push({ key: `l${i}`, cls: '', text: l, at: n }); n++; }
    });
    return out;
  }, [file.patch]);
  const placed = new Set<Finding>();
  const at = (line: number | null) => line == null ? [] : findings.filter((f) => f.line === line && !placed.has(f) && placed.add(f));
  const rest = () => findings.filter((f) => !placed.has(f));
  return (
    <section className="card" style={{ padding: 0, overflow: 'hidden' }} aria-label={file.path}>
      <div className="card-h pad-x" style={{ paddingTop: 10, paddingBottom: 10 }}>
        <b className="mono" style={{ fontSize: 13 }}>{file.path}</b>
        <span className="faint" style={{ fontSize: 12 }}>{file.status !== 'modified' && `${file.status} · `}<span style={{ color: 'oklch(0.72 0.15 150)' }}>+{file.added}</span> <span style={{ color: 'var(--red)' }}>−{file.removed}</span></span>
      </div>
      <div style={{ paddingBottom: 8 }}>
        {file.patch ? rows.map((r) => (
          <div key={r.key}>
            <div className={`diffline ${r.cls}`}>{r.text}</div>
            {at(r.at).map((f, i) => <div key={i} className={`finding ${f.severity}`}><b>{f.severity}</b> · {f.message}</div>)}
          </div>
        )) : <p className="faint pad-x" style={{ margin: 0 }}>No text diff (binary or too large).</p>}
        {rest().map((f, i) => <div key={`r${i}`} className={`finding ${f.severity}`}><b>{f.severity}</b>{f.line ? ` · line ${f.line}` : ''} · {f.message}</div>)}
      </div>
    </section>
  );
}

export function ReviewDeck() {
  const { id = '' } = useParams();
  const toast = useToast();
  const nav = useNavigate();
  const d = useLoad<Detail>(`/api/runs/${id}`);
  const diff = useLoad<{ files: File[]; truncated: boolean; source: string }>(`/api/runs/${id}/diff`);
  const [sel, setSel] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string>();
  useLive(useCallback((t, data) => { if ((t.startsWith('run.') && t !== 'run.event') || t.startsWith('inbox.') || (t === 'run.event' && (data as { runId?: string })?.runId === id)) d.reload(); }, [d.reload, id]));
  const files = diff.data?.files ?? [];
  // j/k move between files.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'j') setSel((s) => Math.min(files.length - 1, s + 1));
      if (e.key === 'k') setSel((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [files.length]);

  useCrumb(d.data ? `Review: ${d.data.run.title}` : null);
  if (d.err) return <Banner kind="warn" title="Couldn’t load this run">{d.err}</Banner>;
  if (!d.data) return <HexLoad label="Loading the Review Deck…" />;
  const r = d.data.run;
  const card = d.data.inbox.find((i) => i.topic === 'merge');
  const findings = r.review?.findings ?? [];
  const answer = async (optionId: string) => {
    if (!card) return;
    setBusy(optionId);
    try {
      await post(`/api/inbox/${card.id}/answer`, { optionId, note: note.trim() || undefined });
      toast({ kind: 'done', title: optionId === 'merge' ? 'Merging…' : optionId === 'changes' ? 'Sent to the Master' : 'Closed' });
      if (optionId !== 'changes') nav(`/runs/${id}`);
      else { setNote(''); d.reload(); }
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  const file = files[sel];

  return (
    <>
      <div className="page-h">
        <div>
          <p className="back"><Link to={`/runs/${id}`}>← Run</Link>{r.prNumber != null && <> · pull request #{r.prNumber}</>}</p>
          <h1>Review: {r.title}</h1>
          <p className="lede">{files.length ? <>{files.length} file{files.length === 1 ? '' : 's'} changed by {r.masterName ?? r.masterAgent ?? 'the Master'}{r.review?.reviewerName ? `, reviewed by ${r.review.reviewerName}` : ''}. <span className="faint"><kbd>J</kbd> <kbd>K</kbd> move between files.</span></> : 'Nothing has been pushed yet.'}</p>
          {diff.data?.source === 'github' && <p className="faint" style={{ marginTop: 0 }}>Read from the pull request on GitHub: your Bridge is away.</p>}
        </div>
        {r.readiness && <div style={{ textAlign: 'right' }}><div className="score">{r.readiness.score}<span className="faint" style={{ fontSize: 16 }}>/100</span></div><small className="faint">merge-readiness</small></div>}
      </div>

      <div className="review-grid">
        {(diff.err || (diff.data && files.length === 0)) ? (
          <section className="card pad empty-ring"><RestingBee /><b>Nothing to review yet</b><p className="faint">{diff.err ? `${diff.err} ` : ''}The changed files and the reviewer’s notes show here once the Master pushes.</p></section>
        ) : (
        <div className="deck">
          <nav className="files card pad" aria-label="Files">
            {!diff.data && !diff.err && <Spinner />}
            {files.map((f, i) => {
              const n = findings.filter((x) => x.file === f.path).length;
              return <button key={f.path} className={i === sel ? 'on' : ''} onClick={() => setSel(i)} aria-current={i === sel || undefined}>{f.path}{n > 0 && <span className="chip warn" style={{ marginLeft: 6 }}>{n}</span>}</button>;
            })}
          </nav>
          <div className="vstack">
            {diff.data?.truncated && <Banner kind="info" title="Large change">Only part of the diff is shown.</Banner>}
            {file && <Patch file={file} findings={findings.filter((x) => x.file === file.path)} />}
          </div>
        </div>
        )}

        <aside className="vstack">
          <section className="card pad">
            <h2 className="h2" style={{ marginTop: 0 }}>Decide</h2>
            {card && d.data.mine ? (
              <div className="vstack" style={{ gap: 10 }}>
                <HoldButton label="Hold to merge" holding="Keep holding to merge…" onConfirm={() => void answer('merge')} disabled={!!busy} />
                <textarea className="input" rows={3} aria-label="What should change" placeholder="What should change? (for “Ask for changes”)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                <div className="row gap6">
                  <button className="btn ghost sm" disabled={!!busy || !note.trim()} onClick={() => void answer('changes')}>{busy === 'changes' && <Spinner />}Ask for changes</button>
                  <button className="btn quiet danger sm" disabled={!!busy} onClick={() => void answer('close')}>{busy === 'close' && <Spinner />}Close</button>
                </div>
              </div>
            ) : <p className="faint" style={{ margin: 0 }}>{r.state === 'done' ? 'Merged.' : !d.data.mine ? 'Only the person who started this run decides.' : `Nothing to decide right now: the run is at ${r.stage} (${r.state}).`}</p>}
          </section>
          {r.readiness && <section className="card pad"><h2 className="h2" style={{ marginTop: 0 }}>Why {r.readiness.score}</h2>{r.readiness.reasons.map((x, i) => <div key={i} style={{ fontSize: 13 }}><St kind={x.ok ? 'done' : 'need'} /> {x.text}</div>)}</section>}
          {r.review && <section className="card pad"><h2 className="h2" style={{ marginTop: 0 }}>Review</h2><p style={{ margin: 0, fontSize: 13 }}>{r.review.summary}</p>
            {findings.length > 0 && <ul style={{ paddingLeft: 18, fontSize: 13 }}>{findings.map((f, i) => <li key={i}><b>{f.severity}</b> <button className="linkish mono" onClick={() => { const n = files.findIndex((x) => x.path === f.file); if (n >= 0) setSel(n); }}>{f.file}{f.line ? `:${f.line}` : ''}</button> {f.message}</li>)}</ul>}
          </section>}
          {r.ci && <section className="card pad"><h2 className="h2" style={{ marginTop: 0 }}>CI</h2>{r.ci.checks.length ? r.ci.checks.map((c) => <div key={c.name} style={{ fontSize: 13 }}><St kind={c.conclusion === 'success' ? 'done' : 'fail'} /> {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name}</div>) : <span className="faint">No checks reported</span>}</section>}
          {r.guard && r.guard.hits.length > 0 && <section className="card pad"><h2 className="h2" style={{ marginTop: 0 }}>Test guard</h2>{r.guard.hits.map((h, i) => <div key={i} style={{ fontSize: 13 }}><St kind="warn" /> {h.detail}</div>)}{r.guard.approved && <small className="faint">Approved by you</small>}</section>}
        </aside>
      </div>
    </>
  );
}
