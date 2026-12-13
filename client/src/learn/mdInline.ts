/*
  The inline tokens of the lesson / question Markdown (md.tsx), kept free of
  React and KaTeX so scripts and tests can use the very same rules
  (scripts/gate/audit-render.mjs, tests/md-inline.test.js).

  Two passes, so emphasis can never cut into maths:
    1. ATOMS are set aside first, leftmost first: a backslash escape (\_ \* \$
       …: the character itself, as in CommonMark), $$display maths$$ written
       inside a line, $inline maths$ (one line; \$ inside is a literal
       dollar) and `code`.
    2. The rest is read for **bold**, *italic*, ![image](src), [link](href),
       <u>underline</u> and <br>. A * inside maths ($a*b$) is invisible here,
       so it can't start or end an italic run.
*/
const ATOM_RE = /(\\[\\`*_{}[\]()#+\-.!|$<>~^])|(\$\$(?:\\.|[^$\\])+\$\$)|(\$(?:\\.|[^$\\\n])+\$)|(`[^`]+`)/g
const REST_RE = /(\uE000\d+\uE001)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(!\[[^\]]*\]\([^)]+\))|(\[[^\]]+\]\([^)]+\))|(<u>[^<]+<\/u>)|(<br\s*\/?>)/g

export type InlineToken =
  | { k: 'text'; s: string }
  | { k: 'escape'; s: string }
  | { k: 'math'; tex: string; display?: true }
  | { k: 'code'; s: string }
  | { k: 'bold' | 'italic' | 'underline'; inner: string }
  | { k: 'image'; alt: string; src: string }
  | { k: 'link'; label: string; href: string }
  | { k: 'br' }

function atom(tok: string): InlineToken {
  if (tok[0] === '\\') return { k: 'escape', s: tok.slice(1) }
  if (tok[0] === '`') return { k: 'code', s: tok.slice(1, -1) }
  if (tok.startsWith('$$')) return { k: 'math', tex: tok.slice(2, -2), display: true }
  return { k: 'math', tex: tok.slice(1, -1) }
}

/** Split one line (or joined paragraph) of inline Markdown into tokens. */
export function inlineTokens(text: string): InlineToken[] {
  const atoms: string[] = []
  const masked = text.replace(new RegExp(ATOM_RE.source, 'g'), (m) => `\uE000${atoms.push(m) - 1}\uE001`)
  // Put the atoms back into text that is read again (bold / italic insides).
  const unmask = (s: string) => s.replace(/\uE000(\d+)\uE001/g, (_, i: string) => atoms[Number(i)])
  const out: InlineToken[] = []
  const re = new RegExp(REST_RE.source, 'g')
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(masked))) {
    if (m.index > last) out.push({ k: 'text', s: unmask(masked.slice(last, m.index)) })
    const tok = m[0]
    if (m[1]) out.push(atom(atoms[Number(tok.slice(1, -1))]))
    else if (m[2]) out.push({ k: 'bold', inner: unmask(tok.slice(2, -2)) })
    else if (m[3]) out.push({ k: 'italic', inner: unmask(tok.slice(1, -1)) })
    else if (m[4]) {
      const [, alt, src] = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(unmask(tok))!
      out.push({ k: 'image', alt, src })
    } else if (m[5]) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(unmask(tok))!
      out.push({ k: 'link', label, href })
    } else if (m[6]) out.push({ k: 'underline', inner: unmask(tok.slice(3, -4)) })
    else if (m[7]) out.push({ k: 'br' })
    last = m.index + tok.length
  }
  if (last < masked.length) out.push({ k: 'text', s: unmask(masked.slice(last)) })
  return out
}

/**
 * Lines of a block that opens with $$: the display maths and whatever follows
 * its closing $$ on the same line (shown as an ordinary line after it).
 * `start` is the index of the opening line. Returns null when $$ never closes.
 */
export function displayBlock(lines: string[], start: number): { tex: string; rest: string; end: number } | null {
  const first = lines[start].replace(/^\s*\$\$/, '')
  const close = (s: string) => {
    for (let j = 0; j + 1 < s.length; j++) {
      if (s[j] === '\\') j++
      else if (s[j] === '$' && s[j + 1] === '$') return j
    }
    return -1
  }
  let at = close(first)
  if (at >= 0) return { tex: first.slice(0, at), rest: first.slice(at + 2).trim(), end: start }
  const body = [first]
  for (let i = start + 1; i < lines.length; i++) {
    at = close(lines[i])
    if (at >= 0) {
      body.push(lines[i].slice(0, at))
      return { tex: body.join('\n'), rest: lines[i].slice(at + 2).trim(), end: i }
    }
    body.push(lines[i])
  }
  return null
}
