import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { del, get, patch } from '../api';
import { Icon } from '../ui/icons';
import { Dialog } from '../ui/kit';

export type ChatRow = { id: string; title: string; pinned: boolean; updatedAt: number; createdAt: number };
/** Tells the sidebar to reload the list (a chat was made, renamed or answered). */
export const chatsChanged = () => dispatchEvent(new Event('hive:chats'));

const DAY = 86_400_000;
function group(t: number) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (t >= start.getTime()) return 'Today';
  if (t >= start.getTime() - DAY) return 'Yesterday';
  if (t >= start.getTime() - 7 * DAY) return 'Previous 7 days';
  if (t >= start.getTime() - 30 * DAY) return 'Previous 30 days';
  return 'Older';
}

/** The chat history in the sidebar: search, pinned first, then by day. */
export function ChatList({ onNavigate }: { onNavigate?: () => void }) {
  const [rows, setRows] = useState<ChatRow[] | null>(null);
  const [q, setQ] = useState('');
  const [rename, setRename] = useState<ChatRow | null>(null);
  const [drop, setDrop] = useState<ChatRow | null>(null);
  const [name, setName] = useState('');
  const nav = useNavigate();
  const { id: openId } = useParams();
  const load = useCallback(() => { get<{ chats: ChatRow[] }>('/api/chats').then((r) => setRows(r.chats), () => setRows([])); }, []);
  useEffect(() => { load(); addEventListener('hive:chats', load); return () => removeEventListener('hive:chats', load); }, [load]);

  const groups = useMemo(() => {
    const f = (rows ?? []).filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()));
    const out: [string, ChatRow[]][] = [];
    for (const r of f) {
      const g = r.pinned ? 'Pinned' : group(r.updatedAt);
      const last = out.at(-1);
      if (last && last[0] === g) last[1].push(r); else out.push([g, [r]]);
    }
    return out;
  }, [rows, q]);

  const save = async () => { if (!rename || !name.trim()) return; await patch(`/api/chats/${rename.id}`, { title: name.trim() }); setRename(null); load(); };
  const remove = async () => { if (!drop) return; await del(`/api/chats/${drop.id}`); if (openId === drop.id) nav('/'); setDrop(null); load(); };

  return (
    <div className="chat-list">
      {(rows?.length ?? 0) > 6 && (
        <label className="cl-search"><Icon name="search" /><span className="sr-only">Search chats</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats…" /></label>
      )}
      {rows === null ? <div className="cl-skel" aria-label="Loading chats">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>
        : rows.length === 0 ? <p className="cl-empty">Your chats will show up here.</p>
        : groups.length === 0 ? <p className="cl-empty">No chat matches “{q}”.</p>
        : groups.map(([g, list]) => (
          <section key={g} aria-label={g}>
            <div className="nav-label">{g}</div>
            {list.map((r) => (
              <div key={r.id} className="cl-row">
                <NavLink to={`/c/${r.id}`} className={({ isActive }) => (isActive ? 'on' : undefined)} title={r.title} onClick={onNavigate}>{r.title}</NavLink>
                <span className="cl-acts">
                  <button className="btn quiet icon-only" aria-label={r.pinned ? `Unpin ${r.title}` : `Pin ${r.title}`} onClick={async () => { await patch(`/api/chats/${r.id}`, { pinned: !r.pinned }); load(); }}><Icon name="pin" size={14} /></button>
                  <button className="btn quiet icon-only" aria-label={`Rename ${r.title}`} onClick={() => { setName(r.title); setRename(r); }}><Icon name="edit" size={14} /></button>
                  <button className="btn quiet icon-only" aria-label={`Delete ${r.title}`} onClick={() => setDrop(r)}><Icon name="trash" size={14} /></button>
                </span>
              </div>
            ))}
          </section>
        ))}
      <Dialog open={!!rename} title="Rename chat" onClose={() => setRename(null)} footer={<><button className="btn ghost" onClick={() => setRename(null)}>Cancel</button><button className="btn primary" onClick={() => void save()}>Save name</button></>}>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}><label className="sr-only" htmlFor="chat-name">Name</label><input id="chat-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus /></form>
      </Dialog>
      <Dialog open={!!drop} title="Delete this chat?" onClose={() => setDrop(null)} footer={<><button className="btn ghost" onClick={() => setDrop(null)}>Keep it</button><button className="btn primary danger" onClick={() => void remove()}>Delete chat</button></>}>
        <p>“{drop?.title}” and everything Scout made in it will be gone for good.</p>
      </Dialog>
    </div>
  );
}
