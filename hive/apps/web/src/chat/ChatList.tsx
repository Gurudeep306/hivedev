import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { del, get, message, patch, put } from '../api';
import { Icon } from '../ui/icons';
import { Dialog, Field, useToast } from '../ui/kit';

export type ChatRow = { id: string; title: string; pinned: boolean; folder: string | null; shared?: boolean; updatedAt: number; createdAt: number; snippet?: string | null };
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
  const [folder, setFolder] = useState('');
  const [found, setFound] = useState<ChatRow[] | null>(null);
  // Project memory: notes every chat in a folder starts from.
  const [notesOf, setNotesOf] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const toast = useToast();
  useEffect(() => { if (notesOf) { setNotes(''); get<{ text: string }>(`/api/chat/folders/${encodeURIComponent(notesOf)}/notes`).then((r) => setNotes(r.text), () => undefined); } }, [notesOf]);
  const saveNotes = async () => {
    if (!notesOf) return;
    try { await put(`/api/chat/folders/${encodeURIComponent(notesOf)}/notes`, { text: notes }); toast({ kind: 'done', title: `Notes saved for ${notesOf}` }); setNotesOf(null); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); }
  };
  const nav = useNavigate();
  const { id: openId } = useParams();
  const load = useCallback(() => { get<{ chats: ChatRow[] }>('/api/chats').then((r) => setRows(r.chats), () => setRows([])); }, []);
  useEffect(() => { load(); addEventListener('hive:chats', load); return () => removeEventListener('hive:chats', load); }, [load]);
  // Two letters or more: search every message on the server, not just titles.
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return; }
    const t = setTimeout(() => { get<{ chats: ChatRow[] }>(`/api/chats?q=${encodeURIComponent(q.trim())}`).then((r) => setFound(r.chats), () => setFound([])); }, 220);
    return () => clearTimeout(t);
  }, [q]);
  const folders = useMemo(() => [...new Set((rows ?? []).map((r) => r.folder).filter(Boolean) as string[])].sort(), [rows]);

  const groups = useMemo(() => {
    if (found) return found.length ? [['Results', found]] as [string, ChatRow[]][] : [];
    const f = (rows ?? []).filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()));
    const out: [string, ChatRow[]][] = [];
    const byFolder = new Map<string, ChatRow[]>();
    for (const r of f) if (r.folder && !r.pinned) byFolder.set(r.folder, [...(byFolder.get(r.folder) ?? []), r]);
    for (const r of f.filter((x) => x.pinned)) { const last = out.at(-1); if (last) last[1].push(r); else out.push(['Pinned', [r]]); }
    for (const [name, list] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) out.push([`📁 ${name}`, list]);
    for (const r of f.filter((x) => !x.pinned && !x.folder)) {
      const g = group(r.updatedAt);
      const last = out.at(-1);
      if (last && last[0] === g) last[1].push(r); else out.push([g, [r]]);
    }
    return out;
  }, [rows, q, found]);

  const save = async () => { if (!rename || !name.trim()) return; await patch(`/api/chats/${rename.id}`, { title: name.trim(), folder: folder.trim() || null }); setRename(null); load(); };
  const remove = async () => { if (!drop) return; await del(`/api/chats/${drop.id}`); if (openId === drop.id) nav('/'); setDrop(null); load(); };

  return (
    <div className="chat-list">
      {(rows?.length ?? 0) > 0 && (
        <label className="cl-search"><Icon name="search" /><span className="sr-only">Search chats</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats…" /></label>
      )}
      {rows === null ? <div className="cl-skel" aria-label="Loading chats">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>
        : rows.length === 0 ? <p className="cl-empty">Your chats will show up here.</p>
        : groups.length === 0 ? <p className="cl-empty">No chat matches “{q}”.</p>
        : groups.map(([g, list]) => (
          <section key={g} aria-label={g}>
            {g.startsWith('📁 ')
              ? <div className="nav-label cl-folder"><Icon name="folder2" size={12} /> {g.slice(3)}<button type="button" className="btn quiet icon-only" aria-label={`Project notes for ${g.slice(3)}`} title="Project notes: every chat in this folder knows them" onClick={() => setNotesOf(g.slice(3))}><Icon name="brain" size={14} /></button></div>
              : <div className="nav-label">{g}</div>}
            {list.map((r) => (
              <div key={r.id} className="cl-row">
                <NavLink to={`/c/${r.id}`} className={({ isActive }) => (isActive ? 'on' : undefined)} title={r.title} onClick={onNavigate}>{r.title}{r.snippet && <small className="cl-snip">{r.snippet}</small>}</NavLink>
                <span className="cl-acts">
                  <button className="btn quiet icon-only" aria-label={r.pinned ? `Unpin ${r.title}` : `Pin ${r.title}`} onClick={async () => { await patch(`/api/chats/${r.id}`, { pinned: !r.pinned }); load(); }}><Icon name="pin" size={14} /></button>
                  <button className="btn quiet icon-only" aria-label={`Rename or file ${r.title}`} onClick={() => { setName(r.title); setFolder(r.folder ?? ''); setRename(r); }}><Icon name="edit" size={14} /></button>
                  <button className="btn quiet icon-only" aria-label={`Delete ${r.title}`} onClick={() => setDrop(r)}><Icon name="trash" size={14} /></button>
                </span>
              </div>
            ))}
          </section>
        ))}
      <Dialog open={!!rename} title="Rename or file this chat" onClose={() => setRename(null)} footer={<><button className="btn ghost" onClick={() => setRename(null)}>Cancel</button><button className="btn primary" onClick={() => void save()}>Save</button></>}>
        <form className="stack16" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field id="chat-name" label="Name"><input id="chat-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus /></Field>
          <Field id="chat-folder" label="Folder" hint="Chats in a folder sit together in the menu. Leave empty for none."><input id="chat-folder" className="input" list="chat-folders" value={folder} onChange={(e) => setFolder(e.target.value)} maxLength={60} placeholder="School, Work, Ideas…" /></Field>
          <datalist id="chat-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          <button type="submit" hidden />
        </form>
      </Dialog>
      <Dialog open={!!notesOf} title={`Project notes · ${notesOf ?? ''}`} onClose={() => setNotesOf(null)} footer={<><button className="btn ghost" onClick={() => setNotesOf(null)}>Cancel</button><button className="btn primary" onClick={() => void saveNotes()}>Save notes</button></>}>
        <Field id="proj-notes" label="What every chat in this folder should know" hint={`Goals, facts, names, how you like answers. Every chat in “${notesOf ?? ''}” reads these first. ${notes.length}/8000`}>
          <textarea id="proj-notes" className="input" rows={8} value={notes} maxLength={8000} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Final-year project on bee navigation. Use APA citations. My guide is Dr. Rao." />
        </Field>
      </Dialog>
      <Dialog open={!!drop} title="Delete this chat?" onClose={() => setDrop(null)} footer={<><button className="btn ghost" onClick={() => setDrop(null)}>Keep it</button><button className="btn primary danger" onClick={() => void remove()}>Delete chat</button></>}>
        <p>“{drop?.title}” and everything Scout made in it will be gone for good.</p>
      </Dialog>
    </div>
  );
}
