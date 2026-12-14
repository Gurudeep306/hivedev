# Hive UI: deep research and the design system (draft 1, for discussion)

> **Superseded as the plan by [MASTER-PLAN.md](MASTER-PLAN.md) (14 Dec 2026).** This file is kept as the research record; where they disagree, MASTER-PLAN wins.

Status: **research and plan only.** Nothing is built. This is the companion to `REDESIGN-PLAN.md` and covers every part of the interface: one theme system for the whole site, every component, every state.

> **Corrections:** `PLAN-REVIEW.md` lists errors found in this draft and their fixes (hosting region, security model, colour roles, shortcuts, voice key, accessibility). Where they differ, the review wins.

---

## 0. How this was researched

**Read in full (primary sources):**
- **Vercel's Web Interface Guidelines:** all 88 rules.
- **Emil Kowalski's animation standards and "Great animations":** exact easing curves and durations.
- **Rauno Freiberg's "Invisible Details of Interaction Design."**
- **Nielsen Norman Group:** "Skeleton Screens 101" and "Progress Indicators."
- **Radix Colors' 12-step scale.**
- **Vercel Geist:** its colours and materials.
- **Anthropic's legal page** (for the agent plan).

**From searches (secondary; checked against each other):**
- **Linear's theme system:** three inputs (base, accent, contrast) generate about 98 colours, in LCH.
- **The W3C Design Tokens format:** its first stable version (2025.10), including a "resolver" for themes.
- **Colour:** OKLCH palettes and APCA contrast.
- **Interaction rules:**
  - toasts (Sonner)
  - status badges (Carbon, VA, Cegid and others)
  - data tables (Primer, Visa, Semrush)
  - forms (NN/g, WebAIM)
  - tooltips (Chrome, MDN, PatternFly)
  - command menus (SAP, Retool)
  - empty states (Atlassian, Vercel)
  - undo versus confirm versus press-and-hold (NN/g, Baymard, Smashing)
- **AI interfaces:**
  - AI loading and streaming (SAP Fiori AI)
  - AI components (Vercel AI Elements)
  - human-in-the-loop approvals
- **Texture:**
  - grain made with SVG noise (`feTurbulence`), and dithering and halftone (Codrops, Frontend Masters)
  - tactile and brutalist trends
  - Nothing's dot-matrix language
- **Type, icons and code:** fonts (UI, display serif, mono), icon sets, code diffs (Pierre), syntax themes (Shiki).
- **Motion, sound and accessibility:** View Transitions, anchor positioning, scroll-driven animation; UI sound; WCAG 2.2 focus and target size.

**Read next, with your permission (§16):**
- Linear's own redesign posts
- Raycast's design blog
- Emil's "choreograph" skill
- Carbon's status-indicator pattern
- Primer's data-table guidelines
- the Atlassian lozenge docs
- Sarvam's and ElevenLabs' voice docs

---

## 1. The theme system: one source, applied everywhere

You asked for a theme that's easy to maintain and applies to the whole site. This is the most important part, so it comes first.

### 1.1 Three token layers

```
Primitives          Semantic roles                 Component tokens
(raw values)   →    (what it means)           →    (where it's used)
amber-9             accent.solid                    button.primary.bg
graphite-2          surface.raised                  card.bg
graphite-6          border.subtle                   table.row.divider
                    text.primary / secondary        badge.neutral.fg
                    status.success.fg …             toast.bg
```

- **Components only ever use semantic or component tokens, never a raw colour.** A lint rule enforces this: no hex, RGB or OKLCH values in component code.
- **Source of truth:** one `tokens.json` in the **W3C Design Tokens format (2025.10, the first stable version)**.
  - A small build step turns it into CSS variables for Light and Dark.
  - The format's "resolver" defines the modes.
  - Using the standard means any design tool or Figma plugin can read our tokens later.

### 1.2 Generated, not hand-picked

This takes Linear's idea and makes it Hive's own:
- **Inputs:** a **base** (the neutral: graphite or bone), an **accent** (honey amber) and a **contrast** level.
- **Output:** every scale is generated in **OKLCH**: 12 steps for the neutral, the accent and each status colour.
- **Why:**
  - Changing the whole look later is one edit.
  - A **high-contrast mode** comes free; we only raise the contrast input.
  - Light and Dark are generated separately, never flipped, as the sources warn.
- **Checks:** every pair is tested automatically. **APCA**: Lc 90 for body text and Lc 60 for secondary text, the targets Radix guarantees. WCAG 2 ratios are checked as the legal baseline.

### 1.3 What each of the 12 steps is for (Radix's proven roles)

| Step | Role |
|---|---|
| 1 | App background |
| 2 | Subtle background (cards, sidebars, code blocks) |
| 3 / 4 / 5 | Element background: normal / hover / active or selected |
| 6 | Subtle borders and separators |
| 7 / 8 | Interactive borders and focus ring / their hover state |
| 9 / 10 | Solid fill / its hover state (the accent's purest colour) |
| 11 | Secondary text |
| 12 | Primary text |

- **Important for Hive:** amber is one of the colours whose solid fill needs **dark text, not white**, per Radix. So the primary button is amber with ink-dark text. That looks premium and stays legible.
- **Hue harmony** (Vercel's rule): borders, shadows and secondary text are tinted toward the background's hue. Shadows are never neutral grey on warm surfaces.

### 1.4 Surfaces and depth, without glass

- **Materials** (adapted from Geist):
  - **base**: the page, radius 6;
  - **raised**: cards, radius 10;
  - **floating**: menus and popovers, radius 12;
  - **modal**: radius 16.
- **Nested radii are concentric:** a child's radius is the parent's radius minus the padding.
- **Depth comes from three things, never blur:**
  1. a slightly different surface step;
  2. a 1 px border, drawn once, never doubled;
  3. layered shadows: a soft ambient shadow plus a tight direct one, tinted to the background.
- **The letterpress edge:** raised elements get a 1 px inner highlight on the top edge and a 1 px inner shade on the bottom. This one detail makes surfaces read as *solid and pressed*, the opposite of glass.
- **No blur, no translucency, no gradient fills.** Your rule.

### 1.5 Texture: Hive's fingerprint

Texture is a layer under everything, at low strength:

| Layer | Where | How | Strength |
|---|---|---|---|
| **Grain** | every surface | pre-rendered tile (AVIF/PNG, ~8 KB), not a live filter | 3–6% in Light, 2–4% in Dark (grain shows more on dark) |
| **Engraving** (fine wavy guilloché lines) | large empty areas only: sign-in, the Home masthead, empty states | one SVG pattern | 2–3% |
| **Hex lattice** (the Hive's own mark) | woven into the engraving, near-invisible | the same SVG | 1–2% |
| **Dither** | only during loading and empty states (a dithered fill fading in) | CSS or a small WebGL shader | moments only |

Rules from the research:
- Grain stays under 12%; above about 15% it looks like dirt or a rendering bug.
- Keep noise to 2–4 octaves.
- Put texture on one fixed, non-interactive layer, so scrolling stays smooth.
- Never put strong texture behind dense text.
- Turn textures down under "reduce transparency" and on low-power devices.

The two themes:
- **Dark, "Graphite":** warm near-black, about OKLCH L 0.17, with a faint warm hue. Charcoal grain and an engraving that catches light like etched metal. The amber glows only where it means something.
- **Light, "Bone":** warm off-white paper, about OKLCH L 0.97, with real paper-fibre grain. Ink text, and engraving like a banknote watermark.

---

## 2. Typography

| Role | Pick (all free) | Why | Rules |
|---|---|---|---|
| **Display** (page titles, big numbers on Home) | **Instrument Serif** (condensed, elegant), or **Fraunces** (has an optical-size axis) | A serif in a developer tool is rare: instantly premium and "only Hive" | Only at 28 px and up. Never in buttons or menus. |
| **Interface** | **Geist** (100–900, made for developer tools) | Precise and calm, reads well small | 13–14 px base for a dense laptop UI |
| **Mono** (code, ids, numbers in tables, cost) | **Geist Mono** (pairs with Geist), or **JetBrains Mono** (ligatures) | Matching geometry with the interface font | Tabular figures everywhere numbers are compared |

- **Scale:** 11 · 12 · 13 · 14 · 16 · 20 · 28 · 40 · 56. Titles get slightly negative letter-spacing; small spaced capitals for labels.
- **Text details** (Vercel's rules):
  - balanced line breaks for headings;
  - curly quotes;
  - the real `…` character;
  - non-breaking spaces in `⌘ K` and `10 MB`;
  - dates and numbers formatted for your locale (India).

---

## 3. Icons

- **Phosphor** is the recommended set. It has six weights (thin → bold → fill → duotone). That lets icons get **heavier when active** (regular → bold), a subtle premium cue the single-weight sets can't do.
- **Fallback:** Tabler, for any icon Phosphor lacks.
- **Our own marks are drawn in-house:** the Hive mark, the Master mark and the agent "cells".
- **Rules:**
  - icons sit on the same baseline as text;
  - icon-only buttons always have an accessible label;
  - icons are never the only way a status is shown.

---

## 4. Motion system

All values come from Emil Kowalski's standards and Vercel's rules, written as tokens.

**Easing tokens:**
- `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`: elements entering and leaving (the default).
- `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`: things moving on screen.
- `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`: drawers and sheets.
- Never ease-in for interface motion: it starts slow and feels laggy.

**Durations:**

| Thing | Duration |
|---|---|
| Button press | 100–160 ms; scale to 0.97 on press |
| Tooltip, small popover | 125–200 ms |
| Dropdown, select | 150–250 ms |
| Dialog, drawer | 200–500 ms |
| Toast | 400 ms |

Keep it under 300 ms unless it's a large surface.

**When *not* to animate:** this rule matters most.
- Things you do **100+ times a day**, or anything opened from the keyboard (⌘K, shortcuts, list navigation), get **no animation**. Raycast is the reference.
- Animate only to show cause and effect, or a state change.
- Delight is allowed only in rare moments: first run, a run shipped.

**Physical rules:**
- Things grow from about 0.95 scale and fade in, never from 0.
- Popovers grow **from their trigger**; dialogs from the centre.
- Every animation can be **interrupted** and redirected mid-way.
- Only animate transform and opacity, so it stays smooth at 60 fps.
- Never `transition: all`.
- Stagger groups by 30–80 ms, and never block clicks while they play.

**Reduced motion:** gentler, not off. Fades stay; movement goes.

**Page transitions:** the browser's View Transitions, used for a few meaningful moves only. For example, a run's title glides from the list into the run page.

---

## 5. Loading: the complete rulebook

From NN/g, SAP's AI guidelines and Vercel's rules, plus AI-specific states:

| Wait | Show |
|---|---|
| Any action | **Instant feedback** (the press state) within 100 ms |
| Under 1 s | **Nothing else.** A flashing spinner feels worse than none. |
| 1–2 s | A quiet inline spinner in the place being updated. Show it after 1 s and keep it **at least 500 ms**, so it never flickers. |
| 2–10 s, one area | Spinner **plus a status line in words** ("Loading pull requests…") |
| 2–10 s, whole page | **Skeleton** shaped exactly like the real content, so nothing jumps when it arrives. NN/g advises against "frame only" skeletons. |
| Over 10 s | **Progress with a measure:** percent, or **steps** ("Task 3 of 7"), plus an honest estimate ("about 2 minutes") and **Cancel** |
| Uploads, conversions | A progress bar, never a skeleton |

Hive-specific rules:

- **Buttons that start work** keep their label and add a spinner; they disable only once the request starts.
- **Optimistic updates** wherever possible: the change shows at once and rolls back (with a message and Undo) if the server refuses.
- **AI before the first word arrives:**
  - one status line with the **real** phase ("Reading 12 files…"), never invented phases;
  - a small Hive cell slowly filling, with the seconds so far.
- **AI streaming:**
  - the text itself becomes the progress indicator, so the spinner disappears on the first word;
  - a thin caret that fades;
  - **Stop** is always visible.
- **Reasoning ("thinking"):** collapsed by default, showing "Thought for 12 s"; it opens to the real text.
- **Agent runs:**
  - progress counts **tasks and steps**, never a fake percentage;
  - the Comb's cells fill as tasks finish;
  - the Rail lights its stations.
- **The signature loader:** a hex cell whose rim draws itself. It's only for waits of 1–10 s, and it becomes a still dot under reduced motion.

---

## 6. Component inventory (every part of the UI)

Each component has every state designed: default, hover, active, focus, disabled, loading, error, and empty where relevant. In Hive, every one sits on the textured surfaces from §1.

### Actions
- **Button.**
  - Variants: primary (amber solid, ink text; **one per view**), secondary (raised neutral), ghost, danger (red, used rarely).
  - Sizes 28 / 32 / 36 px; the minimum hit area is 24 px.
  - Press moves it down 1 px and changes the shadow, like a real key.
- **Hold-to-confirm button:** for merge, deploy and delete.
  - The rim fills over about 1.2 s; release early and it drains back quickly. Deciding is slow, the system's response is fast.
  - Screen readers announce "press and hold to confirm".
  - A keyboard alternative: hold Enter.
  - Backed by research: hold-to-confirm or Undo is better than "Are you sure?" pop-ups, which people learn to click through.
- **Icon button:** always has a tooltip and an accessible label.
- **Split button / menu button:** for "Open PR ▾ (as draft)".

### Inputs
- **Text field and textarea:**
  - the label is always visible, never a placeholder;
  - placeholders show an example and end in "…";
  - never block paste;
  - `autocomplete` and the right `type` and `inputmode`;
  - spellcheck off for codes and keys.
- **Validation:**
  - check a field when you leave it, not while you type;
  - the error goes right below the field, says how to fix it, and is linked for screen readers;
  - on submit, focus moves to the first error.
- **Secret field** (API keys): masked; shows only the last 4 characters after saving; never sent back; a copy button only at creation time.
- **Select, combobox, multi-select:** with search; the native select is styled for Windows.
- **Checkbox, radio, switch:** the label and the control share one big hit area.
- **Segmented control:** for 2–4 views. **Slider:** for budgets.
- **Composer** (chat and the Master):
  - grows with the text;
  - Enter sends and Shift+Enter adds a line (in long-text mode, ⌘+Enter sends);
  - shows attachments;
  - a voice button;
  - a model and account picker;
  - a token estimate.

### Showing status
These rules come straight from the research.
- **Status label:** a **dot or icon plus a word**, never colour alone.
  - One colour per meaning, everywhere: green done, amber working (the accent), blue waiting for you, red failed, grey idle.
  - Dots only for live or running states.
- **Tag:** neutral. For categories (language, model family, branch), never in status colours.
- **Count badge:** mono digits.
- **Key-cap (kbd):** small raised key shapes for shortcuts, hidden from screen readers.
- **Agent mark:** the hex cell with a model-family glyph; a thin travelling arc while working; a steady dot when done.

### Overlays
- **Tooltip:**
  - waits about 300 ms on hover; **instant on keyboard focus**;
  - **once one is open, the next ones appear instantly** with no animation (Rauno, Emil);
  - Escape closes it;
  - never holds anything you *need*.
- **Toggletip ("i" button):** for help you can click.
- **Popover and hover card:** for richer previews (an agent, a commit, a pull request); grows from its trigger.
- **Dropdown and context menu:** the chosen item blinks once before the menu closes (macOS style, from Rauno).
- **Dialog:** for important decisions only. Focus is trapped inside and returns afterwards; Escape closes; the page behind doesn't scroll.
- **Drawer:** side panels for details; can be swiped closed with momentum.
- **Command bar (⌘K):**
  - grouped into Actions, Pages, Recent and Ask the Master;
  - forgiving search ("setbil" finds "Settings · Billing"), with exact matches first;
  - recents shown when it's empty;
  - sub-pages: the first Escape goes back, the second closes;
  - verb labels ("Open settings");
  - **no animation** (keyboard UI).
- **Toast:**
  - stacked, each slightly smaller, expanding on hover;
  - swipe to dismiss by momentum;
  - 400 ms;
  - announced politely to screen readers;
  - carries **Undo** for reversible actions;
  - the same direction in and out.

### Feedback and messages
- **Inline alert, banner, callout:** with an icon and a word for the status.
- **Empty states, three kinds:**
  - **first time:** teaches, with one action;
  - **no results:** a positive line plus a "Clear filters" action;
  - **error:** what happened, why, and **what to do next**. Never a dead end.
  - Format: one headline, 1–2 sentences, one button, readable in 3 seconds; with an engraved illustration.
- **Error pages:** 404, offline, and "the server is waking up".

### Data
- **Table:**
  - compact rows, sticky header, tabular numbers right-aligned;
  - sort and filter in the address (URL), so they survive Back and can be linked;
  - "Clear all";
  - checkboxes with a bulk-action bar (selection survives page changes);
  - at most **2 icon actions per row**, the rest in a ⋯ menu;
  - full keyboard use: J/K to move, X to select;
  - long lists are virtualised (over 50 rows).
- **List row, card, tree** (files): truncate cleanly; long names show in full on hover.
- **Charts:** a colour-blind-safe series palette, thin bars, hairline grids, a tooltip that stays inside the chart.
- **Stats and the Fuel gauge:** big display-serif numbers with mono units.

### Code
- **Code block:** Shiki highlighting with a **custom "Graphite" and "Bone" syntax theme** generated from the same tokens; copy button, line numbers, wrap toggle.
- **Diff:** **Pierre "diffs"**, built on Shiki: split or stacked, word-level highlights, virtualised for big diffs, inline comments and accept/reject per change. This powers the Review Deck.
- **Terminal:** the same mono font and tokens; a key row for phones later.

### AI and agents
The vocabulary comes from AI Elements, re-designed in Hive's style.
- **Message:** your messages sit on a quiet raised surface, not a coloured bubble. Replies are plain text on the page.
- **Reasoning block:** collapsed by default, showing "Thought for N s".
- **Tool-call card:**
  - one state vocabulary: *Pending → Running → Waiting for you → Done / Denied / Failed*;
  - open while it runs, collapsed when finished.
- **Approval card:**
  - shows **the actual payload**: the command, the diff, the files, the cost. "An approval that hides the payload is theatre."
  - Approve, Deny or Edit.
  - Tiered, so you aren't asked about safe things: studies found people approve 93% of prompts, which means most asks are noise.
- **Plan / task list:** the Master's plan, with ticks as tasks finish.
- **Queue:** waiting work.
- **Checkpoint marker** in the stream.
- **Sources and citations** chips.
- **Artifact viewer:** code, documents, HTML.

### Navigation and layout
- **Shell:**
  - a slim icon rail on the left (labels on hover; **⌘B** collapses it);
  - a top bar with the current place and ⌘K;
  - the main canvas;
  - an optional right panel.
- **Breadcrumbs:** project › run › agent.
- **Tabs:** a moving underline (only on click, not on keyboard arrows). Tabs that don't fit go into "More", and the active tab always stays visible.
- **Shortcut sheet** on `?`.
- **Address (URL) holds the state:** tabs, filters, the open panel. Links are real links, so ⌘-click opens a new tab.

---

## 7. Interaction and accessibility rules (the checklist we test against)

These are condensed from Vercel's 88 rules and WCAG 2.2, and will be tested on every page.

- **Targets:** at least 24 × 24 px.
- **Focus:** `:focus-visible` rings, a 2 px solid ring in the accent's focus step with an offset. They're never hidden behind sticky headers. **Never** `outline: none` without a replacement.
- **Keyboard:** everything works by keyboard, following the WAI-ARIA patterns. A "Skip to content" link. Real heading levels.
- **Forms:** see §6. Warn before leaving unsaved changes. Password managers and 2FA work.
- **Destructive actions:** Undo, or hold-to-confirm.
- **Status:** never colour alone.
- **Content:** every page designed for empty, sparse, dense and error states, and for very long names.
- **Performance:**
  - saves and edits answer in under 500 ms;
  - long lists virtualised;
  - fonts preloaded;
  - no layout jumps;
  - checked with throttling and on Safari.
- **Theme plumbing:** `color-scheme` set on the page, and the browser bar colour matches the background.
- **Zoom is never disabled.**

---

## 8. Sound and haptics

- **Off by default**, with one switch in Settings and a volume control.
- **Only for moments that matter:**
  - hold-to-confirm completing (a soft mechanical "clunk");
  - a run finished or failed (two short, warm tones);
  - voice started and stopped.
- **Never on hover or on routine clicks.**
- **Made in code** with the Web Audio API (filtered-noise clicks, short envelopes), so there are no audio files to download and the sounds match the textures.

---

## 9. How Hive's signature features use the system

| Feature (from the plan) | Built from |
|---|---|
| The Comb (swarm view) | Agent marks, status vocabulary, the hex lattice, interruptible motion |
| The Score (plan timeline) | Table and timeline tokens, mono, drag with momentum |
| Work Order (signed) | Dialog, the engraved seal, hold-to-confirm |
| Review Deck | Pierre diffs, J/K keys, approval cards |
| The Rail (pipeline) | Stepper, status labels, loading rules |
| Fuel gauge | Display-serif numbers, the chart palette |
| Morning Brief | Display type, engraving on the masthead, empty states |
| Voice dock | Composer, live text, sounds |

---

## 10. Keeping it maintainable

1. **`tokens.json`** (W3C format) → generated CSS for Light and Dark, plus the syntax themes. Change the three inputs and everything follows.
2. **A living style guide page inside Hive** (`/design`): every token, every component in every state, in both themes. If a component isn't there, it doesn't exist.
3. **Automatic checks on every change:**
   - a contrast test (APCA and WCAG) for every token pair;
   - a lint rule against raw colours and `transition: all`;
   - accessibility tests (axe) on every page in both themes;
   - screenshots of every page at 1280, 1440 and 1680 px in Light and Dark, compared to catch accidental changes.
4. **One rule document** (this file) that every future change follows.

---

## 11. Decisions for you

1. **Display font:** Instrument Serif (condensed, elegant), or Fraunces (warmer, more weights)?
2. **Interface font:** Geist (precise, developer feel), or Inter (most neutral)?
3. **Texture strength:** subtle (barely noticed, felt), or visible (clearly textured, more character)? I recommend subtle on working pages and visible on sign-in, Home and empty states.
4. **Engraving motif:** guilloché waves, or contour lines (topographic), or both?
5. **Sounds:** in v1 (off by default), or later?
6. **Pictures first:** shall I make still images of the two themes (sign-in, Home, a run) for you to judge before anything else? Images only, no code.

---

## 12. Sources

Read in full:
- Vercel Web Interface Guidelines: https://vercel.com/design/guidelines · https://github.com/vercel-labs/web-interface-guidelines
- Emil Kowalski, animation standards: https://raw.githubusercontent.com/emilkowalski/skills/main/skills/review-animations/STANDARDS.md · "Great animations": https://emilkowal.ski/ui/great-animations · Building a toast: https://emilkowal.ski/ui/building-a-toast-component
- Rauno Freiberg, Invisible Details of Interaction Design: https://rauno.me/craft/interaction-design
- NN/g Skeleton Screens 101: https://www.nngroup.com/articles/skeleton-screens/ · Progress Indicators: https://www.nngroup.com/articles/progress-indicators/
- Radix Colors scale: https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale
- Geist colors and materials: https://vercel.com/geist/colors · https://vercel.com/geist/materials

From searches:
- Linear redesign and LCH themes: https://linear.app/blog/how-we-redesigned-the-linear-ui · https://linear.app/now/behind-the-latest-design-refresh · https://astro-thedjpetersen-com.pages.dev/thoughts/linear-theme
- Design Tokens 2025.10: https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/ · resolver: https://www.w3.org/community/reports/design-tokens/CG-FINAL-resolver-20251028/
- OKLCH and APCA: https://evilmartians.com/chronicles/exploring-the-oklch-ecosystem-and-its-tools · https://canonical.com/blog/generating-color-palettes-for-design-systems-inspired-by-apca
- Status badges: https://www.carbondesignsystem.com/patterns/status-indicator-pattern · https://design.va.gov/components/tag/tag-status/ · https://composedesign.ila.cegid.com/development/components/status-indicator
- Tables: https://primer-docs-preview.github.com/product/components/data-table/guidelines · https://design.visa.com/patterns/dynamic-table · https://developer.semrush.com/intergalactic/table-group/table-controls/table-controls
- Forms: https://www.nngroup.com/articles/errors-forms-design-guidelines/ · https://webaim.org/techniques/formvalidation/
- Tooltips: https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/tooltip · https://inclusive-components.design/tooltips-toggletips/
- Command menus: https://www.sap.com/design-system/btp/components/components/command-palette/usage · https://retool.com/blog/designing-the-command-palette
- Empty states: https://atlassian.design/content/designing-messages/empty-state · https://vercel.com/design/empty-state
- Undo, confirm, hold: https://www.nngroup.com/articles/confirmation-dialog/ · https://smashingmagazine.com/2024/09/how-manage-dangerous-actions-user-interfaces · https://baymard.com/blog/handling-accidental-taps-on-touch-devices · https://motion.dev/tutorials/js-hold-to-confirm
- AI loading and streaming: https://www.sap.com/design-system/btp/patterns/generative-ai/ai-busy-state/usage · AI Elements: https://ui.shadcn.com/docs/ai-elements · Human-in-the-loop: https://www.925studios.co/blog/human-in-the-loop-ux-design
- Grain and texture: https://frontendmasters.com/blog/grainy-gradients/ · https://tympanus.net/codrops/2026/01/04/efecto-building-real-time-ascii-and-dithering-effects-with-webgl-shaders · https://fireart.studio/blog/the-best-web-design-trends/
- Nothing's dot-matrix language: https://www.dezeen.com/2024/02/20/nothing-tech-smartphone-design-adam-bates-interview/
- Fonts: https://fontalternatives.com/blog/best-variable-fonts-product-ui-2026/ · https://fontsource.org/fonts/instrument-serif/about · https://draculatheme.com/blog/best-fonts-for-programming-2026
- Icons: https://dev.to/svgicons/lucide-vs-tabler-vs-phosphor-which-free-icon-set-fits-your-ui-4ocl
- Diffs: https://diffs.com/
- Sound: https://www.toptal.com/designers/ux/ux-sounds-guide · https://learn.microsoft.com/en-us/windows/win32/uxguide/vis-sound
- Web platform: https://developer.chrome.com/docs/web-platform/view-transitions · https://www.w3.org/TR/css-anchor-position-1
- Focus and targets: https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance · https://sarasoueidan.com/blog/focus-indicators/
