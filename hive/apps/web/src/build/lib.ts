// Pure helpers for the Builder: the architecture map, test ticks, line diffs, syntax colours and a zip file.

export type Files = Record<string, string>;
export type Kind = 'page' | 'script' | 'style' | 'test' | 'server' | 'python' | 'data' | 'doc' | 'asset';
export type GNode = { id: string; name: string; dir: string; kind: Kind; col: number; row: number };
export type GEdge = { from: string; to: string; how: 'loads' | 'imports' | 'links' | 'calls' };

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const isTest = (p: string) => /(^|\/)(test_[^/]+\.py|[^/]+_test\.py|[^/]+\.(test|spec)\.[jt]sx?)$/.test(p) || /(^|\/)(tests?|__tests__)\//.test(p);

export function kindOf(p: string): Kind {
  if (isTest(p)) return 'test';
  if (/\.html?$/i.test(p)) return 'page';
  if (/\.(css|scss)$/i.test(p)) return 'style';
  if (/(^|\/)(server|api|backend)[^/]*\.[jt]s$/i.test(p) || /(^|\/)(server|api)\//.test(p)) return 'server';
  if (/\.py$/i.test(p)) return 'python';
  if (/\.(m?js|cjs|jsx|tsx?)$/i.test(p)) return 'script';
  if (/\.(json|csv|webmanifest|ya?ml|toml|sql|xml)$/i.test(p)) return 'data';
  if (/\.(md|txt)$/i.test(p) || /(^|\/)(LICENSE|README)$/i.test(p)) return 'doc';
  return 'asset';
}

function resolve(files: Files, from: string, spec: string, py = false): string | null {
  if (/^(https?:|data:|\/\/|#|mailto:)/i.test(spec)) return null;
  if (py) {
    const mod = spec.replace(/\./g, '/');
    for (const c of [`${dirOf(from) ? `${dirOf(from)}/` : ''}${mod}.py`, `${mod}.py`, `${mod}/__init__.py`]) if (files[c] !== undefined) return c;
    return null;
  }
  const clean = spec.split(/[?#]/)[0]!;
  const parts = (clean.startsWith('/') ? clean.slice(1) : (dirOf(from) ? `${dirOf(from)}/` : '') + clean).split('/');
  const out: string[] = [];
  for (const x of parts) { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); }
  const p = out.join('/');
  for (const c of [p, `${p}.js`, `${p}.ts`, `${p}.tsx`, `${p}.jsx`, `${p}.mjs`, `${p}/index.js`, `${p}/index.ts`, `${p}/index.html`]) if (files[c] !== undefined) return c;
  return null;
}

/** Boxes and arrows drawn from the files themselves: what loads, imports, links to or calls what. */
export function graphOf(files: Files): { nodes: GNode[]; edges: GEdge[] } {
  const paths = Object.keys(files).filter((p) => !/\.(md|txt)$/i.test(p) && !/(^|\/)(LICENSE|\.gitignore)$/i.test(p));
  const edges: GEdge[] = [];
  const add = (from: string, to: string | null, how: GEdge['how']) => { if (to && to !== from && paths.includes(to) && !edges.some((e) => e.from === from && e.to === to)) edges.push({ from, to, how }); };
  const server = paths.find((p) => kindOf(p) === 'server');
  for (const p of paths) {
    const src = files[p]!;
    const k = kindOf(p);
    const each = (re: RegExp, how: GEdge['how'], py = false) => { for (const m of src.matchAll(re)) add(p, resolve(files, p, m[1]!, py), how); };
    if (k === 'page') {
      each(/<script\b[^>]*\bsrc=["']([^"']+)/gi, 'loads');
      each(/<link\b[^>]*\bhref=["']([^"']+)/gi, 'loads');
      each(/<a\b[^>]*\bhref=["']([^"']+\.html?)/gi, 'links');
    } else if (k === 'style') {
      each(/@import\s+(?:url\()?["']([^"']+)/g, 'imports');
    } else if (k === 'python' || (k === 'test' && p.endsWith('.py'))) {
      each(/^\s*from\s+([\w.]+)\s+import/gm, 'imports', true);
      each(/^\s*import\s+([\w.]+)/gm, 'imports', true);
    } else if (/\.(m?js|cjs|jsx|tsx?)$/.test(p)) {
      each(/\bfrom\s+["']([^"']+)["']/g, 'imports');
      each(/\bimport\s*\(\s*["']([^"']+)["']/g, 'imports');
      each(/\brequire\s*\(\s*["']([^"']+)["']/g, 'imports');
      each(/serviceWorker\.register\(\s*["']([^"']+)/g, 'loads');
      each(/new\s+Worker\(\s*["']([^"']+)/g, 'loads');
      if (server && p !== server && /fetch\(\s*["'`]\/api\//.test(src)) add(p, server, 'calls');
    }
    if (p.endsWith('.html') || p.endsWith('.webmanifest')) for (const m of src.matchAll(/"src"\s*:\s*"([^"]+)"/g)) add(p, resolve(files, p, m[1]!), 'loads');
  }
  // Columns: how far each file is from an entry point (a page, main.py, server.js, a test).
  const into = new Map<string, number>(paths.map((p) => [p, 0]));
  for (const e of edges) into.set(e.to, (into.get(e.to) ?? 0) + 1);
  const col = new Map<string, number>();
  const roots = paths.filter((p) => !into.get(p));
  const queue = (roots.length ? roots : paths.slice(0, 1)).map((p) => { col.set(p, 0); return p; });
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]!;
    for (const e of edges.filter((x) => x.from === p)) {
      const c = col.get(p)! + 1;
      if (!col.has(e.to) || (col.get(e.to)! < c && c < 8)) { col.set(e.to, c); queue.push(e.to); }
    }
  }
  for (const p of paths) if (!col.has(p)) col.set(p, 0);
  const rows = new Map<number, number>();
  const order = [...paths].sort((a, b) => col.get(a)! - col.get(b)! || dirOf(a).localeCompare(dirOf(b)) || a.localeCompare(b));
  const nodes = order.map((p) => {
    const c = col.get(p)!;
    const r = rows.get(c) ?? 0;
    rows.set(c, r + 1);
    return { id: p, name: base(p), dir: dirOf(p), kind: kindOf(p), col: c, row: r };
  });
  return { nodes, edges };
}

/** Files with a test: named like one (cart.test.js, test_cart.py) or imported by a test file. */
export function testedFiles(files: Files, edges = graphOf(files).edges) {
  const out = new Set<string>();
  const paths = Object.keys(files);
  for (const p of paths) {
    if (isTest(p)) continue;
    const stem = base(p).replace(/\.[^.]+$/, '');
    if (paths.some((t) => isTest(t) && new RegExp(`(^|/)(test_${stem}\\.py|${stem}_test\\.py|${stem}\\.(test|spec)\\.[jt]sx?)$`).test(t))) out.add(p);
  }
  for (const e of edges) if (isTest(e.from) && !isTest(e.to)) out.add(e.to);
  return out;
}

export type DiffLine = { t: ' ' | '+' | '-'; s: string; a?: number; b?: number };
/** A line diff (longest common subsequence). Long files fall back to "all removed, all added". */
export function diffLines(before: string | null, after: string | null): DiffLine[] {
  const A = before === null ? [] : before.replace(/\n$/, '').split('\n');
  const B = after === null ? [] : after.replace(/\n$/, '').split('\n');
  if (A.length * B.length > 4_000_000) return [...A.map((s, i) => ({ t: '-' as const, s, a: i + 1 })), ...B.map((s, i) => ({ t: '+' as const, s, b: i + 1 }))];
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = A[i] === B[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out.push({ t: ' ', s: A[i]!, a: i + 1, b: j + 1 }); i++; j++; }
    else if (j < m && (i >= n || L[i]![j + 1]! >= L[i + 1]![j]!)) { out.push({ t: '+', s: B[j]!, b: j + 1 }); j++; }
    else { out.push({ t: '-', s: A[i]!, a: i + 1 }); i++; }
  }
  return out;
}
/** Only the changed lines and three lines around them. */
export function hunks(lines: DiffLine[], ctx = 3) {
  const keep = new Set<number>();
  lines.forEach((l, i) => { if (l.t !== ' ') for (let k = i - ctx; k <= i + ctx; k++) keep.add(k); });
  const out: (DiffLine | { gap: number })[] = [];
  let gap = 0;
  lines.forEach((l, i) => { if (keep.has(i)) { if (gap) out.push({ gap }); gap = 0; out.push(l); } else gap++; });
  if (gap && out.length) out.push({ gap });
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const KW = /\b(?:const|let|var|function|return|if|else|for|while|of|in|new|class|extends|import|from|export|default|async|await|try|catch|finally|throw|typeof|def|lambda|with|as|pass|None|True|False|null|undefined|true|false|this|self|elif|not|and|or|is|yield|switch|case|break|continue)\b/;
/** Light syntax colours for the code view: comments, strings, keywords, numbers and tags. */
export function highlight(src: string, path: string) {
  const py = /\.py$/.test(path), html = /\.(html?|svg|xml)$/.test(path), css = /\.css$/.test(path), md = /\.md$/.test(path);
  if (md) return esc(src).replace(/^(#{1,6} .*)$/gm, '<i class="k">$1</i>');
  const rules: [RegExp, string][] = [
    [html ? /<!--[\s\S]*?-->/ : py ? /#[^\n]*/ : css ? /\/\*[\s\S]*?\*\// : /\/\/[^\n]*|\/\*[\s\S]*?\*\//, 'c'],
    [/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/, 's'],
    ...(html ? [[/<\/?[a-zA-Z][\w-]*|\/?>/, 'k'] as [RegExp, string], [/\b[a-z-]+(?==)/, 'a'] as [RegExp, string]] : []),
    ...(css ? [[/[.#]?[a-zA-Z][\w-]*(?=\s*[{,])|@[a-z-]+/, 'k'] as [RegExp, string], [/\b[a-z-]+(?=\s*:)/, 'a'] as [RegExp, string]] : []),
    ...(!html && !css ? [[KW, 'k'] as [RegExp, string]] : []),
    [/\b\d+(?:\.\d+)?\b/, 'n'],
  ];
  const big = new RegExp(rules.map(([r]) => `(${r.source})`).join('|'), 'g');
  let out = '', at = 0;
  for (const m of src.matchAll(big)) {
    const g = m.slice(1).findIndex((x) => x !== undefined);
    out += esc(src.slice(at, m.index)) + `<i class="${rules[g]![1]}">${esc(m[0])}</i>`;
    at = m.index! + m[0].length;
  }
  return out + esc(src.slice(at));
}

// ── A small zip (stored, no compression): download the whole project with no library ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(files: Files, folder: string) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [p, content] of Object.entries(files)) {
    const name = enc.encode(`${folder}/${p}`), data = enc.encode(content), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, 0, 2], [12, 0x21, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]].forEach(([o, v, s]) => (s === 4 ? head.setUint32(o!, v!, true) : head.setUint16(o!, v!, true)));
    const cen = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, 0, 2], [14, 0x21, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]].forEach(([o, v, s]) => (s === 4 ? cen.setUint32(o!, v!, true) : cen.setUint16(o!, v!, true)));
    parts.push(new Uint8Array(head.buffer), name, data);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  const count = Object.keys(files).length;
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, count, 2], [10, count, 2], [12, size, 4], [16, offset, 4], [20, 0, 2]].forEach(([o, v, s]) => (s === 4 ? end.setUint32(o!, v!, true) : end.setUint16(o!, v!, true)));
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' });
}

/** Reads files you picked (or a folder): text only, skipping build output and anything binary. */
export async function readPicked(list: FileList | File[]) {
  const files: Files = {};
  const skipped: string[] = [];
  let total = 0;
  for (const f of Array.from(list)) {
    const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split('/');
    const p = (rel.length > 1 ? rel.slice(1) : rel).join('/');
    if (/(^|\/)(node_modules|\.git|dist|build|__pycache__|\.venv)\//.test(p) || f.size > 400_000 || total + f.size > 2_000_000 || Object.keys(files).length >= 300) { skipped.push(p); continue; }
    const text = await f.text();
    if (text.includes('\u0000')) { skipped.push(p); continue; }
    files[p] = text;
    total += f.size;
  }
  return { files, skipped };
}
