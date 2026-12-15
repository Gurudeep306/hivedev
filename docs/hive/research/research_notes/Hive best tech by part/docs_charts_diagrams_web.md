# Best free/open-source tech for Hive artifacts: documents, charts, diagrams, mind maps/whiteboards, AI web page previews (as of 15 Dec 2026)

Method: npm registry metadata (latest version, publish date, licence, React peer range) pulled live on 2026-12-15 via `registry.npmjs.org`; sizes from the Bundlephobia API on the same day (min+gzip of the whole package entry, not tree-shaken); web search and fetch of official docs/blogs. The GitHub API was blocked in this session, so GitHub stars and last-commit dates were not collected. Claims marked **[unverified]** come from background knowledge, not from a source fetched in this session.

Hive context: React 19 + Vite web app, Fastify on a 1 GB VM, ₹0 budget, AGPL-3.0. The AI writes fenced blocks `doc` (Markdown), `chart` (own JSON → own SVG), `canvas` (own JSON → own SVG), `html` (single file → sandboxed iframe). The existing renderer lives in `hive/apps/web/src/chat/Canvas.tsx`.

## Documents: rich editor for AI-written Markdown (round-trip, AI inline edit, DOCX/Google Docs export)

### Takeaway
Use **Tiptap 3 (MIT) with the official `@tiptap/markdown` extension** as the `doc` artifact editor. Build "rewrite this paragraph" yourself: send the selection to the model, show the result as an accept/reject diff, then apply it as a Tiptap transaction. For export, use the **`docx` npm package (MIT)** in the browser. `html-docx-js` is dead. BlockNote is the strongest batteries-included alternative. Its GPL-3.0 "XL" AI and DOCX packages are licence-compatible with Hive's AGPL-3.0, but it is heavier and Markdown is not its native format.

### Cited findings

**Candidate facts (npm, 2026-12-15)**

| Package | Latest | Released | Licence | React peer | Size (min / gz) |
|---|---|---|---|---|---|
| `@tiptap/react` | 3.35.2 | 2026-12-07 | MIT | ^17, ^18, ^19 | 29 KB / 9 KB (wrapper only; ProseMirror core is extra) |
| `@blocknote/react` | 0.58.0 | 2026-12-14 | MPL-2.0 | ^18, ^19 | 868 KB / 265 KB |
| `lexical` | 0.54.0 | 2026-12-02 | MIT | n/a (core) | 222 KB / 71 KB |
| `@milkdown/kit` | 7.25.0 | 2026-12-09 | MIT | n/a | not measured |
| `platejs` | 53.5.8 | 2026-12-04 | MIT | >=18 | not measured |
| `@mdxeditor/editor` | 4.6.4 | 2026-12-15 | MIT | >=18 | not measured |

Sources: [npm registry](https://registry.npmjs.org/@tiptap/react), [Bundlephobia API](https://bundlephobia.com/package/@blocknote/react)

**Tiptap Markdown**
- `@tiptap/markdown` 3.35.2 (MIT, 2026-12-07) is Tiptap's first-party bidirectional Markdown extension. A MarkedJS lexer tokenizes Markdown, extension parse handlers turn the tokens into Tiptap JSON, and render handlers turn the JSON back into Markdown. Custom nodes add `parseMarkdown` and `renderMarkdown` handlers. — [Tiptap Markdown docs](https://tiptap.dev/docs/editor/markdown); [Tiptap blog: bidirectional Markdown](https://tiptap.dev/blog/release-notes/introducing-bidirectional-markdown-support-in-tiptap)
- Round-trip caveats:
  - The changelog records a recent fix for overlapping bold and italic serialization. — [Tiptap Markdown changelog](https://tiptap.dev/docs/resources/changelog/markdown)
  - Tiptap's export docs warn that re-importing exported Markdown gives a simplified document. — [Tiptap export docs](https://tiptap.dev/docs/conversion/export/markdown/editor-extension)
- The older community package `tiptap-markdown` is superseded by the official extension. — [npm tiptap-markdown](https://npmjs.com/package/tiptap-markdown)
- Collaboration: `@tiptap/extension-collaboration` and `@tiptap/extension-collaboration-caret` (MIT, 3.35.2) build on `yjs` 13.6.33 (MIT, 2026-09-23). — [npm registry](https://registry.npmjs.org/yjs)

**BlockNote**
- The core is MPL-2.0. The `@blocknote/xl-*` packages, including `xl-ai` and `xl-docx-exporter` (both 0.58.0, 2026-12-14), are "GPL-3.0 OR PROPRIETARY". — [npm registry](https://registry.npmjs.org/@blocknote/xl-ai); [BlockNote AI docs](https://www.blocknotejs.org/docs/ai)
- Closed-source products need a commercial licence through the Business tier, listed at $390/month. An older PR shows $189/month, so the price has changed over time. — [BlockNote pricing](https://www.blocknotejs.org/pricing); [BlockNote XL commercial licence](https://www.blocknotejs.org/legal/blocknote-xl-commercial-license)
- The DOCX exporter runs fully client-side. — [BlockNote DOCX export](https://www.blocknotejs.org/docs/features/export/docx)

**DOCX export**
- `docx` 9.16.2 (MIT, released 2026-11-28) is about 82 KB gz and actively maintained. — [npm registry](https://registry.npmjs.org/docx); [Bundlephobia](https://bundlephobia.com/package/docx)
- `html-docx-js` 0.3.1 was last published 2016-05-17 and is effectively abandoned. — [npm registry](https://registry.npmjs.org/html-docx-js)

**How others do it**
- **ChatGPT** now has "writing blocks": editable drafts with formatting (bold, italics, headings, lists, checklists). You can ask for changes to selected text or the whole draft. Export options are copy, download, "Open in email", "Save as Page" and "Add to library". The help article does not mention Canvas. — [OpenAI Help: writing blocks and code blocks](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt)
- Older OpenAI help pages describe Canvas as a side editor. A third-party post claims Canvas was later removed. — [OpenAI Help: What is canvas](https://help.openai.com/en/articles/9930697-what-is-canvas); [Medium (third-party, unverified)](https://medium.com/@mubashirburfat4/i-used-chatgpts-canvas-feature-for-six-months-then-openai-quietly-killed-it-88c542f1a63f)
- **Gemini Canvas** (launched March 2025) is a side-panel document and code editor. — [TechCrunch, 18 Mar 2025](https://techcrunch.com/2025/03/18/google-brings-a-canvas-feature-to-gemini-plus-audio-overview/)

### Inferences
- **Licence fit:** AGPL-3.0 §13 and GPL-3.0 §13 explicitly allow combining GPL-3.0 and AGPL-3.0 code. So BlockNote's GPL `xl-ai` and `xl-docx-exporter` are usable for free by an AGPL project like Hive, but any downstream proprietary fork of Hive would need BlockNote's licence. Tiptap, Lexical, Milkdown and Plate (all MIT) carry no such constraint.
- **Why Tiptap over BlockNote for Hive:**
  - Markdown is Hive's storage format, and Tiptap now round-trips it first-party.
  - Tiptap is far smaller (the ProseMirror core is roughly 100 KB gz; **[unverified]**, not measured).
  - BlockNote's block model makes Markdown a lossy import/export target. **[unverified]**: BlockNote's docs call Markdown conversion lossy.
- **Tiptap AI:** Tiptap's own AI and "AI Toolkit" extensions are paid/Pro. **[unverified]** That is why I recommend building AI inline edit yourself: select text, prompt the model, show the diff, apply it. It is a modest amount of code.
- **Lexical** is MIT, from Meta, and fast. Its Markdown support (`@lexical/markdown`) is transformer-based and less complete. **[unverified]**
- **Milkdown** is Markdown-first (remark + ProseMirror) and a credible second choice if exact Markdown fidelity matters most.
- **Plate** is shadcn-styled, with a large AI plugin set. Its fast-moving major versions (53.x) mean upgrade churn.
- **Google Docs export with ₹0:** offer a .docx download, which Google Docs opens. A direct "Open in Google Docs" needs Drive API OAuth: upload the .docx or HTML with conversion to `application/vnd.google-apps.document`. **[unverified]**: this is the documented Drive conversion behaviour, but it was not re-fetched here.
- **Read-only view:** to keep the chat light, render the AI's Markdown with the existing renderer, or with `streamdown` (Apache-2.0, 2.8.3, 2026-12-14), which is built for streaming LLM Markdown. Load Tiptap lazily only when the user clicks Edit.

### Gaps
- No live source on Tiptap's AI extension pricing or licence (assumed Pro/paid).
- No measured full bundle size for Tiptap with StarterKit, Markdown and ProseMirror, nor for Milkdown or Plate.
- No independent 2026 head-to-head comparison of these editors' Markdown round-trip fidelity was found.

## Charts: ECharts vs Recharts vs Observable Plot vs Vega-Lite vs Chart.js

### Takeaway
Keep Hive's own small chart JSON → SVG renderer as the default fast path. Add **Vega-Lite (BSD-3) via `vega-embed`, lazy-loaded and themed with Hive tokens** as the "advanced chart" format.

Vega-Lite has the strongest published evidence of reliable LLM generation, is the format ChatGPT itself previews, is declarative JSON, and exports SVG/PNG. ECharts is the runner-up: richest interactivity and huge LLM familiarity, but about 359 KB gz untree-shaken.

### Cited findings

| Package | Latest | Released | Licence | Size (min / gz) | Notes |
|---|---|---|---|---|---|
| `echarts` | 6.1.0 | 2026-05-19 | Apache-2.0 | 1089 / 359 KB | full build, not tree-shaken |
| `recharts` | 3.11.3 | 2026-11-29 | MIT | 645 / 173 KB | React peer includes ^19 |
| `@observablehq/plot` | 0.6.19 | 2026-11-05 | ISC | 373 / 124 KB | |
| `vega-lite` | 6.5.0 | 2026-10-08 | BSD-3-Clause | 274 / 88 KB | compiler only; Vega runtime extra |
| `vega-embed` | 7.5.0 | 2026-12-09 | BSD-3-Clause | | |
| `chart.js` | 4.6.3 | 2026-12-06 | MIT | 212 / 72 KB | canvas-based |

Sources: [npm registry](https://registry.npmjs.org/echarts); [Bundlephobia](https://bundlephobia.com/package/echarts)

**Evidence on how reliably LLMs write chart specs**
- **VegaChat (arXiv 2601.15385, Jan 2026):** an LLM emits Vega-Lite JSON, and the authors report near-zero rates of invalid or empty charts. — [arXiv 2601.15385](https://arxiv.org/html/2601.15385v1)
- **Flint (arXiv 2607.20775, 2026):** an intermediate language over Vega-Lite beats direct Vega-Lite generation, and the gap widens as model capability drops. This supports Hive keeping a simpler own chart JSON for weaker or free models. — [arXiv 2607.20775](https://arxiv.org/pdf/2607.20775)
- **Older models struggled:**
  - GPT-3.5 did not fully master the Vega-Lite grammar. — [arXiv 2401.11255](https://www.arxiv.org/pdf/2401.11255)
  - DracoGPT found GPT-3.5-Turbo produced valid Vega-Lite completions only about 19% of the time. — [arXiv 2408.06845](https://arxiv.org/pdf/2408.06845)
- No ECharts-specific LLM evaluation was found.

**How others do it**
- **ChatGPT** code blocks preview "Vega or Vega-Lite charts", alongside HTML, React, SVG and Mermaid. — [OpenAI Help](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt)
- **Notion** has native database charts (bar, donut, line) with PNG export, separate from AI. — [Computerworld](https://www.computerworld.com/article/3486308/notion-adds-charts-to-help-visualize-work-projects.html); [Notion charts page](https://www.notion.com/da/product/charts)

### Inferences
- **LLM familiarity:** ECharts `option` JSON is extremely common in training data, especially Chinese web content, so frontier models write it fluently. But its option surface is huge, and a JSON spec can't include JS formatter functions safely. Vega-Lite is smaller and more grammatical, so it is easier to validate (JSON Schema exists) and to auto-repair.
- **Not a fit for model-written specs:** Recharts and Chart.js need code or JS config rather than a portable spec. Recharts is React-component-based, which makes it a poor fit for a model-written JSON artifact unless Hive maps its own JSON onto it.
- **Observable Plot** specs are JS function calls, not JSON, so it fits "AI writes JS in a sandbox" better than "AI writes a JSON block".
- **Export:**
  - Vega-Embed has built-in "Save as SVG/PNG" actions, and `view.toSVG()` and `toImageURL()`. **[unverified, background knowledge]**
  - ECharts has `getDataURL` and an SVG renderer. **[unverified]**
  - For Hive's own SVG, export can serialise the SVG and rasterise it via canvas, or use `@zumer/snapdom` (MIT, 3.10.1, 2026-12-13).
- **Accessibility:**
  - Hive's own SVG gives full control (`role="img"`, `<title>`/`<desc>`, a data-table fallback). This is the strongest option and matches the design system: honey-only accent, dark-by-default.
  - ECharts has an `aria` option with auto-generated descriptions and decal patterns. **[unverified]**
  - Vega renders SVG with ARIA attributes (Vega 5.20+). **[unverified]**
  - Recharts 3 enables an `accessibilityLayer` by default. **[unverified]**
- **Theming:** whichever library is added, the honey-only accent and dark theme have to be enforced through a theme config (Vega `config` or an ECharts theme) generated from `hive/packages/tokens`.

### Gaps
- No measured gzip size for the Vega runtime (`vega`) plus `vega-embed`. The combined size is likely several hundred KB, so lazy-load it.
- No head-to-head benchmark of ECharts vs Vega-Lite LLM validity rates exists that I found.
- Accessibility claims above were not re-verified this session.

## Diagrams, mind maps and whiteboards: Mermaid, D2, PlantUML, Excalidraw, tldraw, React Flow, markmap, mind-elixir

### Takeaway
- **Diagrams:** add a **Mermaid (MIT)** fenced block, lazy-loaded with the optional **ELK layout**. It is the de-facto AI diagram language: ChatGPT previews it and Notion AI generates it.
- **Mind maps:** use **markmap (MIT)**. Its input is plain Markdown headings, which is the most AI-friendly format possible. Use **mind-elixir (MIT)** if users need to edit the map.
- **Editable whiteboard / "open in canvas":** use **Excalidraw (MIT)** or keep the own `canvas` SVG renderer, optionally built on **@xyflow/react (MIT)**.
- **Avoid tldraw:** source-available, needs a licence key in production, watermark on the free tier.
- **D2 (MPL-2.0, wasm)** is a good-looking optional extra. **PlantUML** needs a Java server, which does not fit the 1 GB VM.

### Cited findings

| Package | Latest | Released | Licence | Size (min / gz) |
|---|---|---|---|---|
| `mermaid` | 12.4.1 | 2026-12-01 | MIT | 661 / 159 KB |
| `@mermaid-js/layout-elk` | 1.0.2 | 2026-11-03 | MIT | |
| `@d2lang/d2` | 0.4.0 | 2026-12-09 | MPL-2.0 | |
| `@excalidraw/excalidraw` | 0.18.1 | 2026-04-20 | MIT | 1098 / 344 KB |
| `tldraw` | 5.7.0 | 2026-12-02 | "SEE LICENSE IN LICENSE.md" | 1874 / 557 KB |
| `@xyflow/react` | 13.1.0 | 2026-12-10 | MIT | 259 / 87 KB |
| `markmap-view` / `markmap-lib` | 0.18.13 | 2026-11-06 | MIT | 104 / 34 KB (view) |
| `mind-elixir` | 6.0.3 | 2026-11-17 | MIT | 119 / 37 KB |
| `plantuml-encoder` | 1.4.0 | 2019-08-09 | MIT | |

Additional notes on the table:
- `@d2lang/d2` (0.4.0) supersedes `@terrastruct/d2` (0.3.0, 2026-11-30).
- Excalidraw's React peer includes ^19, but its last release was 2026-04-20.
- tldraw's React peer is ^18.2 or ^19.2.1.
- `plantuml-encoder` only encodes text for a PlantUML server; it does not render.

Sources: [npm registry](https://registry.npmjs.org/mermaid); [Bundlephobia](https://bundlephobia.com/package/tldraw)

**Mermaid's newer diagram types**
- Kanban (11.4.0). — [newreleases.io / Mermaid releases](https://science.ecosyste.ms/projects/57922/releases)
- Treemap (11.8.0). — [newreleases.io / Mermaid releases](https://science.ecosyste.ms/projects/57922/releases)
- Wardley Maps (`wardley-beta`) and TreeView (11.14.0). — [mermaid@11.14.0 release](https://newreleases.io/project/github/mermaid-js/mermaid/release/mermaid@11.14.0)
- Cynefin (`cynefin-beta`, 11.16.0). — [mermaid@11.16.0 release](https://newreleases.io/project/github/mermaid-js/mermaid/release/mermaid@11.16.0)
- Ishikawa and Venn alongside 11.13. This comes from a third-party changelog only. — [Mermaid Studio what's new](https://mermaid-studio-docs.pages.dev/whatsnew)
- npm shows the major version is now 12.x (12.4.1, 2026-12-01). I did not find release notes for what changed in 12. — [npm registry](https://registry.npmjs.org/mermaid)

**Mermaid adoption by others**
- ChatGPT previews Mermaid in code blocks. — [OpenAI Help](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt)
- Notion AI generates Mermaid flowcharts on pages. — [Matthias Frank](https://matthiasfrank.de/en/notion-updates/create-flowchart-in-notion-using-notion-ai/)
- Notion switched Mermaid rendering to the ELK layout engine (2025, reported by a third party). — [Matthias Frank: better Mermaid charts](https://matthiasfrank.de/en/notion-updates/better-mermaid-charts.md)
- Notion's gallery lists a Mermaid Chart MCP connector (Business/Enterprise plans). — [Notion: Mermaid Chart MCP](https://www.notion.com/connections/mermaid-chart-mcp)

**D2**
- The JS package wraps D2's WASM build, runs in browsers and Node, and uses web workers. The API is `compile()` then `render()` to SVG. The package moved to `@d2lang/d2`, which also offers `validate()`. — [D2 README](https://raw.githubusercontent.com/d2lang/d2/HEAD/README.md); [jsDelivr @terrastruct/d2 README](https://cdn.jsdelivr.net/npm/@terrastruct/d2@0.1.33/README.md)

**tldraw licence**
- Production use requires a licence key. Without one the SDK runs in development only.
- The free trial lasts 100 days and pings tldraw's servers.
- The free "hobby" licence is non-commercial and discretionary, and the "made with tldraw" watermark must stay.
- The commercial licence is priced through sales.
- tldraw describes itself as "source available, not open source": open-source projects can include it, but downstream users need their own licence.
- The model was enforced from SDK 4.0 (Sept 2025). Only 1.x remains MIT.
- Sources: [tldraw licence page](https://tldraw.dev/community/license); [tldraw SDK License](https://tldraw.dev/legal/tldraw-license); [AlternativeTo, Sept 2025](https://alternativeto.net/news/2025/9/tldraw-sdk-4-0-adds-five-new-starter-kits-cli-tool-and-enforces-licensing-changes)

### Inferences
- **tldraw:** incompatible with Hive's ₹0 and AGPL goals. Every self-hoster would need their own key, and a watermark or a discretionary hobby licence is a poor fit. Excluded.
- **Mermaid:**
  - Fits Hive best: MIT, the format models already write fluently, and adoption by ChatGPT and Notion.
  - Load it lazily (about 159 KB gz plus per-diagram chunks), and use `securityLevel: 'strict'` to sanitise AI input. **[unverified option name, background knowledge]**
  - Theme it with `themeVariables` from Hive tokens.
  - Beta types change syntax, so tell the model to prefer stable types.
- **markmap:** its input is a Markdown outline, the easiest thing for any model to write correctly, and Hive's `canvas` mind-map JSON could be replaced by or accept Markdown.
- **mind-elixir:** small (37 KB gz) and editable, with drag and keyboard editing. Use it if users should edit the map.
- **Excalidraw:** the MIT choice for a free-hand editable whiteboard (mood board, rough plans). It is heavy (344 KB gz), so load it only on "Edit in whiteboard". Its last npm release was 2026-04-20, so the release cadence is slow.
- **React Flow (@xyflow/react, MIT, 87 KB gz):** the right base for interactive node graphs (plans, comparison graphs) if Hive's own SVG canvas outgrows static rendering. Note that it ships its own CSS, which must be themed to Hive tokens.
- **PlantUML:** needs a Java server, or a public server that would leak diagram text. Unsuitable for a 1 GB VM and privacy.
- **D2:** WASM in a worker gives better default aesthetics than Mermaid. It is a reasonable optional extra, but models write D2 less reliably than Mermaid **[unverified]**, and the WASM payload is large **[size not measured]**.

### Gaps
- No Mermaid 12 changelog was found; radar and architecture diagram versions were not confirmed.
- D2 WASM size was not measured.
- No GitHub activity data (stars, commits) because the GitHub API was blocked in this session.

## Web pages/apps made by AI: safest preview, Sandpack, WebContainers, React/TSX artifacts, multi-file

### Takeaway
Keep the `html` artifact in an `<iframe sandbox="allow-scripts">`, **without** `allow-same-origin`, using `srcdoc`. Inject a strict CSP `<meta http-equiv="Content-Security-Policy">` as the first element. For defence in depth, ideally serve previews from a **separate origin** (for example a `*.preview` subdomain), the way Claude uses `claudeusercontent.com`.

For React/TSX artifacts, do what Claude-style artifacts do: transpile in the iframe or main thread with **Sucrase / @babel/standalone / esbuild-wasm (all MIT)**, and load libraries via an import map from a pinned CDN allow-list.

Avoid **WebContainers**: a commercial licence is required for for-profit production use. Avoid **Sandpack** as a core dependency: its last release was Feb 2025, and its maintenance is reportedly winding down.

### Cited findings

**Iframe CSP**
- Simon Willison's April 2026 tests found that JS in an iframe with `sandbox="allow-scripts"` cannot remove or disable a CSP `<meta>` tag, even by rewriting the document. The CSP still applied after navigating the iframe to a `data:` URI (Chromium and Firefox). His recommendation is to inject a CSP meta tag at the top of the iframe content, without needing a separate domain. — [Simon Willison, 3 Apr 2026](https://simonwillison.net/2026/Apr/3/test-csp-iframe-escape/)

**How Claude does it**
- Claude Artifacts run in a sandboxed iframe on a separate domain (`claudeusercontent.com`), isolated by CSP headers and the sandbox attribute. This protects the main claude.ai session; fetch and localStorage are restricted. — [Simon Willison: how Anthropic built Artifacts (2024)](https://www.simonwillison.net/2024/Aug/28/how-anthropic-built-artifacts)
- A 2026 bug report shows per-artifact subdomains (`<uuid>.frame.claudeusercontent.com/_f/...` signed URLs). This is a single report, so the URL structure is **unverified**. — [claudeissues report](https://claudeissues.com/issue/87275-claude-code-cannot-read-claude-ai-artifact-links-sandboxed-frame-blocks-text-ext)

**How others do it**
- **ChatGPT:** code blocks preview HTML pages and React components. — [OpenAI Help](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt)
- Canvas docs said React and HTML render in a sandbox and may make external network requests. — [OpenAI Help: What is canvas](https://help.openai.com/en/articles/9930697-what-is-the-canvas-feature-in-chatgpt)
- **Gemini Canvas** previews HTML, React and web app prototypes, initially on the web only. — [TechCrunch, Mar 2025](https://techcrunch.com/2025/03/18/google-brings-a-canvas-feature-to-gemini-plus-audio-overview/)
- **Open-source imitations** (Open WebUI, assistant-ui) use `srcdoc` iframes with configurable CSP. — [Open WebUI artifacts docs](https://docs.openwebui.com/features/chat-conversations/chat-features/code-execution/artifacts.md); [assistant-ui artifacts example](https://www.assistant-ui.com/examples/artifacts.md)

**WebContainers**
- A licence is required for "production usage of the API in a commercial, for-profit setting". Prototypes and POCs don't need one. Serving "your customers, prospective customers, and/or employees" needs a licence, and violations "may result in your access being revoked". — [WebContainers Enterprise](https://webcontainers.io/enterprise)
- `@webcontainer/api` 1.6.4 is MIT on npm (2026-04-14), but use is governed by the Terms of Service. — [npm registry](https://registry.npmjs.org/@webcontainer/api)

**Sandpack**
- `@codesandbox/sandpack-react` 2.20.0 (Apache-2.0) was last published 2025-02-14. — [npm registry](https://registry.npmjs.org/@codesandbox/sandpack-react)
- A 2026 tutorial says Sandpack "will no longer be actively maintained". This is a single secondary source with no official announcement found, so it is **unverified**. — [Hashnode, 2026](https://hashnode.com/posts/how-to-build-interactive-code-playgrounds-with-sandpack-2026-edition/69ba537bc22d3eeb8a4e1574)

**In-browser transpilers (npm, 2026-12-15)**

| Package | Latest | Released | Licence |
|---|---|---|---|
| `sucrase` | 3.35.1 | 2025-11-19 | MIT |
| `@babel/standalone` | 8.1.7 | 2026-12-11 | MIT |
| `esbuild-wasm` | 0.28.2 | 2026-08-08 | MIT |

Source: [npm registry](https://registry.npmjs.org/esbuild-wasm)

### Inferences
- **Recommended pipeline for Hive:**
  1. **HTML:** use `srcdoc` with `sandbox="allow-scripts allow-forms allow-modals allow-popups"` (never `allow-same-origin` together with `allow-scripts` on the same origin). Inject a CSP like `default-src 'none'; script-src 'unsafe-inline' https://esm.sh https://cdn.jsdelivr.net; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src https: data:; connect-src 'none'`.
  2. Because the sandbox has no same-origin access, `srcdoc` already gets an opaque origin. A separate preview subdomain adds protection against browser bugs and lets Hive set real HTTP CSP headers. It costs only a DNS record plus a static route on the same Fastify server, so it remains ₹0.
  3. **React/TSX:** a fixed "runner" HTML inside the iframe takes the TSX via `postMessage`, transpiles it with Sucrase (fast, small), and resolves `import` statements via an import map pinned to esm.sh or jsDelivr for an allow-listed set: react 19, recharts, lucide-react, tailwind via CDN. It then renders the default export. This mirrors what Claude Artifacts do. **[unverified: Anthropic has not published its internals]**
  4. **Multi-file projects:** keep a virtual file map in the runner, and bundle with esbuild-wasm (about 10 MB wasm, lazy) only when there is more than one file. Otherwise send users to "Open in StackBlitz/CodeSandbox" links rather than embedding a paid runtime.
- **Supply chain:** CDN imports mean third-party code runs in the preview. Pin versions and consider self-hosting the allow-listed ESM bundles on Hive's server for privacy (no data leaves when `connect-src 'none'`).
- **WebContainers:** Hive is AGPL and ₹0, but self-hosters may be for-profit and the terms are revocable, so it is a licence risk. It also needs cross-origin isolation headers (COOP/COEP) **[unverified]**, which complicate the main app.

### Gaps
- No official Anthropic documentation of how React artifacts are compiled and mounted.
- No official confirmation of Sandpack's maintenance status.
- Gemini Canvas internals (iframe origin, CSP) are not documented in sources found.
- Notion AI has no web-page preview feature that I found.
- esbuild-wasm payload size was not measured this session.
