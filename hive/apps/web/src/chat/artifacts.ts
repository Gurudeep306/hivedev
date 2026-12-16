// What a reply makes: fenced blocks of a known kind (```slides, ```doc, ```chart, ```image, ```html). Parsed while the
// answer is still streaming, so the panel can show slides appearing one by one.
/** Things that open in the side panel. */
export type Kind = 'slides' | 'doc' | 'chart' | 'image' | 'html' | 'canvas';
export const KINDS: Kind[] = ['slides', 'doc', 'chart', 'image', 'html', 'canvas'];
/** Things that play right in the chat: a quiz and a deck of flashcards. */
export type PlayKind = 'quiz' | 'cards';
/** Everything you can ask Scout to make. */
export type Tool = Kind | PlayKind;
export const TOOL_LABEL: Record<Tool, string> = { slides: 'Slides', doc: 'Document', chart: 'Chart', image: 'Picture', html: 'Web page', canvas: 'Canvas', quiz: 'Quiz', cards: 'Flashcards' };
export const TOOL_ICON: Record<Tool, string> = { slides: 'slides', doc: 'doc', chart: 'chart', image: 'image', html: 'globe', canvas: 'canvas', quiz: 'check', cards: 'cards' };
export const KIND_LABEL: Record<Kind, string> = { slides: 'Slides', doc: 'Document', chart: 'Chart', image: 'Picture', html: 'Web page', canvas: 'Canvas' };
export const KIND_ICON: Record<Kind, string> = { slides: 'slides', doc: 'doc', chart: 'chart', image: 'image', html: 'globe', canvas: 'canvas' };

export type Artifact = { key: string; kind: Kind; body: string; done: boolean; title: string; messageId: string; index: number };
export type Segment = { type: 'md'; text: string } | { type: 'art'; art: Artifact } | { type: 'play'; kind: PlayKind; body: string; done: boolean; key: string };

const OPEN = /^```(slides|doc|chart|image|html|canvas|quiz|cards)[^\n]*\n/m;

/** Splits a message into Markdown and artifacts. An unclosed block at the end is an artifact still being written. */
export function split(text: string, messageId: string): Segment[] {
  const out: Segment[] = [];
  let rest = text, index = 0;
  for (;;) {
    const m = OPEN.exec(rest);
    if (!m) { if (rest.trim()) out.push({ type: 'md', text: rest }); break; }
    if (m.index > 0 && rest.slice(0, m.index).trim()) out.push({ type: 'md', text: rest.slice(0, m.index) });
    const after = rest.slice(m.index + m[0].length);
    const close = /^```\s*$/m.exec(after);
    const body = close ? after.slice(0, close.index) : after;
    if (m[1] === 'quiz' || m[1] === 'cards') {
      out.push({ type: 'play', kind: m[1], body: body.trim(), done: !!close, key: `${messageId}:p${index}` });
      index++;
      if (!close) break;
      rest = after.slice(close.index + close[0].length);
      continue;
    }
    const kind = m[1] as Kind;
    out.push({ type: 'art', art: { key: `${messageId}:${index}`, kind, body: body.replace(/\s+$/, ''), done: !!close, title: titleOf(kind, body), messageId, index } });
    index++;
    if (!close) break;
    rest = after.slice(close.index + close[0].length);
  }
  return out;
}

export function titleOf(kind: Kind, body: string): string {
  if (kind === 'canvas') { const c = canvasOf(body); return c?.title || /"title"\s*:\s*"([^"]+)/.exec(body)?.[1] || 'Canvas'; }
  if (kind === 'chart') { try { return String(JSON.parse(body).title ?? 'Chart'); } catch { return /"title"\s*:\s*"([^"]+)/.exec(body)?.[1] ?? 'Chart'; } }
  if (kind === 'image') return body.trim().split(/[.,\n]/)[0]!.slice(0, 60) || 'Picture';
  if (kind === 'html') return /<title>([^<]+)/i.exec(body)?.[1]?.trim() || /<h1[^>]*>([^<]+)/i.exec(body)?.[1]?.trim() || 'Web page';
  return /^#{1,2}\s+(.+)$/m.exec(body)?.[1]?.trim().replace(/[*_`]/g, '') || KIND_LABEL[kind];
}

// ---- Slides ----
// Markdown slides separated by "---". Each slide gets one of a few fixed layouts, picked from what it holds (or from
// a "Layout: …" line), so the AI never has to place things by hand:
//   title    the first slide                     section  a heading alone, or a "# " heading and one line
//   bullets  a heading and a list or text        columns  two sides split by a line with only |||
//   quote    a "> quote" with an optional "— who"  stat     one big number ("**87%**") and a line under it
export const LAYOUTS = ['title', 'section', 'bullets', 'columns', 'quote', 'stat'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Slide = { title: string; body: string; notes: string; layout: Layout; left?: string; right?: string; quote?: string; by?: string; stat?: string; caption?: string };

const STAT = /^\s*(?:\*\*|__)?\s*([~≈]?[-+]?[₹$€£]?\d[\d.,]*\s*(?:%|x|×|k|K|M|B|Cr|L|bn|m)?\+?)\s*(?:\*\*|__)?\s*$/;
export function slidesOf(body: string): Slide[] {
  return body.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean).map((s, i) => {
    const lines = s.split('\n');
    const hi = lines.findIndex((l) => /^#{1,3}\s+/.test(l));
    const title = hi >= 0 ? lines[hi]!.replace(/^#{1,3}\s+/, '').trim() : '';
    const rest = lines.filter((_, k) => k !== hi);
    const isNote = (l: string) => /^\s*(Note|Notes|Speaker notes?):/i.test(l);
    const isLayout = (l: string) => /^\s*Layout:\s*\w+\s*$/i.test(l);
    const notes = rest.filter(isNote).map((l) => l.replace(/^\s*(Note|Notes|Speaker notes?):\s*/i, '')).join(' ');
    const asked = rest.find(isLayout)?.replace(/^\s*Layout:\s*/i, '').trim().toLowerCase() as Layout | undefined;
    const text = rest.filter((l) => !isNote(l) && !isLayout(l)).join('\n').trim();
    const base = { title, body: text, notes };
    const split = text.split(/^\s*\|\|\|\s*$/m);
    const nonEmpty = text.split('\n').filter((l) => l.trim());
    const BY = /^\s*(?:[—–]|--)\s*\S/;
    const quoted = nonEmpty.some((l) => /^\s*>/.test(l)) && nonEmpty.every((l) => /^\s*>/.test(l) || BY.test(l));
    const stat = nonEmpty.length >= 1 && nonEmpty.length <= 3 ? STAT.exec(nonEmpty[0]!) : null;
    const pick: Layout = asked && LAYOUTS.includes(asked) ? asked
      : i === 0 ? 'title'
      : split.length === 2 ? 'columns'
      : quoted ? 'quote'
      : stat ? 'stat'
      : !text || (/^#\s/.test(lines[hi] ?? '') && nonEmpty.length === 1 && !/^\s*([-*+]|\d+[.)])\s/.test(nonEmpty[0]!)) ? 'section'
      : 'bullets';
    if (pick === 'columns') return { ...base, layout: pick, left: split[0]!.trim(), right: (split[1] ?? '').trim() };
    if (pick === 'quote') {
      const by = nonEmpty.find((l) => BY.test(l) && !/^\s*>/.test(l));
      return { ...base, layout: pick, quote: nonEmpty.filter((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, '')).join(' ').replace(/^["“]|["”]$/g, '').trim(), by: by?.replace(/^\s*(?:[—–]|--)\s*/, '').trim() };
    }
    if (pick === 'stat' && stat) return { ...base, layout: pick, stat: stat[1]!.trim(), caption: nonEmpty.slice(1).join(' ').replace(/[*_`]/g, '').trim() };
    return { ...base, layout: pick };
  });
}
/** Plain lines for PowerPoint: list markers and Markdown emphasis removed. */
export const plainLines = (md: string) => md.split('\n').map((l) => l.replace(/^\s*[-*+]\s+|^\s*\d+[.)]\s+/, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim()).filter(Boolean);

// ---- Charts ----
export type ChartSpec = { type: 'bar' | 'line' | 'area' | 'pie'; title: string; labels: string[]; series: { name: string; data: number[] }[]; unit?: string };
export function chartOf(body: string): ChartSpec | null {
  try {
    const j = JSON.parse(body.replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
    const labels = (Array.isArray(j.labels) ? j.labels : []).map(String).slice(0, 60);
    const series = (Array.isArray(j.series) ? j.series : j.data ? [{ name: j.title ?? 'Value', data: j.data }] : [])
      .map((s: any) => ({ name: String(s.name ?? 'Value'), data: (Array.isArray(s.data) ? s.data : []).map((n: unknown) => Number(n) || 0).slice(0, labels.length || 60) }))
      .slice(0, 6);
    if (!series.length) return null;
    const type = ['bar', 'line', 'area', 'pie'].includes(j.type) ? j.type : 'bar';
    return { type, title: String(j.title ?? 'Chart'), labels: labels.length ? labels : series[0].data.map((_: number, i: number) => String(i + 1)), series, unit: j.unit ? String(j.unit) : undefined };
  } catch { return null; }
}

// ---- Pictures (free image service; your keys come later) ----
export const imageUrl = (prompt: string, seed: number, size = 1024) =>
  `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.trim().slice(0, 600))}?width=${size}&height=${size}&seed=${seed}&nologo=true`;

export const fileSafe = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'hive';
export function download(name: string, data: Blob | string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---- Canvas: mind maps, plans, mood boards and comparisons ----
export type MindNode = { id: string; text: string; children: MindNode[] };
export type Canvas =
  | { type: 'mindmap'; title: string; root: MindNode }
  | { type: 'plan'; title: string; columns: { name: string; cards: { id: string; text: string; note?: string }[] }[] }
  | { type: 'board'; title: string; items: ({ id: string } & ({ image: string } | { color: string; name?: string } | { note: string } | { word: string }))[] }
  | { type: 'compare'; title: string; options: string[]; rows: { label: string; values: string[]; best?: number }[]; verdict?: string };
export const CANVAS_LABEL: Record<Canvas['type'], string> = { mindmap: 'Mind map', plan: 'Plan', board: 'Mood board', compare: 'Comparison' };
let nid = 0;
const uid = () => `n${(nid++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const str = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
function node(j: any, depth = 0): MindNode {
  const text = typeof j === 'string' ? j : str(j?.text ?? j?.name ?? j?.title, 120);
  const kids = depth < 5 && Array.isArray(j?.children) ? j.children.slice(0, 12).map((c: unknown) => node(c, depth + 1)) : [];
  return { id: uid(), text: text || '…', children: kids };
}
/** Reads a canvas leniently: what the AI wrote may be partial or slightly off. Null when it can't be read. */
export function canvasOf(body: string): Canvas | null {
  let j: any;
  try { j = JSON.parse(body.replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch { return null; }
  const title = str(j.title, 120) || 'Canvas';
  const type = ['mindmap', 'plan', 'board', 'compare'].includes(j.type) ? j.type : j.root ? 'mindmap' : j.columns ? 'plan' : j.items ? 'board' : j.options ? 'compare' : null;
  if (type === 'mindmap') return { type, title, root: node(j.root ?? { text: title, children: j.children }) };
  if (type === 'plan') return { type, title, columns: (Array.isArray(j.columns) ? j.columns : []).slice(0, 8).map((c: any) => ({ name: str(c?.name, 40) || 'Column', cards: (Array.isArray(c?.cards) ? c.cards : []).slice(0, 40).map((k: any) => ({ id: uid(), text: str(typeof k === 'string' ? k : k?.text, 200) || '…', note: k?.note ? str(k.note, 400) : undefined })) })) };
  if (type === 'board') return { type, title, items: (Array.isArray(j.items) ? j.items : []).slice(0, 24).map((x: any) => x?.image ? { id: uid(), image: str(x.image, 400) } : x?.color && /^#[0-9a-f]{3,8}$/i.test(x.color) ? { id: uid(), color: x.color, name: x.name ? str(x.name, 40) : undefined } : x?.word ? { id: uid(), word: str(x.word, 40) } : { id: uid(), note: str(x?.note ?? x?.text ?? x, 300) }) };
  if (type === 'compare') {
    const options = (Array.isArray(j.options) ? j.options : []).slice(0, 5).map((o: unknown) => str(o, 60));
    if (!options.length) return null;
    return { type, title, options, verdict: j.verdict ? str(j.verdict, 600) : undefined, rows: (Array.isArray(j.rows) ? j.rows : []).slice(0, 30).map((r: any) => ({ label: str(r?.label, 60), values: options.map((_: string, i: number) => str(r?.values?.[i], 200)), best: Number.isInteger(r?.best) && r.best >= 0 && r.best < options.length ? r.best : undefined })) };
  }
  return null;
}
/** Back to the JSON the AI understands (ids are dropped). */
export function canvasJson(c: Canvas): string {
  const strip = (n: MindNode): unknown => (n.children.length ? { text: n.text, children: n.children.map(strip) } : { text: n.text });
  const out = c.type === 'mindmap' ? { type: c.type, title: c.title, root: strip(c.root) }
    : c.type === 'plan' ? { type: c.type, title: c.title, columns: c.columns.map((col) => ({ name: col.name, cards: col.cards.map(({ text, note }) => (note ? { text, note } : { text })) })) }
    : c.type === 'board' ? { type: c.type, title: c.title, items: c.items.map(({ id: _id, ...x }) => x) }
    : c;
  return JSON.stringify(out, null, 1);
}
export const newId = uid;
