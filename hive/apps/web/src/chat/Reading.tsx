import { useEffect, useRef, useState, type RefObject } from 'react';
import '../styles/reading.css';
import { Icon } from '../ui/icons';

/* Two reading aids for the chat.
 * SelectAsk: select words in an answer and a small honey bar offers Ask about this (the words go above the box as a
 * quote), Explain (asks at once) and Copy.
 * ChatMap: in a long chat, a slim rail on the right with one tick per question you asked. The tick of the question in
 * view is honey; hovering the rail opens the list; a click scrolls there. */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function SelectAsk({ root, onQuote, onExplain }: { root: RefObject<HTMLElement | null>; onQuote: (t: string) => void; onExplain: (t: string) => void }) {
  const [sel, setSel] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => {
      const s = getSelection();
      const text = s?.toString().replace(/\s+\n/g, '\n').trim() ?? '';
      const node = s?.rangeCount ? s.getRangeAt(0).commonAncestorContainer : null;
      const el = node instanceof Element ? node : node?.parentElement;
      if (!text || text.length < 2 || !el || !root.current?.contains(el) || !el.closest('.msg.bot .md')) { setSel(null); return; }
      const r = s!.getRangeAt(0).getBoundingClientRect();
      const below = r.top < 120;
      setSel({ text: text.slice(0, 1200), x: Math.min(Math.max(r.left + r.width / 2, 150), innerWidth - 150), y: below ? r.bottom + 10 : r.top - 10, below });
      setCopied(false);
    };
    // Read the selection once the mouse or keys let go, so the bar doesn't chase a drag.
    const up = () => setTimeout(read, 0);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(null); else if (e.shiftKey || e.key === 'Shift') up(); };
    const change = () => { if (!getSelection()?.toString().trim()) setSel(null); };
    const scroll = () => setSel(null);
    document.addEventListener('pointerup', up); document.addEventListener('keyup', key); document.addEventListener('selectionchange', change);
    const sc = root.current; sc?.addEventListener('scroll', scroll, { passive: true });
    return () => { document.removeEventListener('pointerup', up); document.removeEventListener('keyup', key); document.removeEventListener('selectionchange', change); sc?.removeEventListener('scroll', scroll); };
  }, [root]);
  if (!sel) return null;
  const done = (fn: (t: string) => void) => { fn(sel.text); getSelection()?.removeAllRanges(); setSel(null); };
  return (
    <div ref={bar} className={`sel-ask${sel.below ? ' below' : ''}`} role="toolbar" aria-label="About the selected words" style={{ left: sel.x, top: sel.y }}
      onPointerDown={(e) => e.preventDefault() /* keep the selection while clicking */} onPointerUp={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => done(onQuote)}><Icon name="chat" size={14} />Ask about this</button>
      <button type="button" onClick={() => done(onExplain)}><Icon name="brain" size={14} />Explain</button>
      <button type="button" className={copied ? 'ok' : undefined} onClick={() => { void navigator.clipboard.writeText(sel.text); setCopied(true); setTimeout(() => setSel(null), 700); }}><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export function ChatMap({ root, qs }: { root: RefObject<HTMLElement | null>; qs: { id: string; text: string }[] }) {
  const [at, setAt] = useState(0);
  const key = qs.map((q) => q.id).join();
  useEffect(() => {
    const sc = root.current;
    if (!sc || qs.length < 3) return;
    // The question in view: the last one whose top has passed the upper third of the chat.
    let raf = 0;
    const look = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const line = sc.getBoundingClientRect().top + sc.clientHeight / 3;
        let k = 0;
        qs.forEach((q, i) => { const el = document.getElementById(`m-${q.id}`); if (el && el.getBoundingClientRect().top <= line) k = i; });
        setAt(k);
      });
    };
    look();
    sc.addEventListener('scroll', look, { passive: true });
    return () => { sc.removeEventListener('scroll', look); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, key]);
  if (qs.length < 3) return null;
  const go = (id: string) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  return (
    <nav className="cmap" aria-label="Questions in this chat">
      <ol>
        {qs.map((q, i) => (
          <li key={q.id}>
            <button type="button" className={i === at ? 'on' : undefined} aria-current={i === at ? 'true' : undefined} onClick={() => go(q.id)}>
              <i aria-hidden="true" /><span className="cm-n mono">{String(i + 1).padStart(2, '0')}</span><span className="cm-t">{clip(q.text.replace(/^(> .*\n?)+\n*/, '').replace(/\s+/g, ' ').trim() || 'A picture or file', 70)}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
