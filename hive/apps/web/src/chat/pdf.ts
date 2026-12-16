// Reads the text of a PDF in the browser. pdf.js loads only when you attach a PDF.
// Up to 500 pages: a long PDF isn't sent whole, Hive searches it in parts for each question (see files.ts, BIG).
const MAX_PAGES = 500;
const MAX_CHARS = 6_000_000;

export async function pdfText(file: File, onPage?: (n: number, of: number) => void): Promise<{ text: string; pages: number; read: number }> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), disableFontFace: true }).promise;
  const parts: string[] = [];
  let size = 0, read = 0;
  try {
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PAGES) && size < MAX_CHARS; i++) {
      const page = await doc.getPage(i);
      const c = await page.getTextContent();
      let line = '';
      const lines: string[] = [];
      for (const it of c.items as { str?: string; hasEOL?: boolean }[]) {
        if (typeof it.str !== 'string') continue;
        line += it.str;
        if (it.hasEOL) { lines.push(line); line = ''; }
      }
      if (line) lines.push(line);
      const text = lines.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      if (text) { parts.push(`[Page ${i}]\n${text}`); size += text.length; }
      read = i;
      onPage?.(i, doc.numPages);
      page.cleanup();
    }
  } finally { void doc.cleanup(); }
  return { text: parts.join('\n\n').slice(0, MAX_CHARS), pages: doc.numPages, read };
}
