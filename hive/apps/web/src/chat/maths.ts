// Loaded only when an answer has maths: KaTeX turns the marked TeX into typeset maths (with MathML for screen readers).
import katex from 'katex';
import 'katex/dist/katex.min.css';
import '../styles/math.css';

export function typeset(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-tex]').forEach((el) => {
    const tex = el.dataset.tex ?? '';
    if (el.dataset.done === tex) return;
    const block = el.classList.contains('math-block');
    try {
      katex.render(tex, el, { displayMode: block, throwOnError: true, output: 'htmlAndMathml', trust: false, strict: 'ignore', maxSize: 40, maxExpand: 400 });
      el.classList.remove('math-bad');
      if (block) { el.tabIndex = 0; el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Formula'); }
    } catch {
      el.textContent = block ? tex : `$${tex}$`;
      el.classList.add('math-bad');
      el.title = 'This formula could not be drawn';
    }
    el.dataset.done = tex;
  });
}
