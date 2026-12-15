# Slides and PDFs for Hive: best free/open-source tech (as of 15 Dec 2026)

Scope: (A) AI-written slide decks: how to describe them, render them, present them and export them; (B) PDFs: viewing, extracting text and generating them. Hive is AGPL-3.0, uses React 19 + Vite, runs on a 1 GB VM and has a ₹0 budget, so browser-side work is preferred. Today Hive's web app already depends on `pptxgenjs ^4.0.1` (used in `hive/apps/web/src/chat/Panel.tsx`) and `pdfjs-dist ^6.5.438` (from `hive/apps/web/package.json`).

Method note: the GitHub API was blocked in this session, so I couldn't collect star counts or GitHub release pages. Version, date, licence and "unpacked size" figures come from the npm registry, read on 2026-12-15 (`https://registry.npmjs.org/<pkg>`). Unpacked size is the size of the published package, **not** the gzipped size the browser downloads. I couldn't check real bundle sizes (bundlephobia), so they are listed under Gaps.

## Slides: how should the LLM describe a deck, and what should render, present and export it?

### Takeaway
Have the LLM write a constrained JSON (or JSON-in-a-fence) deck: a list of slides, each with a named layout from a fixed set (title, bullets, two-column, image+text, chart, quote, section) plus a theme token. Render it in the browser with Hive's own React layouts. Export native, editable PPTX with pptxgenjs, which is MIT, maintained and the library both Anthropic's pptx skill and OpenAI's Codex guidance use, with native `addChart()` charts. Consider reveal.js (MIT, v6.0.2, Sep 2026) only as an optional presenter-mode shell. Don't adopt Slidev (dev-server/CLI tool) or a full Gamma clone (Presenton/ALLWEONE need servers).

### Cited Findings
**How top products do it**
- **Anthropic's Claude pptx skill.** The current SKILL.md creates new decks by writing a **pptxgenjs** script ("ideally as a structured deck with a theme, layouts, and placeholders"). It edits templates by unpacking the .pptx and editing `ppt/slides/slideN.xml`. It says to "Keep charts native" with `addChart()`. Its design rules: "Every slide needs a visual element", one dominant colour, 14pt minimum body text and 36pt+ titles, no decorative accent lines. QA renders the deck with LibreOffice + pdftoppm and checks thumbnails; `validate.py` checks the XML — [anthropics/skills pptx SKILL.md](https://raw.githubusercontent.com/anthropics/skills/main/skills/pptx/SKILL.md) (fetched 2026-12-15). *Conflict:* third-party directories describe the skill as generating **python-pptx** code — [typingmind listing](https://www.typingmind.com/skills/anthropics-pptx), [smartscope 2026 guide](https://smartscope.blog/en/generative-ai/claude/claude-pptx-skill-practical-guide/). The skill probably changed over time; the current official file says pptxgenjs for creation and python-pptx only as an optional editing tool.
- **Claude.ai.** The pptx, docx, xlsx and pdf skills are on by default when code execution / file creation is enabled. They run server-side in a sandbox — [Claude docs, Agent Skills quickstart](https://docs.claude.com/en/docs/agents-and-tools/agent-skills/quickstart).
- **OpenAI.** "Slides in ChatGPT" creates an editable presentation you can present, or export as a .pptx to keep editing in PowerPoint — [OpenAI Help 20001605](https://help.openai.com/en/articles/20001605-creating-and-collaborating-on-slides-in-chatgpt). The 2025 ChatGPT agent could already make slideshows, but reviewers called the output rough — [Entrepreneur](https://entrepreneur.com/business-news/chatgpt-agent-creates-slide-decks-spreadsheets-from-prompts/494771). OpenAI's Codex guidance builds .pptx with **PptxGenJS** and says to keep text and charts PowerPoint-native — [learn.chatgpt.com use case](https://learn.chatgpt.com/use-cases/generate-slide-decks). There is also a "ChatGPT for PowerPoint" add-in; OpenAI notes that template adherence and complex chart edits are limited — [openai.com presentations plugin](https://openai.com/business/plugins/presentations/). (Rollout dates not confirmed.)
- **Gemini Canvas.** Since Oct 2025 the Gemini app's Canvas builds a deck with themes, images and text from a prompt or uploaded file. An "Export to Slides" button saves it as a Google Slides file in Drive — [Google Workspace Updates, Oct 2025](https://workspaceupdates.googleblog.com/2025/10/generate-presentations-in-gemini-app.html); the enterprise version needs a Workspace licence — [Google Cloud docs](https://docs.cloud.google.com/gemini/enterprise/docs/assistant-canvas).
- **Gamma.** Builds scrollable "cards" rather than fixed 16:9 slides. It exports PDF, PPTX and PNG. Gamma itself admits custom fonts, gradients and interactivity "may not fully translate" to PPTX. There is no direct Google Slides export (you import the PPTX instead), and PDF is its highest-fidelity export — [Gamma guide, 2026](https://gamma.app/explore/content/guides/best-ai-presentation-tools-export-beyond-live-link). This is a vendor page, and its own pages disagree about watermarks on free-plan exports.
- **Copilot in PowerPoint.** Creates a deck from a prompt or file. It uses a Brand Kit or template: "primarily uses your sample slides, and secondarily your template's structure and layouts". "Agent Mode" has been renamed "Edit with Copilot" — [Microsoft Support](https://support.microsoft.com/en-us/office/create-a-new-presentation-with-copilot-in-powerpoint-3222ee03-f5a4-4d27-8642-9c387ab4854d), [Keep on-brand](https://support.microsoft.com/topic/c8bc6df5-37ed-4398-8b90-f78a8fdcf9bb), [Tech Community FAQ](https://techcommunity.microsoft.com/t5/driving-adoption-blog/powerpoint-edit-with-copilot-brand-kit-and-image-gen-overview/ba-p/4505685) (support pages updated July 2026).

**Rendering and presenter candidates (npm registry, 2026-12-15)**
| Package | Latest | Released | Licence | Unpacked size | Notes |
|---|---|---|---|---|---|
| reveal.js | 6.0.2 | 2026-09-10 | MIT | 6.0 MB | Mature HTML presenter (speaker view, PDF via print) |
| @slidev/cli | 53.4.0 | 2026-12-15 | MIT | 0.34 MB (plus many deps) | Vite/Vue dev-server tool, Markdown authoring |
| @marp-team/marp-core | 4.4.0 | 2026-07-17 | MIT | 0.28 MB | Markdown → HTML/CSS slides, runs in the browser |
| spectacle | 10.2.4 | 2026-10-27 | MIT | 6.2 MB | React deck library |
| impress.js | 1.1.0 | 2020-04-12 | MIT | 0.57 MB | **Stale** (no release since 2020) |
Source: [npm registry](https://registry.npmjs.org/reveal.js) (same endpoint for each package).

**PPTX export candidates**
| Package | Latest | Released | Licence | Unpacked size |
|---|---|---|---|---|
| pptxgenjs | 4.0.1 | 2025-06-26 | MIT | 2.6 MB |
| dom-to-pptx | 2.1.3 | 2026-12-01 | MIT | 9.9 MB |
| html2pptx (npm) | 0.0.5 | 2023-05-07 | MIT | 37 KB (abandoned) |
Source: [npm registry](https://registry.npmjs.org/pptxgenjs).
- dom-to-pptx's author describes it as coming out of building an open-source Gamma alternative — [DEV post by atharva9167j](https://dev.to/atharva9167j/i-built-an-open-source-gamma-alternative-after-hitting-presentation-limits-in-college-1732). Its npm page returned 403, so its feature list (editable text, gradients, shadows) is **unverified**.

**Open-source Gamma alternatives**
- **Presenton** is Apache-2.0. It exports fully editable PPTX and PDF (API `export_as` = pptx|pdf), supports Ollama, OpenAI, Gemini and others, and ships as Docker or an Electron desktop app — [presenton README](https://cdn.jsdelivr.net/gh/presenton/presenton@main/README.md), [GitHub](https://github.com/presenton/presenton). One directory lists it as MIT, which contradicts the repo badge — [alternativeto](https://alternativeto.net/software/presenton/about/).
- **ALLWEONE presentation-ai** is MIT, a Next.js Gamma alternative where you bring your own API keys — [README](https://raw.githubusercontent.com/allweonedev/presentation-ai/HEAD/README.md), [scriptbyai](https://www.scriptbyai.com/gamma-alternative-allweone-ai-presentation-generator).
- **slide-deck-ai** (barun-saha): no verified data collected (see Gaps).

### Inferences
- The leaders split into two camps. One produces **native PPTX through code** (Claude, Codex via pptxgenjs; Copilot inside PowerPoint). The other uses **its own HTML/card renderer, with lossy export** (Gamma, Gemini Canvas → Google Slides, ChatGPT Slides). Hive can do both in the browser: render its own React layouts for chat preview and presenting, and map the same JSON to pptxgenjs for editable export. This avoids the lossy HTML→PPTX step Gamma admits to.
- **JSON layouts beat free Markdown** for beautiful output. A fixed set of layouts plus theme tokens keeps the LLM from making layout decisions it is bad at (overflow, spacing), lets Hive enforce the design system (Geist, honey accent, dark default), and maps one-to-one to pptxgenjs `addText`/`addImage`/`addChart`/`addTable` calls with native charts. The current Markdown split on `---` can stay as a fallback the parser upgrades into a "bullets" layout. Free-form HTML gives the most freedom, but it doesn't map to editable PPTX and raises sanitising and XSS concerns.
- **Charts:** the deck JSON should carry chart data (type, labels, series). The renderer then draws it in the browser with Hive's chart component, and pptxgenjs's `addChart()` writes a native, editable PowerPoint chart. This is the same "keep charts native" rule Anthropic and OpenAI follow.
- **Presenter mode:** reveal.js is the most mature MIT option, but its 6 MB package is far heavier than needed. A small in-house full-screen presenter in React (keyboard navigation, `BroadcastChannel` speaker window with notes and timer) is likely smaller and easier to match to the design system. marp-core suits Markdown-only decks but adds nothing once decks are JSON. Slidev is an authoring CLI, not an embeddable runtime. impress.js is stale.
- **PDF of slides:** print the rendered slide components with `@page { size: 1280px 720px }` CSS through the browser's print dialog. This is free, keeps vector text and needs no server.
- **Google Slides:** the cheap path is the same one Gamma uses: export PPTX and let the user import it. A direct export would need the Google Slides API with OAuth, which is optional later work.
- **Licences:** everything recommended here is MIT or Apache-2.0, which can be used in an AGPL-3.0 project. Presenton and ALLWEONE are whole apps with servers, unfit for a 1 GB VM, but useful as references for layouts and prompts (Apache/MIT code can be copied with attribution).

### Gaps
- GitHub stars, latest commits and issue activity weren't collected (GitHub API blocked).
- Gzipped browser bundle sizes (bundlephobia) weren't measured; only npm unpacked sizes are given.
- dom-to-pptx's fidelity and limitations weren't verified (npm page 403).
- slide-deck-ai: licence and status not checked.
- Canva (Magic Design / Canva AI) workflow not researched.
- Claude.ai's in-chat "artifact" slide rendering (HTML vs pptx) not confirmed beyond the skill file.
- pptxgenjs's last release is June 2025 (18 months ago). Repo activity since then is unverified, which may be a maintenance-risk signal.

## PDFs: viewing, text extraction and generation

### Takeaway
**Viewing:** keep pdf.js (`pdfjs-dist` 6.5, Apache-2.0, already in Hive) for read-only viewing and text extraction. Switch to EmbedPDF (PDFium WASM, MIT/Apache, very active) only if annotation, form filling or redaction become requirements.
**Extraction:** use pdf.js `getTextContent` (or `unpdf`, MIT, Dec 2026), with tesseract.js v7 (Apache-2.0) as a lazy-loaded fallback for scanned pages.
**Generation:** the best-looking, zero-server route is to render the AI document as HTML with Hive's typography and print it with CSS paged media (optionally Paged.js for running headers and page numbers). Add typst.ts (Apache-2.0, WASM) later if "book-quality" typesetting and math become a priority. Avoid jsPDF and pdfmake for rich documents, and avoid Vivliostyle (AGPL; licence-compatible with Hive, but heavy).

### Cited Findings
**Viewers and extraction (npm registry, 2026-12-15)**
| Package | Latest | Released | Licence | Unpacked size |
|---|---|---|---|---|
| pdfjs-dist | 6.5.438 | 2026-11-01 | Apache-2.0 | 37.6 MB (includes legacy builds, cmaps, sourcemaps) |
| react-pdf (wojtekmaj, wraps pdf.js) | 11.1.0 | 2026-11-14 | MIT | 0.34 MB + pdfjs |
| @embedpdf/core | 3.7.0 | 2026-12-15 | Apache-2.0 (npm field) | 1.4 MB |
| @embedpdf/pdfium | 2.15.1 | 2026-09-16 | MIT (wraps Apache-2.0 PDFium) | 7.6 MB |
| unpdf | 3.1.0 | 2026-12-12 | MIT | 2.5 MB |
| tesseract.js | 7.0.0 | 2025-12-15 | Apache-2.0 | 1.4 MB (+ language data downloaded at runtime) |
Source: [npm registry](https://registry.npmjs.org/pdfjs-dist).
- **EmbedPDF** has an annotation system (highlight, underline, strikeout, squiggly, ink, shapes, free text, stamps) built on PDFium compiled to WASM. Its licensing is MIT for the viewer code and Apache-2.0 for PDFium — [@embedpdf/pdfium README](https://cdn.jsdelivr.net/npm/@embedpdf/pdfium@2.14.3/README.md), [embed-pdf-viewer README](https://cdn.jsdelivr.net/gh/embedpdf/embed-pdf-viewer@main/README.md), [HN launch thread](https://news.ycombinator.com/item?id=44901683). *Conflict:* npm lists `@embedpdf/core` as Apache-2.0 while the repo README says MIT. Both are permissive, so this doesn't matter for Hive.

**Generators (npm registry, 2026-12-15)**
| Package | Latest | Released | Licence | Unpacked size | Model |
|---|---|---|---|---|---|
| pagedjs | 0.4.3 | 2023-07-06 | MIT | 5.9 MB | Polyfills CSS paged media in the browser |
| @myriaddreamin/typst.ts | 0.7.0 | 2026-06-01 | Apache-2.0 | 1.4 MB JS (+ WASM, fonts) | Typst compiler in WASM |
| pdfmake | 0.3.16 | 2026-12-04 | MIT | 12.1 MB | JSON document definition → PDF |
| @react-pdf/renderer | 4.9.2 | 2026-11-26 | MIT | 0.32 MB (+ deps) | React primitives → PDF (no HTML/CSS) |
| jspdf | 4.2.1 | 2026-03-17 | MIT | 30.2 MB | Low-level drawing; html() rasterises badly |
| pdf-lib | 1.17.1 | 2021-11-06 | MIT | 19.5 MB | Edit/merge PDFs; **stale** since 2021 |
Source: [npm registry](https://registry.npmjs.org/pagedjs).
- **Paged.js:** the last npm release is 0.4.3 (Jul 2023). NLnet funds a 2026 project "Modernizing Paged.js Web-to-Print", and the project has published "Paged.js next" posts — [NLnet PagedJS](https://nlnet.nl/project/PagedJS/), [pagedjs.org: paged.js next](https://pagedjs.org/posts/paged.js-next). Browsers natively support only "a tiny bit" of CSS paged media — [pagedjs.org](https://pagedjs.org/about).
- **Vivliostyle** (CLI 11.3.3 per an Oct 2026 comparison) is AGPL-3.0. That is licence-compatible with Hive's AGPL, but heavier — summarised from search results; primary page not fetched ([@vivliostyle/print on npm](https://www.npmjs.com/package/@vivliostyle/print)). Unverified.
- **typst.ts:** the "all-in-one-lite" bundle leaves out fonts and WASM and fetches them from a CDN at runtime. The full bundle includes everything. The renderer WASM is about 351 KB gzipped; the compiler size isn't stated — [typst.ts docs: all-in-one](https://myriad-dreamin.github.io/typst.ts/cookery/guide/all-in-one.html), [get-started](https://myriad-dreamin.github.io/typst.ts/cookery/get-started.html). A separate `typst-wasm` package is announced on the Typst forum — [forum.typst.app](https://forum.typst.app/t/typst-wasm-compile-typst-in-browsers-node-and-serverless-runtimes/9399).

### Inferences
- **Viewing:** Hive already ships pdfjs-dist 6.5. Built-in pdf.js gives search, a text layer and thumbnails, and the code is Apache-2.0. Adding react-pdf would only add React wrappers. EmbedPDF is the strongest modern option for annotation, redaction and forms on mobile (PDFium renders very faithfully), but the WASM download is several MB. Lazy-load it only if annotation becomes a feature.
- **Extraction for AI:** run pdf.js `page.getTextContent()` in a Web Worker. If a page returns almost no text, treat it as scanned, render it to a canvas and run tesseract.js (eng+hin language data, lazy-loaded). `unpdf` is a convenient wrapper that also works in Node, if the server ever needs extraction.
- **Generation quality ranking for headings, tables, code, math and images** (my judgement, not a benchmark):
  1. **typst.ts** gives the best typesetting (true justification, hyphenation, native math), but the LLM must write Typst or Hive must convert Markdown to Typst, and the WASM plus fonts are a heavy one-time download.
  2. **HTML + print CSS (optionally Paged.js)** reuses the Markdown renderer Hive already has (code highlighting, KaTeX math, images, tables), so it matches the chat view exactly and costs zero bytes. Weaknesses: the browser print dialog step, and limited running headers without Paged.js.
  3. **pdfmake / @react-pdf/renderer** produce a PDF file directly with no dialog, but need a separate layout tree (no CSS), weak code and math support, and font embedding work.
  4. **jsPDF** is a poor fit for rich documents.
- **Recommendation for Hive:** make "Download PDF" render the artifact in a hidden print-styled route and call `window.print()` (A4 `@page`, Geist fonts, light theme for print). Consider typst.ts as a later "Typeset" option. No Chrome or Puppeteer on the 1 GB VM.
- **Licences:** all recommended packages are MIT or Apache-2.0. Vivliostyle (AGPL) is allowed for Hive but not needed.

### Gaps
- Real gzipped sizes for pdf.js viewer, EmbedPDF WASM, typst.ts compiler and tesseract.js core weren't measured.
- No side-by-side output-quality benchmark of PDF generators was found. The ranking above is reasoned, not sourced.
- Whether Paged.js has a newer release (e.g. a "next" version) outside the npm `latest` tag is unverified.
- Server-side Chrome-less options (WeasyPrint, Gotenberg, typst CLI) weren't researched in depth. They are mostly ruled out by the 1 GB VM and browser-first preference.

## Licence summary for an AGPL-3.0 project

### Takeaway
Every candidate recommended above is MIT or Apache-2.0, and both can be used inside an AGPL-3.0 app (Apache-2.0 is compatible with GPLv3/AGPLv3). The only copyleft candidate found, Vivliostyle (AGPL-3.0), is also compatible with Hive's licence but isn't needed.

### Cited Findings
- MIT: reveal.js, @slidev/cli, marp-core, spectacle, pptxgenjs, dom-to-pptx, react-pdf, unpdf, pagedjs, pdfmake, @react-pdf/renderer, jspdf, pdf-lib, @embedpdf/pdfium wrapper — [npm registry](https://registry.npmjs.org/pptxgenjs).
- Apache-2.0: pdfjs-dist, tesseract.js, typst.ts, @embedpdf/core (npm field), PDFium — [npm registry](https://registry.npmjs.org/pdfjs-dist), [@embedpdf/pdfium README](https://cdn.jsdelivr.net/npm/@embedpdf/pdfium@2.14.3/README.md).
- Presenton: Apache-2.0 — [README](https://cdn.jsdelivr.net/gh/presenton/presenton@main/README.md). ALLWEONE: MIT — [README](https://raw.githubusercontent.com/allweonedev/presentation-ai/HEAD/README.md).
- Vivliostyle: AGPL-3.0 (from a search-result summary; unverified).

### Inferences
- Apache-2.0 code bundled into Hive needs its NOTICE/licence text kept in Hive's third-party notices. That includes pdf.js, PDFium WASM, typst.ts and tesseract.js. Tesseract's trained language data has its own licence (Apache-2.0 for tessdata, unverified here).

### Gaps
- Licence of tesseract language data files and of typst.ts default fonts not verified.
