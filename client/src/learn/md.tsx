import { Fragment, useMemo, type ReactNode } from 'react'
import katex from 'katex'
import { mathLabelled } from './mathLabelled'
import { displayBlock, inlineTokens } from './mdInline'
import 'katex/dist/katex.min.css'
import { cn } from '@/lib/utils'
import { tokenize } from './engine/code'
import type { Lang } from './engine/types'

/**
 * A small Markdown renderer for lesson text: headings, paragraphs, lists,
 * tables, block quotes, fenced code, **bold**, *italic*, `code`, links and
 * $inline$ / $$display$$ maths (KaTeX). No HTML is ever injected except
 * KaTeX's own output.
 */

function math(src: string, display: boolean) {
  try {
    // Long inline maths may wrap after a comma or a plus on narrow screens.
    const body = display ? src : src.replace(/(?<!\\)([,+])/g, '$1\\allowbreak ')
    return katex.renderToString(body, { displayMode: display, throwOnError: false, strict: false })
  } catch {
    return src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
}

export function Inline({ text, header }: { text: string; header?: boolean }) {
  // The tokens (and their order) live in mdInline.ts, shared with the GATE
  // rendering audit. <u>underline</u> and <br> are the only HTML the
  // (transcribed) GATE papers use; both become React elements and nothing is
  // injected except KaTeX's own output.
  const nodes: ReactNode[] = []
  let k = 0
  for (const t of inlineTokens(text)) {
    switch (t.k) {
      case 'text':
      case 'escape':
        nodes.push(t.s)
        break
      case 'math':
        nodes.push(
          t.display && !header ? (
            <span key={k++} className="md-display md-display-inline" dangerouslySetInnerHTML={{ __html: math(t.tex, true) }} />
          ) : (
            <span key={k++} className="md-math" dangerouslySetInnerHTML={{ __html: header ? mathLabelled(t.tex) : math(t.tex, false) }} />
          ),
        )
        break
      case 'code':
        nodes.push(<code key={k++}>{t.s}</code>)
        break
      case 'bold':
        nodes.push(<strong key={k++}><Inline text={t.inner} header={header} /></strong>)
        break
      case 'italic':
        nodes.push(<em key={k++}><Inline text={t.inner} header={header} /></em>)
        break
      case 'underline':
        nodes.push(<u key={k++}><Inline text={t.inner} /></u>)
        break
      case 'image':
        nodes.push(
          <img
            key={k++}
            src={t.src}
            alt={t.alt || 'Figure'}
            loading="lazy"
            className="inline-block max-h-56 max-w-full rounded-xl border border-border bg-bg-surface-2 p-2 shadow-sm my-1.5 align-middle object-contain"
          />,
        )
        break
      case 'link': {
        const external = /^https?:/.test(t.href)
        nodes.push(
          <a key={k++} href={t.href} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}>
            {t.label}
          </a>,
        )
        break
      }
      case 'br':
        nodes.push(<br key={k++} />)
        break
    }
  }
  return <>{nodes.map((n, i) => (typeof n === 'string' ? <Fragment key={`t${i}`}>{n}</Fragment> : n))}</>
}

const MD_NUMBER = /^[\s(`]*[-+−±]?\s*[\d.,]+\s*(%|[kKMG]|ns|ms|s)?[\s)`]*$/

export function CodeBlock({ code, lang }: { code: string; lang: Lang }) {
  return (
    <pre className="md-pre" tabIndex={0}>
      {code.split('\n').map((line, i) => (
        <div key={i}>
          {tokenize(line, lang).map((t, k) => (
            <span key={k} className={t.k ? `tok-${t.k}` : undefined}>
              {t.t}
            </span>
          ))}
          {line === '' ? ' ' : null}
        </div>
      ))}
    </pre>
  )
}

type MdNode =
  | { k: 'h'; level: number; text: string }
  | { k: 'p'; text: string }
  | { k: 'ul' | 'ol'; items: string[] }
  | { k: 'quote'; text: string }
  | { k: 'code'; lang: string; code: string }
  | { k: 'math'; tex: string }
  | { k: 'table'; head: string[]; rows: string[][] }
  | { k: 'hr' }

function parse(src: string): MdNode[] {
  const lines = src.replace(/^\n+|\s+$/g, '').split('\n').map((l) => l.replace(/^ {0,6}/, (m) => m))
  // strip common indentation (content is authored inside template literals)
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length))
  const L = lines.map((l) => l.slice(indent))
  const out: MdNode[] = []
  let i = 0
  const isBlank = (s: string) => !s.trim()
  while (i < L.length) {
    const line = L[i]
    if (isBlank(line)) {
      i++
      continue
    }
    const fence = /^```(\w*)/.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < L.length && !/^```/.test(L[i])) body.push(L[i++])
      i++
      out.push({ k: 'code', lang: fence[1] || 'pseudo', code: body.join('\n') })
      continue
    }
    if (/^\$\$/.test(line)) {
      const block = displayBlock(L, i)
      if (!block) {
        // Never closed: everything left is the maths (KaTeX shows the error).
        out.push({ k: 'math', tex: [line.replace(/^\$\$/, ''), ...L.slice(i + 1)].join('\n') })
        break
      }
      out.push({ k: 'math', tex: block.tex })
      // Words after the closing $$ on the same line read on as a new line.
      if (block.rest) L[block.end] = block.rest
      else block.end++
      i = block.end
      continue
    }
    const h = /^(#{2,4})\s+(.*)/.exec(line)
    if (h) {
      out.push({ k: 'h', level: h[1].length, text: h[2] })
      i++
      continue
    }
    if (/^---+\s*$/.test(line)) {
      out.push({ k: 'hr' })
      i++
      continue
    }
    if (/^\|/.test(line)) {
      const rows: string[][] = []
      while (i < L.length && /^\|/.test(L[i])) {
        rows.push(L[i].replace(/^\||\|\s*$/g, '').split('|').map((c) => c.trim()))
        i++
      }
      const [head, , ...rest] = rows
      out.push({ k: 'table', head, rows: rest })
      continue
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = []
      while (i < L.length && /^>\s?/.test(L[i])) body.push(L[i++].replace(/^>\s?/, ''))
      out.push({ k: 'quote', text: body.join(' ') })
      continue
    }
    if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\./.test(line)
      const items: string[] = []
      while (i < L.length && (/^[-*]\s+/.test(L[i]) || /^\d+\.\s+/.test(L[i]) || (/^\s{2,}\S/.test(L[i]) && items.length))) {
        if (/^\s{2,}\S/.test(L[i])) items[items.length - 1] += ' ' + L[i].trim()
        else items.push(L[i].replace(/^([-*]|\d+\.)\s+/, ''))
        i++
      }
      out.push({ k: ordered ? 'ol' : 'ul', items })
      continue
    }
    const para: string[] = []
    while (i < L.length && !isBlank(L[i]) && !/^(#{2,4}\s|```|\||>|[-*]\s|\d+\.\s|\$\$|---)/.test(L[i])) para.push(L[i++].trim())
    if (para.length) out.push({ k: 'p', text: para.join(' ') })
    else i++
  }
  return out
}

export function Markdown({ md, className }: { md: string; className?: string }) {
  const nodes = useMemo(() => parse(md), [md])
  return (
    <div className={cn('md', className)}>
      {nodes.map((n, i) => {
        switch (n.k) {
          case 'h': {
            const Tag = (`h${n.level}` as 'h2' | 'h3' | 'h4')
            return (
              <Tag key={i}>
                <Inline text={n.text} />
              </Tag>
            )
          }
          case 'p':
            return (
              <p key={i}>
                <Inline text={n.text} />
              </p>
            )
          case 'ul':
          case 'ol': {
            const Tag = n.k
            return (
              <Tag key={i}>
                {n.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </Tag>
            )
          }
          case 'quote':
            return (
              <blockquote key={i}>
                <Inline text={n.text} />
              </blockquote>
            )
          case 'code':
            return <CodeBlock key={i} code={n.code} lang={(['cpp', 'java', 'python', 'js', 'c'].includes(n.lang) ? n.lang : 'pseudo') as Lang} />
          case 'math':
            return <div key={i} className="md-display" tabIndex={0} dangerouslySetInnerHTML={{ __html: math(n.tex, true) }} />
          case 'table': {
            // Columns of plain numbers line up on the right (tabular figures).
            const numCols = n.head.map((_, k) => n.rows.length > 0 && n.rows.every((r) => MD_NUMBER.test(r[k] ?? '') && /\d/.test(r[k] ?? '')))
            return (
              <div key={i} className="md-table-wrap" tabIndex={0} role="group" aria-label="Table, scrolls sideways">
                <table>
                  <thead>
                    <tr>
                      {n.head.map((c, j) => (
                        c.trim() ? (
                          <th key={j} className={numCols[j] ? 'is-num' : undefined}>
                            <Inline text={c} header />
                          </th>
                        ) : (
                          <td key={j} />
                        )
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {n.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k} className={numCols[k] ? 'is-num' : undefined}>
                            <Inline text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
          case 'hr':
            return <hr key={i} />
        }
      })}
    </div>
  )
}
