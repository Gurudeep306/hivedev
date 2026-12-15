import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { memo, useEffect, useRef } from 'react';

marked.setOptions({ gfm: true, breaks: false });
// Links in answers open in a new tab and never get the page's opener.
DOMPurify.addHook('afterSanitizeAttributes', (n) => {
  if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
});

export const mdHtml = (text: string) => DOMPurify.sanitize(marked.parse(text, { async: false }) as string, { FORBID_TAGS: ['style', 'form', 'input', 'iframe'], FORBID_ATTR: ['style'] });

/** Headings in an answer start at h2 under the page's h1 and never skip a level (h3 → h2, h2 + h4 → h2 + h3). */
export const levelHeadings = (html: string) => {
  const used = [...new Set([...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1])))].sort();
  if (!used.length) return html;
  const to = new Map(used.map((l, i) => [l, Math.min(6, i + 2)]));
  return html.replace(/<(\/?)h([1-6])\b/g, (_m, close: string, l: string) => `<${close}h${to.get(Number(l))}`);
};

/** Markdown from an AI, made safe. Code blocks get a copy button. */
export const Markdown = memo(function Markdown({ text, className = 'md' }: { text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelectorAll('pre').forEach((pre) => {
      if (pre.querySelector('.code-copy')) return;
      const b = document.createElement('button');
      b.className = 'code-copy'; b.type = 'button'; b.textContent = 'Copy';
      b.setAttribute('aria-label', 'Copy code');
      b.onclick = () => { void navigator.clipboard.writeText(pre.querySelector('code')?.textContent ?? ''); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1400); };
      pre.append(b);
      // Wide tables and code scroll inside themselves, never the page.
      pre.tabIndex = 0;
    });
    ref.current?.querySelectorAll('table').forEach((t) => { if (!t.parentElement?.classList.contains('md-table')) { const w = document.createElement('div'); w.className = 'md-table'; w.tabIndex = 0; t.replaceWith(w); w.append(t); } });
  }, [text]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: levelHeadings(mdHtml(text)) }} />;
});
