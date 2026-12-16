// Markdown → a real Word file (.docx), in the browser, with the MIT `docx` package (loaded only when you press Word).
// Covers what Scout writes: headings, paragraphs, bold/italic/code/links, bullet and numbered lists (nested), quotes,
// code blocks, tables and rules. Anything else falls back to plain text, so nothing is lost.
import type * as Docx from 'docx';

type Run = { text: string; bold?: boolean; italics?: boolean; code?: boolean; link?: string };

/** Inline Markdown → runs. Handles **bold**, *italic*, `code` and [links](url); nesting of bold+italic works. */
export function inline(s: string): Run[] {
  const out: Run[] = [];
  const re = /(\*\*\*|___)(.+?)\1|(\*\*|__)(.+?)\3(?!\*)|(\*|_)(?!\s)(.+?)\5(?![\w])|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    if (m[2] !== undefined) out.push({ text: m[2], bold: true, italics: true });
    else if (m[4] !== undefined) out.push(...inline(m[4]).map((r) => ({ ...r, bold: true })));
    else if (m[6] !== undefined) out.push(...inline(m[6]).map((r) => ({ ...r, italics: true })));
    else if (m[7] !== undefined) out.push({ text: m[7], code: true });
    else if (m[8] !== undefined) out.push({ text: m[8], link: m[9] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out.filter((r) => r.text);
}

export type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'li'; ordered: boolean; depth: number; text: string }
  | { t: 'quote'; text: string }
  | { t: 'code'; text: string }
  | { t: 'table'; rows: string[][] }
  | { t: 'hr' };

/** Markdown → blocks. Small and forgiving: it reads what models write, not every corner of CommonMark. */
export function blocks(md: string): Block[] {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ').trim() }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    let m: RegExpMatchArray | null;
    if (/^```/.test(l)) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!); i++) body.push(lines[i]!);
      out.push({ t: 'code', text: body.join('\n') });
    } else if ((m = l.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/))) { flush(); out.push({ t: 'h', level: m[1]!.length, text: m[2]! }); }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push({ t: 'hr' }); }
    else if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) { flush(); out.push({ t: 'li', ordered: /\d/.test(m[2]!), depth: Math.min(4, Math.floor(m[1]!.replace(/\t/g, '  ').length / 2)), text: m[3]! }); }
    else if (/^\s*>/.test(l)) { flush(); const q = [l.replace(/^\s*>\s?/, '')]; while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1]!)) q.push(lines[++i]!.replace(/^\s*>\s?/, '')); out.push({ t: 'quote', text: q.join(' ') }); }
    else if (/^\s*\|.*\|\s*$/.test(l)) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!); i++) {
        const cells = lines[i]!.trim().slice(1, -1).split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
      }
      i--;
      out.push({ t: 'table', rows });
    } else if (!l.trim()) flush();
    else para.push(l.trim());
  }
  flush();
  return out;
}

/** Builds the .docx file. `D` is the lazily imported `docx` module. */
export async function toDocx(D: typeof Docx, title: string, md: string): Promise<Blob> {
  const runs = (s: string, extra: Partial<Docx.IRunOptions> = {}) => inline(s).map((r) => r.link
    ? new D.ExternalHyperlink({ link: r.link, children: [new D.TextRun({ text: r.text, style: 'Hyperlink', ...extra })] })
    : new D.TextRun({ text: r.text, bold: r.bold, italics: r.italics, font: r.code ? 'Consolas' : undefined, shading: r.code ? { type: D.ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } : undefined, ...extra }));
  const H = [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4, D.HeadingLevel.HEADING_5, D.HeadingLevel.HEADING_6];
  const children: (Docx.Paragraph | Docx.Table)[] = [];
  let firstH1 = true;
  for (const b of blocks(md)) {
    if (b.t === 'h') { children.push(new D.Paragraph({ heading: b.level === 1 && firstH1 ? D.HeadingLevel.TITLE : H[b.level - 1], children: runs(b.text) })); if (b.level === 1) firstH1 = false; }
    else if (b.t === 'p') children.push(new D.Paragraph({ children: runs(b.text), spacing: { after: 160 } }));
    else if (b.t === 'li') children.push(new D.Paragraph({ children: runs(b.text), ...(b.ordered ? { numbering: { reference: 'hive-num', level: b.depth } } : { bullet: { level: b.depth } }) }));
    else if (b.t === 'quote') children.push(new D.Paragraph({ children: runs(b.text, { italics: true }), indent: { left: 567 }, border: { left: { style: D.BorderStyle.SINGLE, size: 12, color: 'C9A227', space: 12 } }, spacing: { after: 160 } }));
    else if (b.t === 'code') children.push(new D.Paragraph({ children: b.text.split('\n').map((t, i) => new D.TextRun({ text: t, font: 'Consolas', size: 19, break: i ? 1 : 0 })), shading: { type: D.ShadingType.CLEAR, fill: 'F4F4F4', color: 'auto' }, spacing: { after: 160 } }));
    else if (b.t === 'hr') children.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } } }));
    else if (b.t === 'table' && b.rows.length) {
      const cols = Math.max(...b.rows.map((r) => r.length));
      children.push(new D.Table({
        width: { size: 100, type: D.WidthType.PERCENTAGE },
        rows: b.rows.map((r, ri) => new D.TableRow({
          tableHeader: ri === 0,
          children: Array.from({ length: cols }, (_, ci) => new D.TableCell({
            children: [new D.Paragraph({ children: runs(r[ci] ?? '', ri === 0 ? { bold: true } : {}) })],
            shading: ri === 0 ? { type: D.ShadingType.CLEAR, fill: 'F2EEE4', color: 'auto' } : undefined,
          })),
        })),
      }));
      children.push(new D.Paragraph({ children: [] }));
    }
  }
  const doc = new D.Document({
    title, creator: 'Hive',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: { config: [{ reference: 'hive-num', levels: [0, 1, 2, 3, 4].map((level) => ({ level, format: D.LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{ children }],
  });
  return D.Packer.toBlob(doc);
}
