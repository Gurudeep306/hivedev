// Loaded only when an answer has a ```mermaid block: Mermaid draws it in Hive's colours (honey lines on quiet panels),
// in a card with the diagram's kind, a Source toggle, Copy and an SVG download. Redrawn when the theme changes.
import mermaid from 'mermaid';
import '../styles/code.css';
import '../styles/diagram.css';

const KINDS: [RegExp, string][] = [
  [/^(flowchart|graph)\b/, 'Flowchart'], [/^sequenceDiagram/, 'Sequence'], [/^classDiagram/, 'Classes'], [/^stateDiagram/, 'States'],
  [/^erDiagram/, 'Data model'], [/^journey/, 'Journey'], [/^gantt/, 'Timeline'], [/^pie/, 'Pie chart'], [/^mindmap/, 'Mind map'],
  [/^timeline/, 'Timeline'], [/^gitGraph/, 'Git graph'], [/^quadrantChart/, 'Quadrant'], [/^xychart/, 'Chart'], [/^sankey/, 'Sankey'],
  [/^block/, 'Blocks'], [/^architecture/, 'Architecture'], [/^kanban/, 'Kanban'],
];
const kind = (src: string) => KINDS.find(([re]) => re.test(src.replace(/^(%%.*\n|---[\s\S]*?---\s*)*/m, '').trimStart()))?.[1] ?? 'Diagram';

// Mermaid can't read oklch(), so the theme's colours are turned into rgb through a 1-pixel canvas.
const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
function rgb(v: string) {
  px.clearRect(0, 0, 1, 1); px.fillStyle = '#000'; px.fillStyle = v; px.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = px.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a! / 255).toFixed(3)})`;
}
let themed = '';
function theme() {
  const t = document.documentElement.dataset.theme ?? 'dark';
  if (themed === t) return;
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => rgb(cs.getPropertyValue(n).trim());
  const [raised, sunken, panel, text, text2, text3, honey, line2] = ['--raised', '--sunken', '--panel', '--text', '--text-2', '--text-3', '--honey', '--line-2'].map(v) as string[];
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: 'base', layout: 'dagre', look: 'classic', darkMode: t !== 'light', fontFamily: cs.getPropertyValue('--sans'),
    flowchart: { curve: 'basis', htmlLabels: false, padding: 14 }, sequence: { mirrorActors: false }, pie: { textPosition: 0.62 },
    themeVariables: {
      background: 'transparent', fontSize: '14px',
      primaryColor: raised, primaryTextColor: text, primaryBorderColor: honey, lineColor: text3,
      secondaryColor: sunken, secondaryTextColor: text2, secondaryBorderColor: line2,
      tertiaryColor: panel, tertiaryTextColor: text2, tertiaryBorderColor: line2,
      mainBkg: raised, nodeBorder: honey, clusterBkg: sunken, clusterBorder: line2, titleColor: text, edgeLabelBackground: panel, textColor: text2,
      actorBkg: raised, actorBorder: honey, actorTextColor: text, actorLineColor: text3, signalColor: text3, signalTextColor: text2, labelBoxBkgColor: sunken,
      labelBoxBorderColor: line2, noteBkgColor: sunken, noteBorderColor: honey, noteTextColor: text2, activationBkgColor: sunken,
      pie1: honey, pieStrokeColor: panel, pieOuterStrokeColor: line2, pieTitleTextColor: text, pieSectionTextColor: '#1a1408', pieLegendTextColor: text2,
    },
  });
  themed = t;
}

let n = 0;
async function render(box: HTMLElement) {
  const src = box.dataset.src ?? '';
  const view = box.querySelector<HTMLElement>('.dg-view')!;
  theme();
  try {
    const { svg } = await mermaid.render(`hive-dg-${++n}`, src);
    view.innerHTML = svg;
    const el = view.querySelector('svg');
    el?.setAttribute('role', 'img');
    el?.setAttribute('aria-label', `${kind(src)} diagram`);
    // Wide diagrams keep a readable size on phones and scroll inside their card instead of shrinking to fit.
    const w = el?.viewBox.baseVal?.width ?? 0;
    if (el && w) el.style.minWidth = `${Math.round(Math.min(w, 560))}px`;
    box.classList.remove('bad');
  } catch {
    view.textContent = 'This diagram could not be drawn. Its source is below.';
    box.classList.add('bad', 'src');
  }
  box.dataset.theme = themed;
}

/** Turns <pre><code class="language-mermaid"> into a drawn diagram card. Safe to call again. */
export async function draw(pre: HTMLPreElement) {
  const src = (pre.querySelector('code')?.textContent ?? '').trim();
  const box = document.createElement('figure');
  box.className = 'md-diagram';
  box.dataset.src = src;
  box.innerHTML = '<figcaption class="code-head"><span class="code-lang"></span><button type="button" class="code-btn dg-src" aria-pressed="false">Source</button><button type="button" class="code-btn dg-cp" aria-label="Copy diagram source">Copy</button><button type="button" class="code-btn dg-svg" aria-label="Download as SVG">SVG</button></figcaption><div class="dg-view"></div>';
  box.querySelector('.code-lang')!.textContent = kind(src);
  const view = box.querySelector<HTMLElement>('.dg-view')!;
  view.tabIndex = 0; view.setAttribute('role', 'group'); view.setAttribute('aria-label', `${kind(src)} diagram, scrolls sideways when wide`);
  pre.replaceWith(box);
  pre.classList.add('dg-code');
  pre.tabIndex = 0;
  box.append(pre);
  const btn = (c: string) => box.querySelector<HTMLButtonElement>(c)!;
  btn('.dg-src').onclick = () => btn('.dg-src').setAttribute('aria-pressed', String(box.classList.toggle('src')));
  btn('.dg-cp').onclick = () => { void navigator.clipboard.writeText(src); const b = btn('.dg-cp'); b.textContent = 'Copied'; b.classList.add('ok'); setTimeout(() => { b.textContent = 'Copy'; b.classList.remove('ok'); }, 1400); };
  btn('.dg-svg').onclick = () => {
    const svg = box.querySelector('.dg-view svg');
    if (!svg) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg.outerHTML], { type: 'image/svg+xml' }));
    a.download = `${kind(src).toLowerCase().replace(/\s+/g, '-')}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  await render(box);
}

new MutationObserver(() => {
  themed = '';
  document.querySelectorAll<HTMLElement>('.md-diagram').forEach((b) => { if (b.dataset.theme !== document.documentElement.dataset.theme) void render(b); });
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
