// Maths in answers. Marked only marks where the TeX is ($…$, \(…\), $$…$$, \[…\]); KaTeX, loaded the first time an
// answer has maths (chat/maths.ts), draws it. Prices stay text: "$5 and $10" is not maths, because TeX between dollars
// may not start or end with a space and the closing dollar may not be followed by a digit.
import type { MarkedExtension, Tokens } from 'marked';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const tag = (block: boolean, tex: string) => block
  ? `<div class="math-block" data-tex="${esc(tex)}">${esc(tex)}</div>\n`
  : `<span class="math" data-tex="${esc(tex)}">${esc(tex)}</span>`;

const BLOCK = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n+|$)/;
const INLINE = [/^\$\$([^\n]+?)\$\$/, /^\\\(([^\n]+?)\\\)/, /^\$(?![\s$])((?:\\[\s\S]|[^\\\n$])+?)(?<!\s)\$(?!\d)/];

export const mathMark: MarkedExtension = {
  extensions: [
    {
      name: 'mathBlock', level: 'block',
      start: (s: string) => s.match(/\$\$|\\\[/)?.index,
      tokenizer(src: string) { const m = BLOCK.exec(src); if (m) return { type: 'mathBlock', raw: m[0], text: (m[1] ?? m[2] ?? '').trim() }; },
      renderer: (t: Tokens.Generic) => tag(true, t.text as string),
    },
    {
      name: 'mathInline', level: 'inline',
      start: (s: string) => s.match(/\$|\\\(/)?.index,
      tokenizer(src: string) { for (const re of INLINE) { const m = re.exec(src); if (m) return { type: 'mathInline', raw: m[0], text: m[1]!.trim() }; } },
      renderer: (t: Tokens.Generic) => tag(false, t.text as string),
    },
  ],
};
