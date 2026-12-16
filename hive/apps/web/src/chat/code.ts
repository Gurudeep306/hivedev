// Loaded only when an answer has a code block. A small tokenizer, not a full parser: comments, strings, numbers,
// keywords, calls and type names, coloured in Hive's quiet palette (honey for keywords, greys for the rest).
import '../styles/code.css';

const NAMES: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', py: 'Python', python: 'Python',
  sh: 'Shell', bash: 'Bash', zsh: 'Shell', shell: 'Shell', console: 'Terminal', json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', html: 'HTML',
  xml: 'XML', css: 'CSS', scss: 'SCSS', sql: 'SQL', go: 'Go', rust: 'Rust', rs: 'Rust', java: 'Java', kotlin: 'Kotlin', kt: 'Kotlin', swift: 'Swift',
  c: 'C', cpp: 'C++', 'c++': 'C++', cs: 'C#', csharp: 'C#', php: 'PHP', rb: 'Ruby', ruby: 'Ruby', dart: 'Dart', lua: 'Lua', r: 'R', md: 'Markdown',
  markdown: 'Markdown', diff: 'Diff', dockerfile: 'Dockerfile', graphql: 'GraphQL', text: 'Text', txt: 'Text', plaintext: 'Text',
};
const KW = new Set(('abstract as async await break case catch class const continue def default defer del do elif else enum except export extends '
  + 'false final finally fn for from func function go if impl implements import in instanceof interface is lambda let loop match mod module mut '
  + 'namespace new nil none not null of or and package pass private protected pub public raise return self static struct super switch this throw '
  + 'trait true try type typeof undefined union unsafe use val var void where while with yield select insert update delete create table into values '
  + 'join left right inner outer on group order by limit having distinct begin end then fi done esac echo local export').split(' '));
const HASH = /^(py|python|sh|bash|zsh|shell|console|yaml|yml|toml|rb|ruby|r|dockerfile)$/;
const DASH = /^(sql|lua)$/;

const esc = (s: string) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));

export function highlight(src: string, lang: string): string {
  if (lang === 'diff') return src.split('\n').map((l) => `<span class="${l.startsWith('+') ? 't-add' : l.startsWith('-') ? 't-del' : l.startsWith('@@') ? 't-c' : ''}">${esc(l)}</span>`).join('\n');
  if (/^(text|txt|plaintext|md|markdown)$/.test(lang)) return esc(src);
  const markup = /^(html|xml|svg|vue)$/.test(lang);
  const parts = [
    markup ? '<!--[\\s\\S]*?(?:-->|$)' : '\\/\\*[\\s\\S]*?(?:\\*\\/|$)',
    HASH.test(lang) ? '#.*' : DASH.test(lang) ? '--.*' : markup ? '(?!)' : '\\/\\/.*',
    '"(?:\\\\.|[^"\\\\\\n])*"?', "'(?:\\\\.|[^'\\\\\\n])*'?", '`(?:\\\\.|[^`\\\\])*`?',
    '\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?\\b|\\b0x[\\da-f]+\\b',
    markup ? '<\\/?[\\w-]+|\\/?>' : '(?!)',
    '[A-Za-z_$][\\w$]*',
  ];
  const re = new RegExp(parts.map((p) => `(${p})`).join('|'), 'gi');
  let out = '', at = 0;
  for (const m of src.matchAll(re)) {
    out += esc(src.slice(at, m.index));
    const t = m[0];
    const cls = m[1] || m[2] ? 't-c' : m[3] || m[4] || m[5] ? 't-s' : m[6] ? 't-n' : m[7] ? 't-k'
      : KW.has(markup ? '' : t) || (lang === 'sql' && KW.has(t.toLowerCase())) ? 't-k'
      : src[m.index + t.length] === '(' ? 't-f'  : '';
    out += cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t);
    at = m.index + t.length;
  }
  return out + esc(src.slice(at));
}

/** Gives a <pre> a header (language, line count, wrap, copy) and colours its code. Safe to call again. */
export function decorate(pre: HTMLPreElement) {
  const code = pre.querySelector('code');
  if (!code) return;
  const lang = (/language-([\w+#-]+)/.exec(code.className)?.[1] ?? '').toLowerCase();
  const src = code.textContent ?? '';
  if (code.dataset.src !== src) {
    code.innerHTML = highlight(src.replace(/\n$/, ''), lang);
    code.dataset.src = src;
  }
  let box = pre.parentElement;
  if (!box?.classList.contains('md-code')) {
    box = document.createElement('figure');
    box.className = 'md-code';
    pre.replaceWith(box);
    const head = document.createElement('figcaption');
    head.className = 'code-head';
    head.innerHTML = '<span class="code-lang"></span><span class="code-lines"></span><button type="button" class="code-btn code-wrap" aria-pressed="false">Wrap</button><button type="button" class="code-btn code-cp" aria-label="Copy code">Copy</button>';
    box.append(head, pre);
    const wrap = head.querySelector<HTMLButtonElement>('.code-wrap')!;
    wrap.onclick = () => { const on = box!.classList.toggle('wrap'); wrap.setAttribute('aria-pressed', String(on)); };
    const cp = head.querySelector<HTMLButtonElement>('.code-cp')!;
    cp.onclick = () => { void navigator.clipboard.writeText(pre.querySelector('code')?.dataset.src ?? ''); cp.textContent = 'Copied'; cp.classList.add('ok'); setTimeout(() => { cp.textContent = 'Copy'; cp.classList.remove('ok'); }, 1400); };
  }
  const lines = src.replace(/\n$/, '').split('\n').length;
  box.querySelector('.code-lang')!.textContent = NAMES[lang] ?? (lang ? lang.toUpperCase() : 'Code');
  box.querySelector('.code-lines')!.textContent = `${lines} line${lines === 1 ? '' : 's'}`;
  pre.tabIndex = 0;
}
