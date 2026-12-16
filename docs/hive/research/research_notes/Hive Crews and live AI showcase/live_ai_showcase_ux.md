# Live AI showcase UX: how the best AI products show AI work live (as of 16 Dec 2026)

Scope: text streaming, visible thinking, agent work timelines, generation showcases (pictures, video, slides), multi-agent display, accessibility and performance. Context: Hive (React 19 + Vite web, Fastify server sending events). Research budget was limited (about 20 tool calls), so several product-specific UI details could not be confirmed from primary sources. They are listed under Gaps rather than guessed. "Unverified" marks anything taken from one secondary source.

## Text streaming: smooth token-by-token rendering, markdown without flicker, code blocks, auto-scroll, libraries

### Takeaway
The standard 2026 approach has three layers. (1) Separate network chunks from what is shown: buffer them and release text at a steady pace (AI SDK `smoothStream`, or a client buffer). (2) Render markdown with a parser that copes with unfinished syntax (Vercel's Streamdown plus its `remend` "self-healing" package) and give each new word a short fade-in (150 ms, staggered 40 ms in Streamdown 2.5) that is dropped once streaming ends. (3) Keep the view pinned to the bottom with a ResizeObserver-based hook (`use-stick-to-bottom`) that lets go when the user scrolls up. No primary source describes how ChatGPT, Claude.ai, Gemini, Perplexity or Grok implement this internally.

### Cited Findings
**Streamdown (Vercel, open source)**
- Streamdown is Vercel's drop-in replacement for react-markdown, built for Markdown that streams in from AI models. A parser handles unterminated blocks, and the companion `remend` package "self-heals" partial Markdown. Basic use is `<Streamdown isAnimating={isStreaming}>{markdown}</Streamdown>`, paired with the AI SDK's `useChat` — [Vercel changelog: Introducing Streamdown](https://vercel.com/changelog/introducing-streamdown); [streamdown.ai](https://streamdown.ai)
- Syntax highlighting (Shiki), KaTeX math and Mermaid come as optional `@streamdown/*` plugins. One listing gives the requirements as Node >= 18 and React >= 19.1.1 (unverified, from a mirror) — [jsDelivr README 2.5.0](https://cdn.jsdelivr.net/npm/streamdown@2.5.0/README.md); [assistant-ui Streamdown docs](https://www.assistant-ui.com/docs/ui/streamdown.md)
- Streamdown 1.6 replaced the react-markdown core with its own renderer to run faster and ship less code, and added a Static Mode for content that is not streaming — [Vercel changelog: Streamdown 1.6](https://vercel.com/changelog/streamdown-1-6-is-now-available-to-run-faster-and-ship-less-code)
- Animation API:
  - `animated` turns on a per-word fade-in, and `isAnimating` controls when it runs. When `isAnimating` is false the animate plugin is removed, so finished messages carry no extra spans.
  - `animation` takes `fadeIn` (default), `blurIn`, `slideUp`, or a custom keyframe prefixed with `sd-`.
  - `duration` defaults to 150 ms and `easing` to `ease`. `sep` is `"word"` by default; `"char"` animates per character but creates more DOM nodes.
  - The rehype transformer wraps words in `<span data-sd-animate>` and skips `pre`, `svg`, `math` and `annotation`, so code blocks and math are not animated.
  - With `prefers-reduced-motion: reduce`, every animation falls back to an opacity-only fade.
  - CSS variables `--sd-animation`, `--sd-duration` and `--sd-easing` override the defaults.
  - For fast streams the docs suggest `blurIn`, 200–300 ms and `ease-out`.
  - Source: [Streamdown docs: Animation](https://streamdown.ai/docs/animation)
- Streamdown 2.5 (16 Mar 2026):
  - Word and character animations now cascade one after another; the new `stagger` option defaults to 40 ms.
  - `inlineKatex` completes a partial `$formula` while streaming.
  - `singleTilde` stops strings like `20~25°C` from turning into strikethrough.
  - Completed code blocks no longer re-render during streaming, and unknown or truncated language tags fall back to plain text.
  - Long code lines scroll sideways; there are new `lineNumbers` and `meta` props.
  - Source: [Vercel changelog: Streamdown 2.5](https://vercel.com/changelog/streamdown-2-5)
- Streamdown has a caret: a blinking cursor shown while streaming (the Carets docs page is linked but was not read in detail) — [Streamdown docs: Animation](https://streamdown.ai/docs/animation)

**Pacing and buffering**
- The AI SDK's `smoothStream` transform buffers output and releases complete chunks with configurable delays — [AI SDK reference: smooth-stream (ai@7.0.40)](https://app.unpkg.com/ai@7.0.40/files/docs/07-reference/01-ai-sdk-core/80-smooth-stream.mdx)
- A common pattern is to receive server chunks, buffer them, and reveal them at a steady pace on the client — [Upstash blog: Smooth streaming](https://upstash.com/blog/smooth-streaming)
- LibreChat has a "Smooth Streaming" setting. It is a visual-only fade on new words, and it hides the block cursor while the fade is on — [LibreChat docs: Smooth streaming](https://www.librechat.ai/docs/features/smooth_streaming)
- Other libraries:
  - Ant Design X: streaming fade-in with a configurable duration and easing — [Ant Design X: streaming animation](https://x.ant.design/x-markdowns/streaming-animation)
  - FlowToken: fade, blur-in and typewriter effects for LLM text — [FlowToken (mirror of github.com/Ephibbs/flowtoken)](https://gh.r-mj.com/Ephibbs/flowtoken)
  - lobe-chat added smoothed output in a pull request — [lobe-chat PR #1197](https://www.Github.com/lobehub/lobe-chat/pull/1197)
  - Copy-paste streaming text components exist (e.g. ibelick "response-stream") — [21st.dev response-stream](https://21st.dev/ibelick/response-stream)

**Auto-scroll**
- `use-stick-to-bottom` (StackBlitz Labs, MIT, zero dependencies) is a React hook and component built for AI chat. It uses scroll and wheel listeners plus a ResizeObserver to keep the view pinned to the bottom. It exposes `isAtBottom` and `scrollToBottom` for a "jump to latest" button. About 47k weekly downloads (npm figure, may be out of date) — [npm: use-stick-to-bottom](https://www.npmjs.com/package/use-stick-to-bottom); [README](https://raw.githubusercontent.com/samdenty/use-stick-to-bottom/main/README.md)

**Component kits**
- AI Elements (Vercel): open-source React components on shadcn/ui for AI SDK apps (Message, Response, Reasoning, Chain of Thought, Plan, Task, Tool and more). Components are copied into your project with the `ai-elements` CLI or the shadcn CLI — [Vercel blog: Introducing AI Elements](https://vercel.com/blog/introducing-ai-elements); [github.com/vercel/ai-elements](https://github.com/vercel/ai-elements)
- shadcn/ui now hosts AI Elements patterns natively. Reasoning, Tool and Plan are built on a "Trace" primitive, and Chain of Thought renders as a Trace with a TraceCollapsible — [shadcn/ui docs: AI Elements](https://ui.shadcn.com/docs/ai-elements); [shadcn Chain of Thought](https://ui.shadcn.com/docs/ai-elements/base/chain-of-thought)

### Inferences
- For Hive (React 19 + Vite, server events), the cheapest premium upgrade is:
  1. Streamdown with `animated`, `isAnimating` tied to stream state, `stagger` around 40 ms and `blurIn` or `fadeIn`.
  2. A pacing buffer, either server-side (`smoothStream`) or a client queue that drains on requestAnimationFrame.
  3. `use-stick-to-bottom` with a "Jump to latest" chip.

  All three are MIT or open source and React-19-ready.
- Turning off `isAnimating` when the stream ends matters for long chats: finished messages carry no extra spans, which keeps the DOM light.
- Honey-coloured caret and fade would fit DESIGN-SYSTEM's honey-only accent. Hive already has a reduced-motion rule, and Streamdown honours `prefers-reduced-motion`.

### Gaps
- No primary or engineering source was found for how ChatGPT, Claude.ai, Gemini, Perplexity or Grok actually buffer or animate tokens; any claim about their internals would be guesswork.
- Licences and gzip bundle sizes for Streamdown, llm-ui, assistant-ui and the Shiki streaming tokenizer were not confirmed in this session. Check npm/bundlephobia and each repo's LICENSE (Streamdown and AI Elements are understood to be Apache-2.0/MIT but this is unverified here).
- llm-ui and react-markdown streaming approaches were not researched in depth.

## Visible thinking: how reasoning is shown (Claude, ChatGPT, Gemini, DeepSeek, Grok)

### Takeaway
The common pattern is two states. While the model reasons, a "Thinking…" header pulses and the live reasoning (or a summary) is shown open or partly open. When the answer or a tool call starts, it collapses to "Thought for 12s" with a chevron to reopen it. Vendors mostly expose summaries, not raw chain of thought. Each provider sends reasoning in a different field, so a multi-AI app must normalise them into one "reasoning" event.

### Cited Findings
**Claude API**
- Claude 4 models return *summarized* thinking, not the raw chain of thought. Claude Opus 4.6, Sonnet 4.6 and earlier Claude 4 models default to `display: "summarized"`. Newer models (Opus 4.7 and 4.8) default to `"omitted"`, so you must set `display: "summarized"` to get thinking text at all.
- Manual `budget_tokens` thinking returns a 400 error on Opus 4.7 and later, which use adaptive thinking instead.
- When streaming, thinking arrives as `thinking_delta` events.
- Source: [Claude docs: Extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking); [Claude docs: thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)

**UI pattern (component libraries and open-source clients)**
- CopilotKit's reasoning component:
  - While reasoning: a "Thinking…" label with a pulsing indicator, and content auto-expanded so users can follow it live.
  - When done: collapses to "Thought for X seconds" with a chevron to re-expand.
  - Source: [CopilotKit docs: Reasoning](https://docs.copilotkit.ai/deepagents/generative-ui/reasoning)
- Timing is measured from the first reasoning token to the end of reasoning, shown as "Thought for 12s" or "1m 5s". The fallback when no duration is measured is a bare "Thought" — [EvoScientist-WebUI PR #91](https://github.com/EvoScientist/EvoScientist-WebUI/pull/91)
- Provider differences: Gemini's OpenAI-compatible endpoint needs an include-thoughts flag and inline thought-tag splitting. DeepSeek, vLLM and Qwen send reasoning in a separate `reasoning_content` field — [aihub-core issue #2206](https://github.com/bbvch-ai/aihub-core/issues/2206)
- Open WebUI has a community filter that turns DeepSeek R1 `<think>` tags into collapsible "Thought for X seconds" panels — [Open WebUI community: DeepSeek R1 think formatter](https://openwebui.com/posts/dc520101-ced6-43c8-ab3d-238830623e22)
- AI Elements ships ready-made `Reasoning` and `ChainOfThought` components: step-by-step reasoning shown as a collapsible trace — [AI Elements: Reasoning](https://elements.ai-sdk.dev/components/reasoning); [AI Elements: Chain of Thought](https://elements.ai-sdk.dev/components/chain-of-thought)
- Design caveat: vendors often expose only summaries, so a UI should render whatever each provider actually sends rather than promise full raw reasoning everywhere — [synara issue #801](https://github.com/Emanuele-web04/synara/issues/801)

**Screen readers**
- ChatGPT announces "Thinking" through a hidden `role="status"` when generation starts — [azukiazusa.dev: Accessible streaming chat UI](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui)

### Inferences
- Hive should add a `reasoning` event type to its server event stream, normalised from Anthropic `thinking_delta`, OpenAI reasoning summaries, Gemini thoughts and DeepSeek `reasoning_content`. On the web, show one ThinkingBlock: a live header (optionally the latest summary heading), auto-open while streaming, collapsing to "Thought for Ns".
- For newer Claude models, Hive's server must request `display: "summarized"` or nothing will show.

### Gaps
- Primary or official descriptions were not found of:
  - the claude.ai thinking UI (e.g. live summary headers);
  - ChatGPT's "Thought for Xs" and reasoning-summary panel;
  - Gemini app "Show thinking";
  - DeepSeek's chat UI;
  - Grok's "Think" panel.

  The pattern above is widely copied and consistent with them, but per-product specifics are unverified.

## Agent work timelines: tool calls, diffs, terminal, plans/todos, live previews, replays

### Takeaway
Leading coding agents share a vocabulary:
- a plan or live todo list with pending, running, done and failed states;
- each tool call (Read, Edit, Bash, Search) as one collapsible line with its arguments;
- inline diffs with per-hunk accept or reject (Cursor);
- terminal output in an expandable block;
- a live preview pane (Replit, and by common report Lovable, v0 and Bolt);
- a scrubbable full-session replay (Devin, Manus `?replay=1`).

### Cited Findings
**Claude Code** (AYDesign, 7 Jun 2026; design-blog opinion) — [AYDesign: Best AI coding agent UX examples 2026](https://www.aydesign.ai/blog/best-ai-coding-agent-ux-examples-2026)
- Each tool call (Read, Edit, Bash, Grep) is a collapsible block with its arguments visible.
- Plan mode writes the full plan before any file is touched.
- A live todo list updates as tasks complete, and the user can interrupt.
- Permission prompts appear per tool on first use and are then remembered.

**Cursor** — [AYDesign](https://www.aydesign.ai/blog/best-ai-coding-agent-ux-examples-2026); [Koenig AI Academy: coding agents compared on five primitives](https://academy.kspl.tech/blog/ai-coding-agent-workflow-primitives-2026)
- Edits appear as inline diff hunks, each with its own accept or reject control.
- Composer shows multi-file changes as diffs to scrub through before committing.
- Terminal commands and file reads appear as separate expandable items.

**Devin** — [AYDesign](https://www.aydesign.ai/blog/best-ai-coding-agent-ux-examples-2026)
- One session window shows a browser, a shell and an editor together.
- Step-by-step playback can be scrubbed like a video, and the whole session can be replayed.

**Replit Agent** — [AYDesign](https://www.aydesign.ai/blog/best-ai-coding-agent-ux-examples-2026)
- Build steps stream into the workspace as the app is built.
- A live preview pane sits beside the file tree and terminal and serves as the verification step.

**Codex** — [Daniel Vaughan: Migrating Cursor to Codex CLI](https://codex.danielvaughan.com/2026/03/28/migrating-cursor-to-codex-cli/); [Koenig AI Academy](https://academy.kspl.tech/blog/ai-coding-agent-workflow-primitives-2026)
- Plan mode has been on by default since v0.94.0. The `update_plan` tool, which keeps a structured step list inside a turn, shipped opt-in.
- Codex CLI shows diffs for approval in the terminal: less visual, but scriptable.

**Cursor todo data** — [herdr-web issue #15](https://github.com/DanielFGray/herdr-web/issues/15) (the issue's dates are inconsistent, so this is weak evidence)
- Todos are TodoWrite calls with a status per item, replayed in order.

**GitHub Copilot coding agent** — [Koenig AI Academy](https://academy.kspl.tech/blog/ai-coding-agent-workflow-primitives-2026)
- Writes its session log into the pull request timeline while it works.

**General design guidance** — [Setproduct: 16 AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns)
- A "live step ledger" with pending, running, done and failed states.
- Steps collapse to one line, and expanding one reveals its tool calls.
- The running step stays pinned in view.

**Manus** — [Manus docs: Wide Research](https://manus.im/docs/features/wide-research)
- Shares finished runs as replays through a `?replay=1` link.
- One review calls Task Replay "a full run review with steps, decisions and outputs" (unverified review).

**Components** — [AI Elements on GitHub](https://github.com/vercel/ai-elements); [shadcn/ui AI Elements](https://ui.shadcn.com/docs/ai-elements)
- AI Elements provides `Plan`, `Task`, `Tool` and `ChainOfThought` components for these timelines.

### Inferences
- Hive already has Run pages, Bridge/ACP agents and server events. The premium step is to render ACP tool-call and plan updates as a step ledger:
  - one line per step with an icon, verb and target ("Edited `src/app.ts` +12 −3");
  - a running shimmer on the active step;
  - expandable diff and terminal panes.
- Store the event log so any finished run can be replayed (scrubber plus speed) — the Devin and Manus pattern. Since events are already persisted for the event stream, replay is mostly a front-end feature.

### Gaps
- No primary or recent source was found for:
  - Codex web's task UI (logs, diff tab, PR button);
  - Jules (plan approval, diff view);
  - Lovable, v0 and Bolt live-preview and streaming file-tree UIs;
  - Claude Code web or desktop timelines.

  These are believed to follow the patterns above but are unverified here.

## Generation showcases: pictures, video, slides being made

### Takeaway
Primary documentation was thin.
- **Images:** the OpenAI Image API officially supports up to 3 progressive partial images per request (`partial_images` 0–3, `image_generation.partial_image` events). This is the mechanism behind a "blur-to-sharp" reveal, but a Dec 2026 forum report says partials stopped arriving.
- **Slides:** Gamma's own material claims all slides are generated at once. The "slide 1 ready while slide 3 generates" pattern is documented by a third party.
- **Video:** no primary source on in-progress previews for Sora, Veo/Flow, Runway or Kling was found. Midjourney video shows looping hover previews of a finished batch.

### Cited Findings
**Images**
- OpenAI image streaming:
  - `partial_images` takes 0–3.
  - Each preview event (`image_generation.partial_image`) carries a zero-based index and base64 data you can render directly. The final image comes in `image_generation.completed`.
  - The final image may arrive before all requested partials.
  - Source: [OpenAI API: image generation streaming events](https://developers.openai.com/api/reference/resources/images/generation-streaming-events); [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation.md)
- A Dec 2026 community report says `partial_images` 1–3 returned no partial events on any GPT Image model, on both the Image API and the Responses API. The poster also says ChatGPT no longer appeared to show partials. This is one user's report with no OpenAI response seen — [OpenAI community thread](https://community.openai.com/t/image-api-responses-image-tool-partial-images-returns-no-partial-images-docs-example-included/1424581)
- Developers asked how to reproduce the app's image progress/status; a suggested workaround for edits is to show a blurred copy of the source image while the output generates — [OpenAI community: gpt-image-1 progression like in the app](https://community.openai.com/t/gpt-image-1-image-progression-status-like-in-the-app/1249660)
- OpenAI announced ChatGPT Images 2.5; its UI details were not fetched — [OpenAI: Introducing ChatGPT Images 2.5](https://openai.com/index/introducing-chatgpt-images-2-5/)

**Video**
- Midjourney video: once a batch finishes, hovering the row previews all the videos, which loop so you can check the seam — [Future Tech Pilot: New Midjourney Video Update](https://future-tech-pilot.kit.com/posts/new-midjourney-video-update)
- Openjourney, an open-source Midjourney-style clone using Imagen 4 and Veo, shows skeleton loading states while generating — [github.com/ammaarreshi/openjourney](https://github.com/ammaarreshi/openjourney)

**Slides**
- Gamma's guide says a single prompt becomes a polished draft in about 30–60 s — [Gamma guide](https://gamma.app/explore/content/guides/gamma-fast-ai-presentation-generation-from-a-single-prompt)
- Another Gamma guide claims the AI "generates all slides simultaneously" (marketing framing) — [Gamma guide](https://gamma.app/explore/content/guides/what-ai-can-create-presentation-slides-in-minutes)
- A third-party slide generator (pitchshow.ai) streams slides so users can work with slide 1 while slide 3 is still generating. Its write-up calls this far better than a single spinner for the whole deck — [DEV: I built an AI presentation generator using React streaming](https://dev.to/jiade/i-built-an-ai-presentation-generator-using-react-streaming-heres-what-actually-works-1ha4)

### Inferences
- Pictures:
  - Use OpenAI `partial_images` when available. Render each partial under a CSS blur that eases to 0 as the index increases, and fall back to a honey shimmer placeholder of the right aspect ratio when no partials arrive.
  - Providers without partials (Gemini/Imagen, Flux via OpenRouter) need a skeleton plus a stage label ("Composing… Rendering… Finishing").
- Video:
  - The safe premium pattern is a storyboard-first view: show the prompt split into shots or keyframes as cards, then an animated placeholder with elapsed time and an estimate, then hover-loop previews when done.
- Slides:
  - Hive should stream an outline first, then fill slide cards one by one (skeleton → title → body → image) as each slide's JSON completes. Per-slide streaming beats a single wait.

### Gaps
- No primary source was found for:
  - ChatGPT's in-app blur-to-sharp or top-down reveal (widely observed, but undocumented);
  - Midjourney's in-progress percentage and preview grid;
  - Sora app, Runway, Kling, Veo/Flow progress UIs;
  - Gemini/Imagen image progress;
  - Canva, Beautiful.ai, Napkin generation animations;
  - whether Gamma visually reveals cards one by one in the editor.

  These need a hands-on teardown or video review.

## Multi-agent display: several AIs working at once

### Takeaway
Perplexity Model Council (5 Feb 2026) runs one query on three models at once. A synthesizer model then merges the answers and shows where they agree and differ (reported as a comparison table). Manus Wide Research fans out to many independent sub-agents, each with its own VM, that never talk to each other. Neither source documents the exact live layout.

### Cited Findings
- **Perplexity Model Council** (5 Feb 2026):
  - Selected in the main interface; runs the query across three models at once (examples: Claude Opus 4.6, GPT 5.2, Gemini 3.0).
  - A synthesizer reviews the outputs, resolves conflicts and returns one answer that "shows where the models agree and where they differ."
  - Web only for Max subscribers at launch.
  - Source: [Perplexity blog: Introducing Model Council](https://www.perplexity.ai/en-GB/hub/blog/introducing-model-council)
- The synthesizer compares the results in a table (secondary coverage, unverified) — [Gend: Perplexity Model Council](https://www.gend.co/blog/perplexity-model-council)
- Model Council later came to Perplexity Computer — [Perplexity blog: Model Council comes to Computer](https://hub-prod.perplexity.ai/hub/blog/model-council-comes-to-computer); [TechCrunch, 27 Feb 2026](https://techcrunch.com/2026/02/27/perplexitys-new-computer-is-another-bet-that-users-need-many-ai-models)
- **Manus Wide Research**:
  - The main agent splits a request into independent sub-tasks and deploys hundreds of sub-agents in parallel.
  - Each sub-agent has its own VM, tools and internet access, and sub-agents never talk to each other.
  - Source: [Manus docs: Wide Research](https://manus.im/docs/features/wide-research); [Manus blog](https://manus.im/blog/introducing-wide-research)
- Launch coverage reported 100+ parallel agents, Pro-first rollout and "experimental" status — [VentureBeat](https://venturebeat.com/ai/youve-heard-of-ai-deep-research-tools-now-manus-is-launching-wide-research-that-spins-up-100-agents-to-scour-the-web-for-you); [AlternativeTo, Jul 2025](https://alternativeto.net/news/2025/7/manus-unveils-new-wide-research-mode-enabling-100-parallel-ai-agents-for-scalable-tasks)

### Inferences
- For Hive Crews, a strong pattern is a "council" view:
  - a row or grid of compact per-model lanes (avatar, model name, live status: thinking, writing or done, plus elapsed time and tokens), each streaming its own text;
  - a synthesis card beneath, with Agree, Differ and Unique sections.

  On phone width, collapse the lanes into tabs or chips with live dots.
- For large fan-outs (Wide-Research style), show a progress grid of sub-task tiles that fill in, rather than many streaming text panes.

### Gaps
- Not researched in this budget: MGX/Atoms team-chat UI (agents as named team members posting in one chat), ChatDev visualisation, and the exact Model Council in-progress layout.

## Accessibility and performance (reduced motion, screen readers, long outputs)

### Takeaway
Do not put `aria-live` on the streaming reply. Keep the reply body out of live regions. Use a separate visually hidden `role="status"` that says "responding/thinking" at start and "finished" at the end; Claude.ai and ChatGPT both do this. Keep focus in the composer. For motion, honour `prefers-reduced-motion` (Streamdown falls back to an opacity fade). For performance, drop per-word spans once a message is done and avoid re-rendering finished blocks.

### Cited Findings
- **ChatGPT markup** — [azukiazusa.dev: Accessible streaming chat UI (tested Chrome 151, 2026)](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui)
  - Each turn is a `<section data-turn>` with a hidden `<h4>` naming the sender.
  - The reply body has no `aria-live` or `aria-busy`.
  - A hidden `role="status"` (`aria-live="polite"`, `aria-atomic="true"`) announces "Thinking" at start and "Response complete" at end.
- **Claude.ai markup** — [azukiazusa.dev](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui)
  - The history uses the ARIA `feed` pattern: each message is `role="article"` with `aria-posinset`/`aria-setsize`.
  - A streaming message is labelled "Currently streaming message," then "Message 2 of 2" when done.
  - The streaming body is kept out of live regions. A separate `role="status"` announces "Claude is responding" and "Claude finished the response."
  - Focus stays in the input.
- **Announcement guidance**
  - Avoid `aria-live` on each reply; use one dedicated live region that announces each message once it is complete — [Smashing Magazine, Nov 2026](https://smashingmagazine.com/2026/11/making-immersive-llm-chat-experiences-more-accessible/)
  - Typical implementations update the DOM 5–20 times a second. If streaming must be announced, use `polite` plus `aria-busy` during streaming and a bounded summary at the end, or batches every 2–3 s. `aria-busy` support varies between browser and screen-reader pairs. No standard defines "accessible streaming" yet — [tianpan.co, 17 Apr 2026](https://tianpan.co/blog/2026-04-17-ai-accessibility-streaming-screen-readers); [tianpan.co, 29 Jun 2026](https://tianpan.co/blog/2026-06-29-streaming-tokens-meet-the-screen-reader)
  - Atlassian Rovo bug: dynamically updated content was not announced. The recommended fix is a status region for thinking and done, without moving focus — [Jira ROVO-978](https://jira.atlassian.com/browse/ROVO-978)
  - MUI X Chat uses `role="log"` with `aria-live="polite"` on the scroller, so complete messages are announced — [MUI X Chat accessibility](https://mui.com/x/react-chat/accessibility/)
- **Cancel and retry states**: streaming chat needs cancel and retry states, not just a spinner — [DEV: babycat](https://dev.to/babycat/streaming-chat-needs-cancel-and-retry-states-not-just-a-spinner-3d87)
- **Performance and motion** (Streamdown) — [Streamdown animation docs](https://streamdown.ai/docs/animation); [Streamdown 2.5 changelog](https://vercel.com/changelog/streamdown-2-5)
  - `isAnimating=false` removes the animate plugin.
  - `sep: "char"` adds many DOM nodes.
  - Completed code blocks no longer re-render (2.5).
  - Reduced motion falls back to an opacity fade.

### Inferences
- Hive checklist:
  - Copy Claude.ai's `feed`/`article` structure and add a status region ("Hive is thinking / writing / finished"; for crews, "3 of 4 helpers finished").
  - Never move focus while streaming.
  - Under `prefers-reduced-motion`, turn off the blur, stagger and shimmer, keeping at most an opacity fade.
  - Virtualise or freeze old messages in very long threads.
  - Add each new showcase view (council, replay) to the UI audit route list per CLAUDE.md.

### Gaps
- Gemini's and Perplexity's screen-reader markup was not checked.
- No benchmark data was found comparing render cost across Streamdown, react-markdown and llm-ui on long outputs.
