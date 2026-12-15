// What a reply makes: fenced blocks of a known kind (```slides, ```doc, ```chart, ```image, ```html). Parsed while the
// answer is still streaming, so the panel can show slides appearing one by one.
export type Kind = 'slides' | 'doc' | 'chart' | 'image' | 'html';
export const KINDS: Kind[] = ['slides', 'doc', 'chart', 'image', 'html'];
export const KIND_LABEL: Record<Kind, string> = { slides: 'Slides', doc: 'Document', chart: 'Chart', image: 'Picture', html: 'Web page' };

export type Artifact = { key: string; kind: Kind; body: string; done: boolean; title: string; messageId: string; index: number };
export type Segment = { type: 'md'; text: string } | { type: 'art'; art: Artifact };

const OPEN = /^```(slides|doc|chart|image|html)[^\n]*\n/m;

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
    const kind = m[1] as Kind;
    out.push({ type: 'art', art: { key: `${messageId}:${index}`, kind, body: body.replace(/\s+$/, ''), done: !!close, title: titleOf(kind, body), messageId, index } });
    index++;
    if (!close) break;
    rest = after.slice(close.index + close[0].length);
  }
  return out;
}

export function titleOf(kind: Kind, body: string): string {
  if (kind === 'chart') { try { return String(JSON.parse(body).title ?? 'Chart'); } catch { return /"title"\s*:\s*"([^"]+)/.exec(body)?.[1] ?? 'Chart'; } }
  if (kind === 'image') return body.trim().split(/[.,\n]/)[0]!.slice(0, 60) || 'Picture';
  if (kind === 'html') return /<title>([^<]+)/i.exec(body)?.[1]?.trim() || /<h1[^>]*>([^<]+)/i.exec(body)?.[1]?.trim() || 'Web page';
  return /^#{1,2}\s+(.+)$/m.exec(body)?.[1]?.trim().replace(/[*_`]/g, '') || KIND_LABEL[kind];
}

// ---- Slides ----
export type Slide = { title: string; body: string; notes: string };
export function slidesOf(body: string): Slide[] {
  return body.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean).map((s) => {
    const lines = s.split('\n');
    const hi = lines.findIndex((l) => /^#{1,3}\s+/.test(l));
    const title = hi >= 0 ? lines[hi]!.replace(/^#{1,3}\s+/, '').trim() : '';
    const rest = lines.filter((_, i) => i !== hi);
    const notes = rest.filter((l) => /^\s*(Note|Notes|Speaker notes?):/i.test(l)).map((l) => l.replace(/^\s*(Note|Notes|Speaker notes?):\s*/i, '')).join(' ');
    return { title, body: rest.filter((l) => !/^\s*(Note|Notes|Speaker notes?):/i.test(l)).join('\n').trim(), notes };
  });
}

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
