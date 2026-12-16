import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { memo, useEffect, useMemo, useRef } from 'react';
import { blocks, closeOpen, headingMap } from './stream';

marked.setOptions({ gfm: true, breaks: false });
// Links in answers open in a new tab and never get the page's opener.
DOMPurify.addHook('afterSanitizeAttributes', (n) => {
  if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
});

export const mdHtml = (text: string) => DOMPurify.sanitize(marked.parse(text, { async: false }) as string, { FORBID_TAGS: ['style', 'form', 'input', 'iframe'], FORBID_ATTR: ['style'] });

/** Headings in an answer start at h2 under the page's h1 and never skip a level (h3 → h2, h2 + h4 → h2 + h3). */
export const levelHeadings = (html: string, map?: Map<number, number>) => {
  const used = [...new Set([...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1])))].sort();
  if (!used.length) return html;
  const to = map ?? new Map(used.map((l, i) => [l, Math.min(6, i + 2)]));
  return html.replace(/<(\/?)h([1-6])\b/g, (_m, close: string, l: string) => `<${close}h${to.get(Number(l)) ?? Math.min(6, Math.max(2, Number(l)))}`);
};

let code: Promise<typeof import('./code')> | undefined;
/** Code blocks get a header and colours (loaded on first use); wide tables scroll inside themselves. */
function dress(root: HTMLElement | null) {
  if (!root) return;
  const pres = root.querySelectorAll('pre');
  if (pres.length) void (code ??= import('./code')).then((m) => pres.forEach((p) => p.isConnected && m.decorate(p)));
  root.querySelectorAll('table').forEach((t) => { if (!t.parentElement?.classList.contains('md-table')) { const w = document.createElement('div'); w.className = 'md-table'; w.tabIndex = 0; t.replaceWith(w); w.append(t); } });
}

/** Markdown from an AI, made safe. */
export const Markdown = memo(function Markdown({ text, className = 'md', levels }: { text: string; className?: string; levels?: Map<number, number> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => dress(ref.current), [text]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: levelHeadings(mdHtml(text), levels) }} />;
});

const Block = memo(function Block({ text, levels, last }: { text: string; levels: string; last: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => levelHeadings(mdHtml(last ? closeOpen(text) : text), new Map(JSON.parse(levels) as [number, number][])), [text, levels, last]);
  useEffect(() => dress(ref.current), [html]);
  return <div ref={ref} className={`md-b${last ? ' md-live' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
});

/** An answer still being written: finished blocks are drawn once; only the last one is parsed again. A caret marks the pen. */
export function StreamMarkdown({ text }: { text: string }) {
  const bs = blocks(text);
  const levels = JSON.stringify([...headingMap(text)]);
  return <div className="md streaming">{bs.map((b, i) => <Block key={i} text={b} levels={levels} last={i === bs.length - 1} />)}</div>;
}
