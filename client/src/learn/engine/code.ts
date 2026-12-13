import type { Lang } from './types'

export interface ParsedCode {
  lines: string[]
  /** step id → 0-based line indexes */
  steps: Map<string, number[]>
}

const MARK = /\s*(?:\/\/|#|--)\s*@([\w,.-]+)\s*$/
/** A marker after a real comment: `x = 1   // 1 op   @init` keeps "// 1 op". */
const MARK_NOTE = /(\/\/|#)(\s*)([^@]*?\S)\s+@([\w,.-]+)\s*$/

/**
 * Code is authored with trailing step markers, e.g.
 *   `if (a[j] < a[best]) best = j;   // @compare`
 * The marker is stripped from what the learner sees and remembered as
 * "this line belongs to step compare". A line may carry several steps
 * (`@compare,swap`), and a step may span several lines.
 */
export function parseCode(src: string): ParsedCode {
  const raw = src.replace(/^\n+|\s+$/g, '').split('\n')
  const lines: string[] = []
  const steps = new Map<string, number[]>()
  raw.forEach((line, i) => {
    const m = MARK.exec(line)
    const n = m ? null : MARK_NOTE.exec(line)
    if (m) {
      for (const s of m[1].split(',')) steps.set(s, [...(steps.get(s) ?? []), i])
      lines.push(line.slice(0, m.index).replace(/\s+$/, ''))
    } else if (n) {
      for (const s of n[4].split(',')) steps.set(s, [...(steps.get(s) ?? []), i])
      lines.push(line.slice(0, n.index) + n[1] + n[2] + n[3])
    } else lines.push(line)
  })
  return { lines, steps }
}

const cache = new Map<string, ParsedCode>()
export function parsed(src: string): ParsedCode {
  let p = cache.get(src)
  if (!p) {
    p = parseCode(src)
    cache.set(src, p)
  }
  return p
}

/* ── A tiny, dependable syntax highlighter (keywords, strings, numbers, comments) ── */

const KW: Record<Lang, string[]> = {
  pseudo: ['function', 'for', 'to', 'downto', 'while', 'do', 'if', 'else', 'then', 'return', 'and', 'or', 'not', 'end', 'each', 'in', 'step', 'swap', 'break', 'continue', 'true', 'false'],
  cpp: ['int', 'long', 'void', 'for', 'while', 'if', 'else', 'return', 'auto', 'const', 'vector', 'std', 'using', 'namespace', 'bool', 'true', 'false', 'break', 'continue', 'size_t', 'include', 'string', 'double', 'swap', 'new', 'delete', 'nullptr', 'struct', 'class', 'template', 'typename', 'unordered_map', 'cin', 'cout', 'main'],
  java: ['int', 'long', 'void', 'for', 'while', 'if', 'else', 'return', 'public', 'static', 'class', 'new', 'boolean', 'true', 'false', 'break', 'continue', 'final', 'private', 'import', 'String', 'double', 'null', 'HashMap', 'Map', 'ArrayList', 'List'],
  python: ['def', 'for', 'in', 'range', 'while', 'if', 'elif', 'else', 'return', 'and', 'or', 'not', 'is', 'True', 'False', 'None', 'break', 'continue', 'pass', 'len', 'import', 'from', 'as', 'class', 'lambda', 'print', 'self', 'try', 'except', 'finally', 'raise', 'with', 'yield', 'global', 'nonlocal', 'assert', 'del', 'async', 'await', 'match', 'case'],
  js: ['function', 'for', 'while', 'if', 'else', 'return', 'const', 'let', 'var', 'of', 'in', 'true', 'false', 'null', 'undefined', 'break', 'continue', 'new', 'class', 'Map', 'Math'],
  c: ['int', 'long', 'void', 'for', 'while', 'if', 'else', 'return', 'const', 'struct', 'sizeof', 'malloc', 'free', 'realloc', 'include', 'break', 'continue', 'NULL', 'bool', 'true', 'false', 'size_t', 'printf', 'scanf', 'main'],
}

/** The Programming Languages course's other languages, and fuller lists for whole programs. */
const KW_MORE: Record<string, string[]> = {
  go: ['package', 'import', 'func', 'var', 'const', 'type', 'struct', 'interface', 'map', 'chan', 'go', 'defer', 'select', 'switch', 'case', 'default', 'fallthrough', 'for', 'range', 'if', 'else', 'return', 'break', 'continue', 'goto', 'true', 'false', 'nil', 'int', 'int8', 'int16', 'int32', 'int64', 'uint', 'uint8', 'uint32', 'uint64', 'float32', 'float64', 'string', 'bool', 'byte', 'rune', 'error', 'make', 'new', 'len', 'cap', 'append', 'panic', 'recover', 'any'],
  rust: ['fn', 'let', 'mut', 'const', 'static', 'struct', 'enum', 'impl', 'trait', 'type', 'pub', 'use', 'mod', 'crate', 'self', 'Self', 'super', 'match', 'if', 'else', 'loop', 'while', 'for', 'in', 'return', 'break', 'continue', 'as', 'ref', 'move', 'where', 'dyn', 'unsafe', 'async', 'await', 'true', 'false', 'Some', 'None', 'Ok', 'Err', 'Option', 'Result', 'Box', 'Vec', 'String', 'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'u8', 'u16', 'u32', 'u64', 'u128', 'usize', 'f32', 'f64', 'bool', 'char', 'str'],
  cpp: ['char', 'float', 'short', 'unsigned', 'signed', 'public', 'private', 'protected', 'virtual', 'override', 'static', 'this', 'operator', 'friend', 'enum', 'union', 'switch', 'case', 'default', 'do', 'try', 'catch', 'throw', 'noexcept', 'constexpr', 'explicit', 'inline', 'mutable', 'typedef', 'map', 'set', 'pair', 'unique_ptr', 'shared_ptr', 'endl', 'sizeof', 'final', 'goto'],
  c: ['char', 'float', 'double', 'short', 'unsigned', 'signed', 'static', 'extern', 'enum', 'union', 'typedef', 'switch', 'case', 'default', 'do', 'goto', 'volatile', 'register', 'define', 'ifdef', 'ifndef', 'endif', 'calloc', 'puts', 'putchar', 'getchar', 'stdio', 'stdlib'],
  java: ['char', 'float', 'short', 'byte', 'protected', 'abstract', 'interface', 'extends', 'implements', 'super', 'this', 'switch', 'case', 'default', 'do', 'try', 'catch', 'finally', 'throw', 'throws', 'enum', 'record', 'sealed', 'permits', 'var', 'instanceof', 'synchronized', 'volatile', 'package', 'Integer', 'Long', 'Object', 'System', 'Set', 'HashSet', 'Override'],
  js: ['async', 'await', 'yield', 'typeof', 'instanceof', 'this', 'super', 'extends', 'static', 'get', 'set', 'switch', 'case', 'default', 'do', 'try', 'catch', 'finally', 'throw', 'delete', 'import', 'export', 'from', 'Set', 'Promise', 'console', 'Array', 'Object', 'Number', 'String', 'JSON'],
}

export interface Tok {
  t: string
  k?: 'kw' | 'str' | 'num' | 'com' | 'fn'
}

/** Where a comment starts on this line, skipping comment marks inside quotes ("C#" is not a comment); −1 if none. */
function commentStart(line: string, mark: string): number {
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (line.startsWith(mark, i)) return i
  }
  return -1
}

export function tokenize(line: string, lang: Lang | 'go' | 'rust'): Tok[] {
  const kws = new Set([...((KW as Record<string, string[]>)[lang] ?? []), ...(KW_MORE[lang] ?? [])])
  const out: Tok[] = []
  const comment = lang === 'python' ? '#' : lang === 'pseudo' ? '//' : '//'
  const re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)|(\s+)|(.)/g
  const ci = commentStart(line, comment)
  const code = ci >= 0 ? line.slice(0, ci) : line
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    if (m[1]) out.push({ t: m[1], k: 'str' })
    else if (m[2]) out.push({ t: m[2], k: 'num' })
    else if (m[3]) out.push({ t: m[3], k: kws.has(m[3]) ? 'kw' : 'fn' })
    else if (m[4]) out.push({ t: m[4], k: kws.has(m[4]) ? 'kw' : undefined })
    else out.push({ t: m[0] })
  }
  if (ci >= 0) out.push({ t: line.slice(ci), k: 'com' })
  return out
}
