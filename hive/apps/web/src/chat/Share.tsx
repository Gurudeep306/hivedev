import { useEffect, useState } from 'react';
import { del, message, post } from '../api';
import { Dialog, useToast } from '../ui/kit';
import { Icon } from '../ui/icons';

export type ShareState = { url: string | null; expiresAt: number | null; locked: boolean };
type Days = 0 | 1 | 7 | 30;
const DAYS: [Days, string][] = [[0, 'Never'], [1, '1 day'], [7, '7 days'], [30, '30 days']];
const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Share a chat: a read-only link that can expire and can need a password. Files you added never go with it. */
export function ShareDialog({ open, chatId, state, onClose, onChange }: { open: boolean; chatId: string; state: ShareState; onClose: () => void; onChange: (s: ShareState) => void }) {
  const toast = useToast();
  const [days, setDays] = useState<Days>(0);
  const [pass, setPass] = useState('');
  const [usePass, setUsePass] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setPass(''); setUsePass(state.locked); setDays(0); } }, [open, state.locked]);
  const link = state.url ? location.origin + state.url : '';

  const save = async () => {
    if (usePass && !state.locked && pass.length < 4) { toast({ kind: 'fail', title: 'Use a password of at least 4 characters' }); return; }
    setBusy(true);
    try {
      const body: Record<string, unknown> = { days: days || null };
      if (!usePass) body.password = null; else if (pass) body.password = pass;
      const r = await post<{ chat: { shareUrl: string; shareExpiresAt: number | null; shareLocked: boolean } }>(`/api/chats/${chatId}/share`, body);
      onChange({ url: r.chat.shareUrl, expiresAt: r.chat.shareExpiresAt, locked: r.chat.shareLocked });
      const copied = await navigator.clipboard.writeText(location.origin + r.chat.shareUrl).then(() => true, () => false);
      toast({ kind: 'done', title: state.url ? 'Link updated' : copied ? 'Link made and copied' : 'Link made' });
      setPass('');
    } catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };
  const stop = async () => {
    setBusy(true);
    try { await del(`/api/chats/${chatId}/share`); onChange({ url: null, expiresAt: null, locked: false }); onClose(); toast({ kind: 'done', title: 'Link turned off' }); }
    catch (e) { toast({ kind: 'fail', title: message(e) }); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} title="Share this chat" onClose={onClose} footer={<>
      {state.url ? <button className="btn ghost" disabled={busy} onClick={() => void stop()}>Stop sharing</button> : <button className="btn ghost" onClick={onClose}>Cancel</button>}
      <button className="btn primary" disabled={busy} onClick={() => void save()}>{state.url ? 'Update link' : 'Make a link'}</button>
    </>}>
      <div className="sh-body">
        <p>Anyone with the link can read this chat and see what Scout made. Files you added stay private.</p>
        {state.url && (
          <div className="sh-link">
            <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Share link" />
            <button type="button" className="btn ghost icon-only" aria-label="Copy link" onClick={() => { void navigator.clipboard.writeText(link); toast({ kind: 'done', title: 'Link copied' }); }}><Icon name="copy" /></button>
          </div>
        )}
        {state.url && <p className="faint sh-now">{state.expiresAt ? `Works until ${when(state.expiresAt)}` : 'Works until you stop sharing'}{state.locked ? ' · needs the password' : ''}</p>}
        <div className="sh-row">
          <span id="sh-exp">{state.url ? 'New expiry' : 'Link stops working'}</span>
          <div className="seg" role="radiogroup" aria-labelledby="sh-exp">
            {DAYS.map(([d, label]) => <button key={d} type="button" role="radio" aria-checked={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{label}</button>)}
          </div>
        </div>
        <label className="sh-check"><input type="checkbox" checked={usePass} onChange={(e) => setUsePass(e.target.checked)} />Ask for a password</label>
        {usePass && <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={state.locked ? 'Type a new one to change it' : 'At least 4 characters'} aria-label="Password for the link" />}
      </div>
    </Dialog>
  );
}

// ---------- export a whole chat ----------
export type ExportMsg = { role: 'user' | 'assistant'; text: string; at: number; meta?: { source?: string } | null };
/** The chat as Markdown: who said what, with what each reply made left as its fenced blocks. File contents you added stay out. */
export function chatMarkdown(title: string, msgs: ExportMsg[]) {
  const clean = (t: string) => t.replace(/\n\n<file name="[^"]*">[\s\S]*?<\/file>/g, '').trim();
  return `# ${title}\n\n${msgs.map((m) => `## ${m.role === 'user' ? 'You' : m.meta?.source ?? 'AI'}\n\n${clean(m.text)}`).join('\n\n')}\n`;
}
export async function exportChat(kind: 'md' | 'pdf' | 'docx', title: string, msgs: ExportMsg[]) {
  const [{ download, fileSafe }, md] = [await import('./artifacts'), chatMarkdown(title, msgs)];
  const name = fileSafe(title);
  if (kind === 'md') return download(`${name}.md`, md, 'text/markdown');
  if (kind === 'docx') {
    const [D, { toDocx }] = await Promise.all([import('docx'), import('./docx')]);
    return download(`${name}.docx`, await toDocx(D, title, md.replace(/^# .*\n\n/, '')));
  }
  const [{ mdHtml }, { printHtml }] = await Promise.all([import('./Markdown'), import('./print')]);
  printHtml(title, mdHtml(md));
}
