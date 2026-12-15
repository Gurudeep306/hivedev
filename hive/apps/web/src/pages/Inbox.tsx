import { RestingBee } from '../ui/Bees';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { message, post } from '../api';
import { useLive } from '../live';
import { St } from '../ui/icons';
import { ago, Banner, HexLoad, Spinner, useToast, When } from '../ui/kit';
import { useLoad } from './Settings';

export type InboxItem = {
  id: string; runId: string | null; projectId: string | null; kind: 'notify' | 'question' | 'review'; topic: string; title: string; body: string | null;
  options: { id: string; label: string; tone?: 'primary' | 'danger' }[]; state: string; answer: string | null; note: string | null; answeredAt: number | null; expiresAt: number | null; at: number;
};

const KIND: Record<InboxItem['kind'], string> = { notify: 'For your information', question: 'Question', review: 'Needs your review' };

/** One card. Answering is final; closing it without choosing counts as "no" (cancelled), never as yes. */
export function InboxCard({ item, onDone, focus }: { item: InboxItem; onDone: () => void; focus?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string>();
  const [note, setNote] = useState('');
  const open = item.state === 'open';
  const send = async (optionId: string | null) => {
    setBusy(optionId ?? 'none');
    try { await post(`/api/inbox/${item.id}/answer`, { optionId, note: note.trim() || undefined }); onDone(); } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(undefined); }
  };
  return (
    <article className="inbox-card" aria-label={item.title} data-focus={focus || undefined}>
      <div className="row gap6" style={{ justifyContent: 'space-between' }}>
        <span className="faint" style={{ fontSize: 12 }}><St kind={item.kind === 'notify' ? 'done' : open ? 'need' : 'done'} /> {KIND[item.kind]}{item.runId && <> · <Link to={`/runs/${item.runId}`}>run</Link></>}</span>
        <span className="faint" style={{ fontSize: 12 }}><When ms={item.at} />{open && item.expiresAt ? ` · answers “no” by itself ${ago(item.expiresAt).replace(' ago', '').replace('just now', 'soon')}` : ''}</span>
      </div>
      <b>{item.title}</b>
      {item.body && <p className="faint" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{item.body}</p>}
      {open ? (
        item.kind === 'notify' ? <div className="opts"><button className="btn quiet sm" disabled={!!busy} onClick={() => void send(null)}>Mark read</button></div> : (
          <>
            {item.kind === 'review' && item.topic !== 'permission' && <input className="input" aria-label="Note (optional)" placeholder="Note (optional, goes with your answer)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />}
            <div className="opts">
              {item.options.map((o) => <button key={o.id} className={`btn ${o.tone === 'primary' ? 'primary' : o.tone === 'danger' ? 'quiet danger' : 'ghost'} sm`} disabled={!!busy} onClick={() => void send(o.id)}>{busy === o.id && <Spinner />}{o.label}</button>)}
            </div>
          </>
        )
      ) : <p className="faint" style={{ margin: 0, fontSize: 13 }}>{item.state === 'answered' ? `Answered: ${item.options.find((o) => o.id === item.answer)?.label ?? item.answer}` : item.state === 'cancelled' ? `Closed without an answer${item.note ? ` (${item.note})` : ''}: counted as no.` : 'Read'}{item.note && item.state === 'answered' ? ` · “${item.note}”` : ''}</p>}
    </article>
  );
}

export function Inbox() {
  const [all, setAll] = useState(false);
  const { data, err, reload } = useLoad<{ items: InboxItem[]; counts: { open: number; needsYou: number } }>(`/api/inbox?state=${all ? 'all' : 'open'}`);
  const [at, setAt] = useState(0);
  useLive(useCallback((t) => { if (t === 'inbox.new' || t === 'inbox.answered') reload(); }, [reload]));
  const items = data?.items ?? [];
  // Keyboard: j/k to move, a to approve (first primary option), d to decline (a danger option or "cancelled").
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'j') setAt((x) => Math.min(items.length - 1, x + 1));
      else if (e.key === 'k') setAt((x) => Math.max(0, x - 1));
      else if (e.key === 'a' || e.key === 'd') {
        const it = items[at];
        if (!it || it.state !== 'open' || it.kind === 'notify') return;
        const o = e.key === 'a' ? it.options.find((x) => x.tone === 'primary') : it.options.find((x) => x.tone === 'danger');
        if (e.key === 'a' && !o) return;
        void post(`/api/inbox/${it.id}/answer`, { optionId: o?.id ?? null }).then(reload, () => undefined);
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [items, at, reload]);
  useEffect(() => { document.querySelectorAll('.inbox-card')[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  if (err) return <Banner kind="warn" title="Couldn’t load your Inbox">{err}</Banner>;
  return (
    <>
      <div className="page-h">
        <div><h1>Inbox</h1><p className="lede">Questions, approvals and news from your runs. Each card is answered once; a card that times out counts as “no”.</p></div>
        <div className="row gap6">
          <button className="btn quiet" onClick={() => void post('/api/inbox/read-all').then(reload)}>Mark notes read</button>
          <button className="btn ghost" onClick={() => setAll(!all)}>{all ? 'Only open' : 'Show answered too'}</button>
        </div>
      </div>
      {!data ? <HexLoad label="Loading…" /> : items.length === 0 ? (
        <section className="card pad empty-ring"><RestingBee /><b>Nothing needs you</b><p className="faint">When a run has a question or something to approve, it shows up here{'Notification' in window ? ', and on your phone if you turn on notifications in Settings' : ''}.</p></section>
      ) : (
        <section className="card" style={{ padding: 0 }}>
          <p className="faint pad-x" style={{ fontSize: 12, margin: '10px 0 0' }}>Keys: j / k move · a approve · d decline</p>
          {items.map((it, i) => <InboxCard key={it.id} item={it} onDone={reload} focus={i === at} />)}
        </section>
      )}
    </>
  );
}
