# Hive redesign: review round 3

> **Superseded as the plan by [MASTER-PLAN.md](MASTER-PLAN.md) (14 Dec 2026).** This file is kept as the research record; where they disagree, MASTER-PLAN wins.

Status: research only. Nothing in this file has been built.
Read with: `REDESIGN-PLAN.md`, `UI-SYSTEM-RESEARCH.md`, `PLAN-REVIEW.md`.
This round has three parts: new errors in the plan (Part E), new advanced features (Part F), and a per-UI-part spec (Part U). Part Q lists the new questions for you.

Numbering continues from round 2 (A1–A20 errors, B1–B22 features). New items are E1… and F1…

---

## Part E: errors and anomalies found this round

### 🔴 Would break the build or the product

**E1. Page transitions will silently do nothing.**
The plan relies on React Router's `viewTransition` for page animations. The old Hive used `<BrowserRouter>`, which ignored the prop. React Router lists `useViewTransitionState` under *framework* and *data* modes only. Newer React Router docs (8.x) also deprecate the `viewTransition` props in favour of React's own `<ViewTransition>` component.
*Fix:* use a data router (`createBrowserRouter`) from day one, and put all transitions behind one `useHiveTransition()` wrapper. Switching to `<ViewTransition>` later then touches one file. Add a test that fails if a route change runs without a transition when motion is allowed.

**E2. Screen readers would read every streamed token.**
If the chat answer sits inside an `aria-live` region, NVDA and JAWS read partial sentences dozens of times a second. A public accessibility review of claude.ai found the reverse problem: nothing is announced when an answer finishes.
*Fix:*
- The streaming body is **not** a live region.
- A separate, visually hidden `role="status"` (polite) says "Hive is answering", then "Answer ready, 240 words".
- An option to read the whole answer once when it completes.
- For very long runs, batch announcements every 2–3 s.
- `aria-busy` while streaming (helpful, but don't rely on it alone).
- Focus never moves during streaming.
- Test this by hand with NVDA and VoiceOver; automated tools cannot test streaming.

**E3. Several open tabs could freeze the app.**
Over HTTP/1.1 a browser allows ~6 connections per site, shared by all tabs. Each `EventSource` holds one open for good, so 3 tabs with 2 streams each block normal requests. Caddy serves HTTP/2, which multiplexes streams over one connection. But some corporate or antivirus proxies downgrade to HTTP/1.1.
*Fix:*
- **One** event stream per browser, not per panel: a `SharedWorker` (or leader tab + `BroadcastChannel` where SharedWorker is missing) owns the connection and fans events out to tabs.
- Every event carries an id. On reconnect, `Last-Event-ID` replays what was missed.
- The server keeps a short event ring buffer per user (e.g. last 10 min) and sends a heartbeat comment every 15 s, so proxies don't cut idle streams.

**E4. Approvals from external agents had no defined mapping.**
ACP agents (Claude Code, Gemini CLI, Codex, etc.) ask permission through `session/request_permission` with options such as allow once, allow always, reject once and reject always. ACP has rules here:
- If a turn is cancelled, every pending request **must** be answered as `cancelled`.
- An error reply is **not** a yes.

The plan's approval cards did not cover this.
*Fix:*
- Every ACP permission request becomes a Hive approval card with the agent's own option labels.
- "Always" choices are stored per project in the Security Centre (B20), where they can be revoked.
- Cancel, time-out or tab close answers `cancelled`, never "allow".
- Hive policy (A3) runs *before* the card: blocked tools are rejected without asking you.

**E5. MCP connections are a security hole if done naively.**
MCP uses OAuth 2.1. Per secondary sources, the newest spec prefers Client ID Metadata Documents (CIMD) and keeps Dynamic Client Registration only as a fallback. Studies of public MCP servers found widespread registration and redirect flaws.
*Fix:*
- Hive publishes its own CIMD document at a fixed URL (`https://hivedev.in/.well-known/...`).
- PKCE is always on.
- An exact redirect-URI match.
- Tokens are kept in the vault and never given to a model.
- Each MCP server is shown with the tools it exposes. Each new tool needs approval on first use.
- A tool whose description changes is flagged (a "rug pull" defence).
- MCP tool output is labelled untrusted (A3).

**E6. The Master model needs a qualification test.**
The plan lets you pick any model as Master. Many models (especially free or small ones) are unreliable at multi-step tool use: malformed JSON, invented tool names, loops.
*Fix:*
- A short built-in **Master exam**: about 10 scripted tool-use tasks run once per model and scored.
- Only models that pass can be Master. The others can still be workers.
- Results feed the model scoreboard (B10).
- Loop guard: the same tool with the same arguments 3 times stops the run and asks you.

### 🟠 Real bugs or gaps

**E7. No performance budget.**
Shiki (code highlighting), the diff viewer, Mermaid and audio code are heavy. Loaded upfront, the first screen would be slow on Indian mobile data.
*Fix:* a budget checked in CI:
- first-load JS ≤ 170 KB gzip; LCP ≤ 1.8 s on "Fast 4G, Mumbai"; INP ≤ 150 ms.
- Shiki, diffs, Mermaid, the voice engine and the `/design` page are each lazy-loaded.
- Shiki uses only the languages it needs.
- Fonts are subset and preloaded; Devanagari loads only when needed (`unicode-range`).

**E8. Light and dark detection flash.**
Without an inline script in `<head>`, the page paints in the wrong theme for a frame.
*Fix:*
- A ~300-byte blocking script sets `data-theme` before first paint.
- `color-scheme` is set on `:root`, so scrollbars and form controls match.
- `<meta name="theme-color">` is updated for both themes.

**E9. Numbers, money and time were not localised.**
*Fix:*
- `Intl.NumberFormat('en-IN')` everywhere: 1,23,456 (lakh grouping), ₹ for rupee costs, $ kept for API prices with an optional ₹ estimate.
- Compact format: "1.2 L tokens" or "1.2 lakh".
- Times in IST by default, with relative time ("4 min ago") through `Intl.RelativeTimeFormat`.
- Times update live; the exact timestamp is in a tooltip and `<time datetime>`.
- `tabular-nums` on every changing number, so digits don't jump.

**E10. iPhone haptics don't exist on the web.**
The plan mentioned haptic feedback on hold-to-ship. Safari has no Vibration API.
*Fix:* haptics only where supported (Android), always paired with sound or visual feedback; never the only signal.

**E11. The integration branch can be green per worker but broken together.**
Two workers can each pass tests and still clash in meaning (both rename the same function, or change one API in two ways).
*Fix:*
- After every merge into the integration branch, CI runs again on the combined code before Review.
- Conflict Forecast (B11) also checks for overlapping *symbols*, not just files.
- A semantic conflict sends the work back to the Master with both diffs.

**E12. Optimistic UI without rollback rules.**
Local-first instant updates (F1) will sometimes fail on the server.
*Fix:*
- Every optimistic change has a defined undo.
- On failure: revert the change with a short shake, show a toast with "Retry", and log it.
- Never optimistic for money, merge, deploy, delete or key actions; those wait for the server.

**E13. Token-by-token rendering causes layout jank.**
Streaming markdown re-parses and re-flows on every chunk. Half-finished code fences and tables flash broken formatting.
*Fix:*
- Streamdown (or the same idea): it closes unfinished markdown safely while streaming.
- Render at most once per animation frame.
- The code-block height is reserved once it opens.
- The scroll stays pinned to the bottom only if you were already at the bottom; otherwise a "↓ New output" pill.

**E14. Keyboard focus is lost after actions.**
Closing a dialog, deleting a list item or changing route usually drops focus to `<body>`.
*Fix:* written rules:
- A closed dialog returns focus to its trigger.
- After deleting a list item, focus moves to the next item.
- After a route change, focus goes to the page `<h1>` (with `tabindex=-1`), and a polite announcement gives the page name.

**E15. Texture and noise can fail contrast and printing.**
This extends A17. Grain under small text lowers the effective contrast. `prefers-contrast: more` and Windows `forced-colors` were not handled.
*Fix:*
- Textures sit only on page and panel backgrounds, never under text below 14 px.
- With `prefers-contrast: more` or `forced-colors: active`, textures are turned off and borders strengthened.
- With `print`, textures are off and the light theme is forced.

**E16. Drag-only interactions.**
This extends A11. The Score (timeline) and Comb (board) had drag actions.
*Fix:* WCAG 2.5.7 requires a non-drag way to do the same thing. Every drag action also gets a menu ("Move to…") and keyboard shortcuts (`⌥↑/↓`).

**E17. The cost ticker can mislead.**
Streaming token counts are estimates until the provider sends final usage.
*Fix:* show a "~" before live costs. Replace it with the exact figure when the run ends, and keep both in the run log.

**E18. Long runs and laptop sleep.**
Agent runs take minutes. Closing the laptop or losing the network must not lose state.
*Fix:*
- Runs live on the server, never in the tab.
- The tab is only a view; reopening resumes from `Last-Event-ID` (E3).
- Web Push (A15) tells you when a run needs you or finishes.

**E19. Rate limits and 429s were not part of the UI.**
*Fix:*
- Every provider key shows its remaining quota where the API reports it.
- On a 429, the Keyring (A13) fails over to the next key and a small note in the run log says so.
- A "Paused until 14:32" state with a countdown appears if all keys are limited.

**E20. Old Hive data.**
This is still open: keep, import or archive the current Hive's chats, projects and keys? The new schema should include a one-time importer if you want to keep them (see Q1).

---

## Part F: new advanced features

### Speed and feel

**F1. Instant UI (local-first cache).**
Like Linear: projects, runs, chats and settings are cached in IndexedDB. Every screen opens from the cache at once, then syncs changes from the server (deltas with a sync id). Edits apply on screen immediately (with E12 rules). This makes Hive feel instant from India, even on a small server.

**F2. One live stream for everything.**
A single SSE connection per browser carries all live events: run steps, approvals, costs, CI results, deploy status and presence. See E3.

**F3. Prefetch on intent.**
Hovering a link for 80 ms or focusing it with the keyboard preloads that page's data and code. On phones this happens on touch-start.

**F4. Optimistic, undoable everything (safe actions).**
Rename, archive, label, move and reorder happen instantly. A toast offers Undo for 6 s. The undo also works from `⌘Z` while the toast is open.

### Agents and pipeline

**F5. ACP-native agents.**
Claude Code, Gemini CLI, Codex CLI, Goose and other ACP agents plug in as workers through one adapter. The plan updates they send become the live Plan panel. Their tool calls become timeline steps with status (pending, in progress, completed, failed) and diffs.

**F6. Agent Inbox.**
Inspired by LangChain's ambient-agent inbox. Everything that needs you sits in one inbox, sorted by urgency, in three kinds:
- **Notify:** FYI, no action.
- **Question:** the agent is blocked and needs an answer.
- **Review:** approve, edit or reject a proposed action.

Each item has the run, the context and one-key actions. Replying to a question resumes the run from where it paused. This replaces scattered notifications.

**F7. Master exam and model scoreboard.**
See E6. Each model gets a public-to-you report card: tool-use pass rate, speed, cost per task, and win rate in your reviews.

**F8. Plan diff.**
When the Master changes the plan mid-run, Hive shows what changed (steps added, removed or reordered) as a diff, not a silent replace.

**F9. Run snapshots and branching.**
Any step of a run can be forked: "Try again from here with Gemini" (it extends B9). Both branches appear side by side in the Score with their cost and test results.

**F10. Spending guardrails per run.**
Before a run starts, Hive shows an estimated cost range (A13). You can set a hard cap per run, per day and per project. At 80% you get a warning; at 100% the run pauses and asks.

**F11. Secret scanner on every diff.**
Before any push, diffs are scanned for keys and tokens (gitleaks-style rules). A match blocks the push and shows the exact line.

**F12. Dependency and licence check.**
New packages in a diff get a card: their licence, weekly downloads, last publish date and known advisories. Typosquats (names close to popular ones) are flagged.

### Interface

**F13. Procedural project seals.**
Each project gets a unique guilloché seal (fine engraved spiral lines, like a watch face) generated from a hash of its name: the same name always gives the same seal. It is used as the project's icon, on its header, and as a subtle watermark on its Dossier. It is drawn as SVG with hypotrochoid curves, so it stays crisp at any size and needs no image files. It fits direction A "Engraved" and no other product has it.

**F14. Living numbers.**
Costs, token counts, test counts and progress roll digit by digit (NumberFlow-style) instead of jumping. Tabular figures keep widths stable. Motion is off with reduced-motion.

**F15. Composer that grows.**
The input box auto-grows with CSS `field-sizing: content` (Baseline since June 2026), with a JS fallback.
- `@` mentions files, runs and models; `/` runs commands.
- Paste an image or a log to attach it; paste a GitHub URL to make a task (B13).
- A draft is saved per chat.
- `↑` in an empty composer edits your last message.

**F16. Command palette, done properly.**
`⌘K`:
- Before you type: recent items and suggested actions.
- Results are grouped (Go to, Actions, Projects, Runs, Settings), with a "Top result" first.
- Fuzzy search with synonyms ("delete" finds "remove").
- Each row shows its shortcut, which teaches shortcuts over time (B17).
- Nested pages ("Change model ›").
- The footer shows the navigation keys.
- Context-aware: inside a project, the project's actions come first.

**F17. Peek.**
Holding `Space` on a focused list row (or long-press on touch) shows a large preview without leaving the list. `Space` is safe here because voice moved to ⌥Space (A5) and peek only works when a row, not a text field, has focus.

**F18. Split view.**
`⌘\` opens a second pane: watch a run on the right while working in chat on the left. Panes can be resized by drag *or* keyboard (E16).

**F19. Presence of agents.**
Small monograms (A16) appear on the files and tasks each agent is touching right now, like a teammate's cursor in Figma. Clicking one jumps to that agent's live step.

**F20. Activity heat strip.**
A one-line strip per project shows the last 30 days of runs, merges and failures, like a GitHub contribution graph, drawn in the theme's accent scale.

**F21. Ambient status in the tab.**
The browser tab title and favicon show state: `● Hive · 2 waiting` and a small dot on the icon when approvals are waiting. The app badge does the same when it is installed as a PWA.

**F22. Sound kit.**
This extends the plan's Sound feature. There are 6 quiet sounds (send, done, needs you, error, merge, deploy), each under 150 ms. They are off by default, follow quiet hours (B18), and are never the only signal.

### Voice

**F23. Voice with barge-in.**
You can interrupt Hive while it is speaking, and it stops at once (echo cancellation and voice activity detection). Short spoken commands ("approve", "pause the run", "what's failing?") map to actions with a spoken confirmation for risky ones. Hinglish is supported through Sarvam.

**F24. Read-back of changes.**
"Read me the diff summary" gives a spoken summary of what changed and why, not code read aloud.

### Safety and admin

**F25. Session and device list.**
See every signed-in device (browser, city from IP, last active). You can sign any of them out. New-device sign-ins send an alert.

**F26. Audit timeline with filters.**
Every sensitive event is recorded: key added, approval given, merge, deploy, settings change, failed sign-in. It can be filtered and exported as CSV.

**F27. Break-glass mode.**
One button stops all runs, revokes temporary tokens and pauses all schedules. It is for "something is going wrong right now". It needs a hold or a typed confirmation, and records why.

---

## Part U: every UI part, specified

Each part lists states, motion and accessibility. Tokens come from `UI-SYSTEM-RESEARCH.md`.

| Part | States it must have | Motion | Accessibility and notes |
|---|---|---|---|
| **Button** | default, hover, active (pressed), focus-visible, disabled, loading | press: scale 0.97, 100 ms; no hover motion on touch | Loading keeps the width (no jump); label stays for screen readers ("Saving…"). Disabled buttons that explain *why* use a tooltip on a wrapper. |
| **Icon button** | as button + toggled | same | Always has `aria-label`; tooltip after 500 ms, instant for neighbours once one is open. |
| **Input / textarea** | empty, filled, focus, invalid, disabled, read-only | none on typing | Label always visible (no placeholder-only). Errors under the field, linked by `aria-describedby`, shown after blur or submit, not while typing. `field-sizing` for auto-grow. |
| **Select / combobox** | closed, open, searching, empty result, loading options | open 150 ms ease-out from trigger | Type-ahead; `aria-activedescendant`; ≥7 options get search. |
| **Checkbox / switch / radio** | off, on, mixed (checkbox), disabled, focus | thumb 150 ms | A switch applies instantly; a checkbox applies on save. Hit area ≥ 24 px. |
| **Tag / chip / badge** | neutral, status (ok, warn, error, info, running), removable, selectable | none (only `running` has a slow pulse, off with reduced motion) | Status never by colour alone: always an icon or word too. Fixed set of status colours (fixes A7). Monospace for ids and branches. |
| **Tooltip** | hidden, delayed show, instant show (group), hidden on scroll | 100 ms fade, no slide | Never holds the only copy of important info. Not on disabled elements directly. Esc closes. |
| **Popover / menu** | closed, open, submenu, checked item | 150 ms scale 0.96→1 from trigger origin (`--ease-out`); closing is faster (100 ms) | Arrow keys, type-ahead, Esc closes, focus returns. Uses CSS anchor positioning where supported, with Floating UI fallback. |
| **Dialog** | closed, open, nested confirm, busy | 200 ms scale + fade; backdrop fade | Focus trapped; Esc closes unless it would lose work ("Discard draft?"); first focus on the safest action. |
| **Sheet / drawer** | closed, open, dragging (touch), snap points | `--ease-drawer` 300 ms | Swipe to close on touch *and* a close button. |
| **Toast** | info, success, error, action (Undo), loading→done, stacked | slide in from bottom-right 200 ms; stack collapses | `role=status` (polite) except errors (`alert`). Pauses on hover/focus. Errors don't auto-close. Max 3 visible. |
| **Banner** | info, warning, critical, dismissible | height animate with `interpolate-size` where supported | For account-wide states (AWS plan countdown, keys limited). |
| **Tabs** | default, selected, focus, overflow | indicator slides 200 ms | Arrow keys move; manual activation for heavy tabs. |
| **Segmented control** | as tabs | thumb slides | For 2–4 view options (List/Board, Light/Dark). |
| **Table / list** | loading (skeleton rows), empty, filtered-empty, error, selected, multi-select, hover | new rows fade in; deleted rows collapse 150 ms | Sticky header; `j/k` to move, `x` to select (remappable, A6); bulk bar appears on selection; virtualised over 200 rows. |
| **Board (Comb)** | columns, card, dragging, drop target, empty column | card lifts while dragging | Twin list view (A11) and "Move to…" (E16). |
| **Timeline (Score)** | live, paused, failed step, collapsed group, forked branch | new steps slide in 150 ms | Each step is a list item with status text; zoom by keyboard. |
| **Code block** | streaming, complete, collapsed (>30 lines), wrapped | none | Copy button (icon → "Copied" for 1.5 s); language label; Shiki lazy-loaded (E7). |
| **Diff viewer** | unified, split, collapsed files, commented line, loading large file | none | Keyboard `n/p` between hunks; "Viewed" checkboxes per file; files over 1,000 lines load on demand. |
| **Chat message** | user, assistant streaming, assistant done, error with retry, tool step, approval card, edited | streaming text appears with no per-token animation | E2 and E13. Hover actions: copy, retry, continue with another model, branch. |
| **Approval card** | pending, approved, rejected, expired, cancelled | pending has slow border shimmer (off with reduced motion) | Shows the exact command or diff; "always" options are revocable (E4). |
| **Skeleton** | used only for 1–10 s loads (NN/g) | shimmer 1.5 s, off with reduced motion → static | Must match the final layout so nothing jumps. Not shown for loads under ~300 ms (delay before showing). |
| **Spinner** | inline (button), local (panel) | rotation | Only when the layout is unknown; otherwise skeleton. |
| **Progress** | determinate %, indeterminate, steps (3 of 7), paused, failed | bar fills smoothly | For >10 s tasks: % plus a time estimate ("about 2 min left"). |
| **Empty state** | first-use, no results, filtered-out, error, permission | gentle fade | One sentence, one primary action, a small engraved illustration (B19). |
| **Error page** | 404, 403, 500, offline, maintenance | none | Says what happened and what to do; the offline page works from the service worker. |
| **Avatar / monogram** | image, initials, agent monogram, presence dot | none | Neutral colours (A16); the presence dot also has text for screen readers. |
| **Number / cost** | live (~), final, over budget | digit roll (F14) | `tabular-nums`; en-IN (E9). |
| **Date / time** | relative, absolute, live-updating | none | `<time datetime>`; IST by default; full time in tooltip. |
| **Keyboard hint (kbd)** | default, pressed (when used) | flash on use | Shows ⌘ on Mac, Ctrl on Windows. |
| **Command palette** | empty (recents), typing, no results, nested page, running action | open 150 ms; no animation when typing | F16; `role=dialog` + `combobox`/`listbox`. |
| **Nav rail** | expanded with labels (default, A12), collapsed, active, badge | width 200 ms | Labels in `aria-label` when collapsed; badge counts read aloud. |
| **Breadcrumbs** | default, truncated middle | none | `nav` with `aria-label="Breadcrumb"`; last item `aria-current`. |
| **Login** | passkey autofill, password, setup code, recovery code, locked out, new-device | page fade; seal draws in once | Passkey conditional UI (`autocomplete="username webauthn"`); recovery codes (A4); no motion on repeat visits. |
| **Settings forms** | clean, dirty, saving, saved, error | "Saved" tick 1.5 s | Autosave for toggles; explicit Save for keys and dangerous fields. |
| **Voice dock** | idle, listening, thinking, speaking, interrupted, muted, no permission | level meter follows voice; reduced motion → static bars | Push-to-talk ⌥Space (A5); live captions always shown. |
| **Charts (spend, usage)** | loading, empty, single point, normal, hover point | draw-in once, 400 ms | Table view toggle for every chart; colour-blind-safe series. |

---

## Part Q: new questions

- **Q1.** Old Hive data: import it, archive it as read-only, or start empty?
- **Q2.** Should the Agent Inbox (F6) be the home page instead of the dashboard?
- **Q3.** Sounds (F22): off by default (recommended), or on?
- **Q4.** Should project seals (F13) be fully automatic, or can you "re-roll" one you don't like?
- **Q5.** Spending caps (F10): what default daily cap in ₹ across all keys?

Earlier open decisions still stand: REDESIGN-PLAN §14 (9), UI-SYSTEM-RESEARCH §11 (6), PLAN-REVIEW Part D (4).

---

## Sources (this round)

- ACP: [agentclientprotocol.com](https://agentclientprotocol.com) (prompt turn, tool calls, permission requests, plans)
- MCP authorization: [modelcontextprotocol.io specification](https://modelcontextprotocol.io/specification)
- Streamdown: [github.com/vercel/streamdown](https://github.com/vercel/streamdown)
- Passkey conditional UI: [web.dev passkey form autofill](https://web.dev/articles/passkey-form-autofill)
- Linear sync engine: [linear.app/blog](https://linear.app/blog)
- LangChain: [Introducing ambient agents](https://blog.langchain.com/introducing-ambient-agents), [UX for agents part 2](https://blog.langchain.com/ux-for-agents-part-2-ambient)
- Streaming accessibility:
  - [Smashing: accessible LLM chat (Nov 2026)](https://smashingmagazine.com/2026/11/making-immersive-llm-chat-experiences-more-accessible/)
  - [Smashing: stable streaming interfaces](https://smashingmagazine.com/2026/05/designing-stable-interfaces-streaming-content/)
  - [azukiazusa: accessible streaming chat UI](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui)
  - [claude.ai screen reader review](https://dev.to/wiscer/screen-reader-experience-analysis-on-claudeai-433a)
- React Router:
  - [useViewTransitionState](https://reactrouter.com/api/hooks/useViewTransitionState)
  - [view transitions how-to (v8 deprecation note)](https://unpkg.com/react-router@8.5.2/docs/how-to/view-transitions.md)
- SSE connection limits:
  - [The pitfalls of EventSource over HTTP/1.1](https://textslashplain.com/2019/12/04/the-pitfalls-of-eventsource-over-http-1-1/)
  - [Smashing: SSE over HTTP/2](https://smashingmagazine.com/2018/02/sse-websockets-data-flow-http2)
  - [W3C list: SSE in shared workers](https://lists.w3.org/Archives/Public/public-html-comments/2009Apr/0006.html)
- Guilloché:
  - [hypotrochoid (npm)](https://npmjs.org/package/hypotrochoid)
  - [binarymax/guilloche](https://github.com/binarymax/guilloche)
  - [Wolfram guilloché patterns](https://demonstrations.wolfram.com/GuillochePatterns/)
- NumberFlow: [github.com/barvian/number-flow](https://github.com/barvian/number-flow)
- Baseline: [June 2026 Baseline digest (field-sizing)](https://web.dev/blog/baseline-digest-jun-2026)
- Command palettes:
  - [Superhuman](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/)
  - [Retool](https://retool.com/blog/designing-the-command-palette)
  - [SaaSFrame examples](https://www.saasframe.io/md/blog/saas-search-modal-ux-examples)
  - [VS Code guidelines](https://code.visualstudio.com/api/ux-guidelines/command-palette)

Not yet confirmed (check on MDN before building): Baseline status of `text-box-trim`, `interpolate-size`, and CSS anchor positioning in Safari. Each is used only as an enhancement with a fallback above.
