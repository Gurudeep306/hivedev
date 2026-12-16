import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, get, message } from '../api';
import { split, type Artifact } from '../chat/artifacts';
import { Panel } from '../chat/Panel';
import { Icon, Mark } from '../ui/icons';
import { Body, Sources } from './Chat';

type Msg = { id: string; role: 'user' | 'assistant'; text: string; at: number; meta: { source?: string; sources?: { title: string; url: string }[]; files?: string[] } | null };

/** A chat someone shared: read-only, no sign-in. */
export function Shared() {
  const { token } = useParams();
  const [data, setData] = useState<{ chat: { title: string; updatedAt: number }; messages: Msg[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  const shown = (r: NonNullable<typeof data>) => { setData(r); setLocked(null); document.title = `${r.chat.title} · Hive`; };
  useEffect(() => { get<NonNullable<typeof data>>(`/api/shared/${token}`).then(shown, (e) => (e instanceof ApiError && e.status === 401 ? setLocked('') : setErr(message(e)))); }, [token]);
  // A link behind a password: the password goes in a header, never in the address.
  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch(`/api/shared/${token}`, { headers: { 'x-hive': '1', 'x-share-password': pass } });
    const body = await r.json().catch(() => ({}));
    if (r.ok) shown(body); else setLocked(body?.message ?? 'That didn’t work.');
  };
  const arts = useMemo(() => (data?.messages ?? []).flatMap((m) => (m.role === 'assistant' ? split(m.text, m.id) : [])).flatMap((s) => (s.type === 'art' ? [s.art] : [])) as Artifact[], [data]);
  const current = arts.find((a) => a.key === open) ?? null;
  return (
    <div className="shared">
      <header className="shared-bar"><Link to="/" className="shared-brand"><Mark size={22} /><b>Hive</b></Link><span className="faint">A shared chat · read-only</span><span className="grow" /><Link className="btn primary sm" to="/">Try Hive</Link></header>
      <div className={`chat${current ? ' with-panel' : ''}${full ? ' panel-full' : ''}`}>
        <main className="chat-main" id="main">
          <div className="chat-scroll">
            <div className="chat-log">
              {locked !== null ? (
                <form className="card pad sh-lock" onSubmit={(e) => void unlock(e)}>
                  <h1 className="card-t"><Icon name="lock" size={18} />This chat needs a password</h1>
                  <p className="faint">Ask the person who shared it.</p>
                  <input className="input" type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Password" aria-invalid={!!locked || undefined} aria-describedby={locked ? 'sh-err' : undefined} />
                  {locked && <p id="sh-err" className="sh-err" role="alert">{locked}</p>}
                  <button className="btn primary" disabled={!pass}>Open</button>
                </form>
              ) : err ? <div className="card pad"><h1 className="card-t">This link doesn’t work</h1><p className="faint">{err}</p></div> : !data ? <div className="cl-loading" aria-label="Loading"><i /><i /><i /></div> : (
                <>
                  <h1 className="shared-title">{data.chat.title}</h1>
                  {data.messages.map((m) => m.role === 'user'
                    ? <div key={m.id} className="msg you"><div className="bubble">{m.text}</div></div>
                    : <div key={m.id} className="msg bot">{m.meta?.sources && <Sources list={m.meta.sources} />}<Body text={m.text} id={m.id} open={open} onOpen={setOpen} sources={m.meta?.sources} />{m.meta?.source && <div className="msg-acts"><span className="msg-by">{m.meta.source}</span></div>}</div>)}
                </>
              )}
            </div>
          </div>
        </main>
        {current && <Panel versions={arts.filter((a) => a.kind === current.kind)} all={arts} current={current} onPick={(a) => setOpen(a.key)} onClose={() => { setOpen(null); setFull(false); }} full={full} setFull={setFull} />}
      </div>
    </div>
  );
}
