import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { get, message } from '../api';
import { split, type Artifact } from '../chat/artifacts';
import { Panel } from '../chat/Panel';
import { Mark } from '../ui/icons';
import { Body, Sources } from './Chat';

type Msg = { id: string; role: 'user' | 'assistant'; text: string; at: number; meta: { source?: string; sources?: { title: string; url: string }[]; files?: string[] } | null };

/** A chat someone shared: read-only, no sign-in. */
export function Shared() {
  const { token } = useParams();
  const [data, setData] = useState<{ chat: { title: string; updatedAt: number }; messages: Msg[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  useEffect(() => { get<typeof data>(`/api/shared/${token}`).then((r) => { setData(r); document.title = `${r!.chat.title} · Hive`; }, (e) => setErr(message(e))); }, [token]);
  const arts = useMemo(() => (data?.messages ?? []).flatMap((m) => (m.role === 'assistant' ? split(m.text, m.id) : [])).flatMap((s) => (s.type === 'art' ? [s.art] : [])) as Artifact[], [data]);
  const current = arts.find((a) => a.key === open) ?? null;
  return (
    <div className="shared">
      <header className="shared-bar"><Link to="/" className="shared-brand"><Mark size={22} /><b>Hive</b></Link><span className="faint">A shared chat · read-only</span><span className="grow" /><Link className="btn primary sm" to="/">Try Hive</Link></header>
      <div className={`chat${current ? ' with-panel' : ''}${full ? ' panel-full' : ''}`}>
        <main className="chat-main" id="main">
          <div className="chat-scroll">
            <div className="chat-log">
              {err ? <div className="card pad"><h1 className="card-t">This link doesn’t work</h1><p className="faint">{err}</p></div> : !data ? <div className="cl-loading" aria-label="Loading"><i /><i /><i /></div> : (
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
        {current && <Panel versions={arts.filter((a) => a.kind === current.kind)} current={current} onPick={(a) => setOpen(a.key)} onClose={() => { setOpen(null); setFull(false); }} full={full} setFull={setFull} />}
      </div>
    </div>
  );
}
