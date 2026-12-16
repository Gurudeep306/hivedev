// Reads files added to a chat, in the browser: text and code, PDFs (pdf.js, loaded only then), Word, PowerPoint and
// Excel files (unzipped with the browser's own DecompressionStream, no library), and pictures (made smaller first).
import { pdfText } from './pdf';

/** `big`: longer than one message can carry. It's sent as a document the chat keeps and searches in parts for each question, citing pages. */
export type TextFile = { kind: 'text'; name: string; text: string; info: string; big?: boolean; pages?: number };
export type PicFile = { kind: 'image'; name: string; mime: string; data: string; url: string; info: string };
export type Added = TextFile | PicFile;

export const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|jsonl|js|jsx|mjs|ts|tsx|py|ipynb|java|kt|swift|c|h|cpp|hpp|cs|go|rs|rb|php|html?|css|scss|xml|svg|ya?ml|sql|sh|bat|ps1|log|ini|toml|env\.example|tex|rst|srt|vtt)$/i;
const OFFICE = /\.(docx|pptx|xlsx)$/i;
const PIC = /^image\/(jpeg|png|webp|gif)$/;
export const ACCEPT = '.txt,.md,.csv,.tsv,.json,.pdf,.docx,.pptx,.xlsx,.html,.xml,.yaml,.yml,.sql,.log,.py,.js,.ts,.tsx,.jsx,.java,.go,.rs,.c,.cpp,.cs,.rb,.php,.css,.srt,.vtt,image/*,text/*';
const MAX_TEXT = 60_000;
const MAX_DOC = 6_000_000;
const MB = 1024 * 1024;
/** Text past one message's room becomes a searched document. */
const asDoc = (f: { name: string; text: string; info: string; pages?: number }): TextFile =>
  f.text.length > MAX_TEXT ? { kind: 'text', ...f, text: f.text.slice(0, MAX_DOC), big: true, info: `${f.info} · searched in parts` } : { kind: 'text', ...f };
const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const lines = (t: string) => `${t.split('\n').length.toLocaleString()} lines`;

/** Reads one file. Throws a plain sentence when it can't. */
export async function readFile(f: File, onPage?: (n: number, of: number) => void): Promise<Added> {
  if (PIC.test(f.type) || /\.(jpe?g|png|webp|gif)$/i.test(f.name)) return readPicture(f);
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    if (f.size > 50 * MB) throw new Error('PDFs up to 50 MB can be read.');
    const r = await pdfText(f, onPage).catch(() => { throw new Error('This PDF couldn’t be opened. It may be locked with a password.'); });
    if (!r.text.trim()) throw new Error('This PDF has no text in it (it may be scanned pages). Add the pages as pictures instead.');
    return asDoc({ name: f.name, text: r.text, pages: r.pages, info: `${r.pages} page${r.pages === 1 ? '' : 's'}${r.read < r.pages ? `, first ${r.read} read` : ''}` });
  }
  if (OFFICE.test(f.name)) {
    if (f.size > 50 * MB) throw new Error('Office files up to 50 MB can be read.');
    const zip = await unzip(new Uint8Array(await f.arrayBuffer())).catch(() => { throw new Error('This file couldn’t be opened. Save it again and try once more.'); });
    const ext = f.name.split('.').pop()!.toLowerCase();
    const r = ext === 'docx' ? await docx(zip) : ext === 'pptx' ? await pptx(zip) : await xlsx(zip);
    if (!r.text.trim()) throw new Error('There’s no text in this file.');
    return asDoc({ name: f.name, text: r.text, info: r.info });
  }
  if (TEXT_FILE.test(f.name) || f.type.startsWith('text/') || f.type === 'application/json') {
    if (f.size > 10 * MB) throw new Error('Text files up to 10 MB can be read.');
    const text = await f.text();
    if (/\u0000/.test(text.slice(0, 2000))) throw new Error('This doesn’t look like a text file.');
    return asDoc({ name: f.name, text, info: `${kb(f.size)} · ${lines(text)}` });
  }
  throw new Error('Text, code, PDF, Word, PowerPoint, Excel and pictures can be added.');
}

// ---------- Pictures: at most 1600 px on the long side, re-saved so they stay small. ----------
async function readPicture(f: File): Promise<PicFile> {
  if (f.size > 25 * 1024 * 1024) throw new Error('Pictures up to 25 MB can be added.');
  const bmp = await createImageBitmap(f).catch(() => { throw new Error('This picture couldn’t be opened.'); });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  // A small PNG or GIF is kept as it is (it may be a screenshot with sharp text); anything else becomes a JPEG.
  let blob: Blob = f, mime = f.type;
  if (scale < 1 || f.size > 1.5 * 1024 * 1024 || !PIC.test(f.type)) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    x.drawImage(bmp, 0, 0, w, h);
    blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This picture couldn’t be read.'))), 'image/jpeg', 0.86));
    mime = 'image/jpeg';
  }
  bmp.close();
  return picFrom(blob, mime, f.name || 'picture', w, h);
}

/** A picture ready to send, from bytes already made (a file, or a part cut out of a picture in the viewer). */
export async function picFrom(blob: Blob, mime: string, name: string, w: number, h: number): Promise<PicFile> {
  if (blob.size > 5 * 1024 * 1024) throw new Error('This picture is still too big after shrinking it.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { kind: 'image', name, mime, data: btoa(bin), url: URL.createObjectURL(blob), info: `${w}×${h} · ${kb(blob.size)}` };
}

// ---------- A small zip reader (stored and deflated entries). ----------
type Zip = Map<string, () => Promise<string>>;
export async function unzip(b: Uint8Array): Promise<Zip> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out: Zip = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= b.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!/\.xml$/i.test(name)) continue;
    out.set(name, async () => {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = b.subarray(start, start + size);
      if (method === 0) return dec.decode(raw);
      if (method !== 8) throw new Error('unknown compression');
      const s = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(s).text();
    });
  }
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));
const tidy = (s: string) => s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

async function docx(z: Zip) {
  const xml = await z.get('word/document.xml')?.();
  if (!xml) throw new Error('This Word file has no text part.');
  const text = unxml(xml
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<w:pStyle w:val="(?:Heading|heading|Title)(\d?)"\/>/g, (_m, n: string) => `\u0001${'#'.repeat(Math.min(6, Number(n) || 1))} `)
    .replace(/<\/w:p>\s*<\/w:tc>/g, '</w:tc>').replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t').replace(/<\/w:tr>/g, '\n')
    .replace(/<w:t[^>]*>([^<]*)<\/w:t>/g, '\u0002$1\u0003').replace(/<[^>]+>/g, '')
    .replace(/\u0002|\u0003/g, ''))
    .replace(/\u0001(#+ )([^\n]*)/g, '$1$2');
  const words = text.split(/\s+/).filter(Boolean).length;
  return { text: tidy(text), info: `${words.toLocaleString()} words` };
}

async function pptx(z: Zip) {
  const slides = [...z.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const parts: string[] = [];
  for (const [i, k] of slides.entries()) {
    const xml = await z.get(k)!();
    const t = unxml(xml.replace(/<\/a:p>/g, '\n').replace(/<a:t>([^<]*)<\/a:t>/g, '$1').replace(/<[^>]+>/g, ''));
    const note = await z.get(k.replace('slides/slide', 'notesSlides/notesSlide'))?.().catch(() => undefined);
    const n = note ? tidy(unxml(note.replace(/<\/a:p>/g, '\n').replace(/<a:t>([^<]*)<\/a:t>/g, '$1').replace(/<[^>]+>/g, ''))).replace(/^\d+$/m, '') : '';
    parts.push(`[Slide ${i + 1}]\n${tidy(t)}${n.trim() ? `\nNotes: ${n.trim()}` : ''}`);
  }
  return { text: parts.join('\n\n'), info: `${slides.length} slide${slides.length === 1 ? '' : 's'}` };
}

async function xlsx(z: Zip) {
  const shared = await z.get('xl/sharedStrings.xml')?.() ?? '';
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml(m[1]!.replace(/<rPh[\s\S]*?<\/rPh>/g, '').replace(/<[^>]+>/g, '')));
  const book = await z.get('xl/workbook.xml')?.() ?? '';
  const names = [...book.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => unxml(m[1]!));
  const sheets = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0])).slice(0, 8);
  const col = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const parts: string[] = [];
  let rows = 0;
  for (const [i, k] of sheets.entries()) {
    const xml = await z.get(k)!();
    const out: string[] = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const c of r[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1]!, inner = c[2] ?? '';
        const at = col(attrs.match(/r="([A-Z]+\d+)"/)?.[1] ?? 'A1');
        const t = attrs.match(/t="(\w+)"/)?.[1];
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = t === 's' ? strings[Number(v)] ?? '' : t === 'inlineStr' ? unxml((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1]) ?? '') : unxml(v ?? '');
        val = val.replace(/\t|\n/g, ' ');
        while (cells.length < at) cells.push('');
        cells[at] = val;
      }
      if (cells.some((x) => x !== '')) { out.push(cells.join('\t')); rows++; }
      if (out.length >= 2000) break;
    }
    parts.push(`[Sheet: ${names[i] ?? `Sheet ${i + 1}`}]\n${out.join('\n')}`);
  }
  return { text: parts.join('\n\n'), info: `${sheets.length} sheet${sheets.length === 1 ? '' : 's'} · ${rows.toLocaleString()} rows` };
}
