# Hive design system — the rules every screen follows

Status: **in force, final** (15 Dec 2026). This file overrides the visual parts of `UI-PREMIUM.md`, `UI-PREMIUM-V2.md`,
`UI-SYSTEM-RESEARCH.md` and §2 of `HIVE-V2-PLAN.md`. Every new page, feature or component follows it, so the product
keeps one look as it grows. **Nothing ships with a blocking problem from `pnpm ui:audit` (§10).** When something here
is unclear, copy the nearest existing screen; when two screens disagree, this file wins.

Contents: 0 Fixed decisions · 1 Research · 2 Tokens · 3 Type · 4 Components · 5 Layouts · 6 Bees and motion ·
7 Writing · 8 Engineering rules · 9 How to build a new screen · 10 The audit · 11 Review checklist · 12 Sources

---

## 0. What stays fixed (the owner's decisions)

- The Hive "H" hex logo (`Mark`) and its honey colour. Never redraw or recolour it.
- Geist and Geist Mono. No new fonts.
- **Dark theme is the default**; the light theme stays and must look as finished as the dark one.
- Honey is the only accent. Teal, sage, copper and red mean something (live, done, warning, error) and are used for
  nothing else.
- Bees are **realistic honeybees** (`BeeShape` in `apps/web/src/ui/Bees.tsx`, gradients in `BeeDefs`), never cartoon
  bees. No faces, no smiles, no bee puns in copy.
- Premium means *engineered*, not decorated: every pixel aligned, every state designed, every control reachable by
  keyboard and thumb, every number honest.

## 1. What we learned from the best

**Product sites studied (screenshots + teardown):** Linear, Stripe, Apple, Vercel, Resend, Raycast, Attio, Supabase,
Clerk, Superhuman, Arc, Framer, Luma, Cursor, Anthropic, Family, PlanetScale, Warp, PostHog, Dub, Cal.com, Mintlify,
Tailwind CSS, Neon, tldraw, Zed, Railway, rauno.me.

**Guides, systems and open-source repos studied:** Vercel Web Interface Guidelines
(`vercel-labs/web-interface-guidelines`), Rauno Freiberg's interface guidelines (`raunofreiberg/interfaces`), Emil
Kowalski on animation (`emilkowal.ski`, `sonner`), Vercel Geist (materials, type), Radix Colors (12-step scales),
shadcn/ui (semantic tokens), Open Props (easings), IBM Carbon (productive vs expressive motion), GitHub Primer
(accessibility), GOV.UK Design System (errors and forms), Apple HIG, Material 3, Nielsen's 10 heuristics, Laws of UX,
Refactoring UI, Linear's redesign write-up, Stripe on accessible colour, `awesome-design-systems`, plus galleries
21st.dev, Magic UI, Aceternity, React Bits, Motion, v0, Mobbin, Godly, SaaS Landing Page.

What every premium product shares, and what Hive does:

1. **Restraint.** Near-black canvas, one accent, generous space. Decoration is rare, so it is noticed.
2. **Two-tone headlines.** The point in bright text, the rest muted (`<h2>Point. <span>Supporting clause.</span></h2>`).
3. **Hairlines, not boxes.** 1 px lines at 6–12 % white. Logo rows and feature grids sit in ruled grids.
4. **Quiet micro-labels** (a short sans label in `--text-3`, sentence case) above headings orient the reader. Mono is only for code, keys and IDs.
5. **Materials by elevation:** card → raised → menu → modal. Lowest elevation that reads. Shadows are layered
   (ambient + direct) and paired with a semi-transparent hairline for crisp edges.
6. **Glass only for navigation** that floats over content (front-page pill, app top bar). Everything else is solid.
7. **Real product, not illustrations,** on the front page.
8. **Motion with a reason** (cause and effect, or deliberate delight), fast (< 300 ms for interactions), ease-out,
   interruptible, and off under reduced motion.
9. **Engineering you feel but don't see:** tabular numbers, 16 px phone inputs, 40 px+ touch targets, focus rings,
   no layout shift, accurate tab titles, `…` not `...`, every state designed. (§8 lists them all.)
10. **Laws of UX:** few choices per view (Hick), group with space (proximity, common region), big main targets
    (Fitts), familiar patterns (Jakob), visible progress toward a goal (goal-gradient: comb cells, the setup bar).

## 2. Tokens

Source of truth: `packages/tokens/tokens.json` → `node build.mjs` → `dist/tokens.css` (`--check` validates). Use
variables, never raw colours, except inside the bee drawing. Change a value only in `tokens.json`, and re-run the
audit: contrast is measured.

| Role | Variable | Notes |
|---|---|---|
| Page / panel / raised / sunken | `--canvas` `--panel` `--raised` `--sunken` | Radix steps 1–3 equivalents |
| Hover / pressed fill | `--hover` `--active` | steps 4–5 |
| Hairlines | `--line` (dividers, cards) · `--line-2` (control borders) | steps 6–7 |
| Text | `--text` primary · `--text-2` secondary · `--text-3` labels and hints | `--text-3` passes 4.5 : 1 on every surface in both themes |
| Accent | `--honey` fills · `--honey-text` honey-coloured *text* · `--honey-soft` tints · `--honey-line` accent borders | never put `--honey` text on light backgrounds; use `--honey-text` |
| Meaning | `--teal` live · `--sage` done · `--copper` warning · `--red` error | always with a word or icon too, never colour alone |
| Motion | `--ease` `--ease-in-out` · `--dur-fast/base/slow` | |
| Radius | `--r-sm` 6 · `--r-md` 8 · `--r-lg` 12 · `--r-xl` 16 | nested radii: child ≤ parent |

Spacing is a 4 px grid: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 104. Page gutter 32 px desktop, 16 px phone. Gap between
cards 16 px in the app; 96–120 px between front-page sections.

## 3. Type

**The scale (px): 11 · 12 · 13 · 14 · 15 · 16 · 18 · 24 · 26 · 28 · 30 · 34 · 38 · 40+ (display).** Nothing else. The audit warns on
any size off this list and fails on anything under 11.

| Use | Style |
|---|---|
| Front page hero | `clamp(40px, 6vw, 72px)`, 660, −0.045em, two-tone |
| Front page section | 30–48 px, 630, −0.045em, two-tone (second half in `--text-3`) |
| App page title (h1, one per page) | 30 px, 620, −0.038em, sans group label above via `--eyebrow` |
| Card / section title | 14 px, 600 |
| Lede | 16 px / 24, `--text-2` |
| Body | 14 px / 20 |
| Secondary, hints, meta | 13 px or 12 px, `--text-3` |
| Labels, table heads, eyebrows | 12–13 px sans, weight 520, `--text-3`, sentence case (no capitals, no mono) |
| Numbers | `tabular-nums` everywhere numbers line up or change |

Weights: 400 body, 500–560 emphasis, 600–660 headings. Never below 400; never change weight on hover (layout shift).
Headings use `text-wrap: balance`, paragraphs `text-wrap: pretty`.

## 4. Components (one way to do each thing)

- **Buttons.** `primary` = ink (cream on dark, near-black on light) with a top highlight and a light sweep on hover.
  `ghost` = hairline. `quiet` = text only. `danger` modifier for destructive. `honey` = rare, the one action Hive wants
  now. Heights 30 (sm 26, lg 40); **40 minimum on touch screens** (automatic). Loading: keep the label, add `Spinner`.
  Destructive actions confirm or offer undo; the most serious use `HoldButton`.
- **Inputs.** Sunken fill, `--line-2` hairline, honey focus ring. Label above (`Field`), hint below in `--text-3`,
  error next to the field. 16 px and 44 px tall on touch screens (automatic). Correct `type`, `inputmode`,
  `autocomplete`; `spellCheck={false}` for codes, usernames, paths. Placeholders are examples ending in `…`.
- **Selects.** Native `select.input` (accessible, fast); background and colour set explicitly.
- **Cards.** `.card` (+ `.pad`): panel fill, hairline, top highlight, cursor light. Hover only brightens the hairline.
- **Tables.** `.tbl`: no header fill, quiet sans heads, hairline rows, row hover. Empty header cells get
  `<span className="sr-only">Actions</span>`. On phones rows become stacked blocks (`.runs-tbl` pattern).
- **Lists of things you open** (runs, notes): the whole row is the link — put the `Link` on the title and add the
  `row-links` class to the list; a stretched `::after` covers the row. Secondary buttons in the row stay clickable.
- **Tabs** (`.tabs`): text tabs, 2 px honey underline. **Segmented** (`.seg`) for 2–3 views of the same data.
- **Status.** `St` dot + a word. Running work shows `BusyBees`; run progress shows `HexSteps`; a run's page shows the
  `.run-track`.
- **Empty states.** `.empty-ring` card: `RestingBee`, a bold line, one sentence, one action. No dead ends.
- **Loading.** `HexLoad` renders skeleton rows shaped like the coming content, with a screen-reader label. No spinners
  for page loads.
- **Toasts** (`useToast`): raised glass, polite live region; success toasts get one bee flight.
- **Dialogs** (`Dialog`): native `<dialog>`, r16, blurred backdrop, rises 8 px, focus trapped and returned.
- **Palette** (⌘K / Ctrl K): honey-edged selection, key hints in the footer.
- **Logo tiles** (`.logo-tile`): minted coin look, sans initials, honey on hover.
- **Times:** always `<When ms={…} />` (kit.tsx), never a bare `ago()` in JSX: it renders a `<time>` that shows
  "5 min ago" and the exact date and time on hover. `ago()` only inside strings.
- **Breadcrumb:** `host / section / item`. A detail page names its item with `useCrumb(title)` (`ui/crumb.ts`); the
  same name becomes the tab title. Settings sections and "New …" pages are named by `Shell.tsx` automatically.
- **Keyboard:** ⌘K / Ctrl K or `/` opens the palette, `?` the shortcuts sheet, `C` a new Work Order, `G` then a
  letter goes to a section (list in `GO`, `Shell.tsx`). A new top-level page gets a `GO` letter. Shortcuts never fire
  while typing or in a dialog.
- **Not found:** unknown addresses show `NotFound` (404 eyebrow, plain sentence, Go home / Runs), never a silent
  redirect. Crashes show `Failure` with Try again and Go home.

## 5. Layouts

- **App frame:** side menu (groups with quiet sans labels; exactly one item lit) · glass top bar with breadcrumb · page.
  The menu folds into a 64 px icon rail (button by the logo, or `[`; saved in `hive-rail`). In the rail the current
  page sits on a lit honey hex, counts become small badges, and hovering (or focusing) peeks the full menu over the
  page after 180 ms. Every label stays in the DOM (`.nl`), so links keep their names. Phones keep the drawer.
- **Page header** (`.page-h`): eyebrow (group name, or a back link styled as eyebrow `p.back`) → h1 → lede; actions
  on the right. One h1 per page.
- **Lists:** header → filters (if any) → card(s) with a table or `.rows`.
- **Settings:** one page with a sticky section menu on the left (`.set-layout`, `.set-nav`) for your own settings.
- **Admin panel (`/admin`): one column, no second menu.** Header → live status strip (`.adm-status`, each tile jumps
  to its section) → sticky bar with "Find a setting" (`/`) and section pills that follow the scroll → stacked
  sections (`.adm-sec`: honey icon tile, h2, one line) whose bodies mount as they come near. Deep links are
  `/admin#people`; the old `/settings/<tab>` admin addresses redirect there.
- **Teams:** cards with the team's monogram on a honey hex (`.tm-mono`), a dashed "New team" card; a team's page is a
  hero → 4-stat strip → people list + side column (invite, Google domain, leave or delete).
- **Sign-in:** `AuthLayout` = `HoneyStrap` art (a diagonal strap of glossy honey; bees top up half-full cells that
  stay full; one bee follows the pointer; a slow light sweep) + the form on a hairline card with a lit top edge.
  Phones show the strap as a 168 px banner.
- **Detail pages** (run, Work Order): header → `.run-track` (runs) → `.run-layout`: main column + 300 px sticky rail
  (`.run-rail`) with `Details` (`.rail-kv`) and the timeline / signature. Under 1100 px the rail drops below.
- **Create and edit forms:** numbered cards on the left (`.step-n`) + sticky summary on the right (`.form-layout`,
  `.form-aside`) with what will happen and the one primary button, full width.
- **Home:** Today banner (date, greeting, living comb, 4 stats that count up) → setup checklist → Scout → lists.
- **Front page:** floating pill nav → hero (two-tone, real product) → numbered sections with ruled grids → closing
  comb → footer (brand line + Product / Account / Open source columns + base line). Content sits in `<main>`.

## 6. Bees and motion

- **Living comb** (`LiveHive`): bees fly curved paths, bank into turns, land and fill cells, follow the mouse gently.
  Only on the front page hero, the sign-in art, Home's Today banner and the closing section.
- **Working bees** (`BusyBees`) only where something is actually running. **RestingBee** only in empty states.
- **Durations:** interactions 120–200 ms; enters 220–420 ms; page enter 320 ms rise of 6 px; front-page section reveal
  700 ms once; wingbeat 45 ms. Ease-out for enters (`--ease`), never linear.
- **What moves:** only `transform` and `opacity` (plus the one-off track fill). Never `transition: all`.
- **Light:** cards carry a soft honey light under a mouse pointer (`main.tsx` sets `--mx/--my`); none on touch.
- **Lists** ease in a row at a time (≤ 210 ms total). The run track fills once; the current stage breathes. Dialogs
  rise 8 px. Buttons press to 0.985. Home numbers count up once.
- **Frequent actions don't animate** (typing, row hover, tab switch, menus opening).
- **Theme switches** never animate (`theme.ts` adds `.theme-switching` for one frame).
- **Reduced motion:** every animation above stops; final states show.

### Premium pass (Dec 2026)
- **Lit comb** (`HoneyLight`): faint bevelled cells, edges lit in honey near a centre, never solid bright honey.
  With `fly`, real bees fly curved paths, land and fill a cell with a soft glow that fades back in ~9 s, so the comb
  never gets brighter over time. Used on the front page and the Build hero (the sign-in art is `HoneyStrap`). `LiveHive` is gone.
- **RestingBee** (empty states): a bee flies in once, fills the six cells one by one and settles in the middle.
- **Once, not loops:** bars fill on load (`bar-in`), active tabs settle (`tab-in`), cells light up from the centre.
  No animation repeats forever except the loader (a hex filling) and `BusyBees` on things that are really running.
- **Curves:** `--ease` is `cubic-bezier(.23, 1, .32, 1)`, `--ease-in-out` is `cubic-bezier(.77, 0, .175, 1)`.
  Press is `scale(.97)`. See `research/premium-ui.md`.
- The background lattice is faint (`lattice-opacity` .035 dark, .045 light).

## 7. Writing

- Plain words, short sentences, second person, active voice. No jargon the owner wouldn't use. No puns.
- Buttons say what they do ("Save Work Order", not "Continue"). Errors say how to fix it.
- Numbers are real or marked `~`. Numerals for counts ("3 runs"). A space between number and unit ("90 min").
- `…` (one character) for "Loading…", "Saving…" and placeholders; curly quotes “ ” and apostrophes ’.
- Tab titles: `Page · Hive` (set in `Shell.tsx`; public pages set their own).

## 8. Engineering rules (checked by the audit where it can)

**Access**
1. Every control works with a keyboard; focus is always visible (honey ring, `:focus-visible`).
2. Every icon-only control has an `aria-label`; decoration is `aria-hidden`.
3. Contrast: body text ≥ 4.5 : 1, large text ≥ 3 : 1, in both themes (axe checks this).
4. Status is never colour alone: a word or icon goes with it.
5. Live updates (toasts, inline results) are announced politely.
6. Landmarks: one `<main>` per page, one `h1`, headings in order.

**Touch and input**
7. Hit targets ≥ 24 px on desktop, ≥ 40 px on touch (44 for fields). Small text links get padding, not bigger text.
8. Inputs are 16 px on touch screens (no iOS zoom). Never block paste or zoom.
9. `touch-action: manipulation` and no grey tap flash on controls (global rule).
10. No dead zones: if part of a row looks clickable, all of it is.

**Errors and requests**
11a. A page makes no request that is expected to fail: no `/api/…/none`, no 401 probes when signed out (public
     loaders read `signedIn` from `/api/setup`), no 4xx for normal states such as "nothing pushed yet". `useLoad(null)`
     means "nothing to load yet". The crawl below must report no console errors and no failed requests.

**Layout**
11. Nothing scrolls sideways at 390 px. Long names, branches and ids wrap or truncate with a `title`.
12. Skeletons match the final layout; nothing jumps when data arrives.
13. Optical alignment beats geometry: nudge 1 px when it looks off.
14. Nested radii: inner ≤ outer.

**Platform polish (global, already on)**
15. `color-scheme` follows the theme; `theme-color` meta follows the theme; `::selection` is honey.
16. `overscroll-behavior: none` on desktop, `contain` in dialogs; `-webkit-text-size-adjust: 100%`.
17. `scroll-margin-top` on anchored sections; `text-wrap: balance` on headings.

## 9. How to build a new screen (step by step)

1. **Find the pattern** in §5 (list, detail, form, settings section, empty state). Copy the nearest existing page.
2. **Register it:** route in `main.tsx`, title and group in `Shell.tsx` (`TITLES`, `GROUPS`), and add it to the
   `APP` list in `apps/web/scripts/ui-audit.mjs`.
3. **Header:** `<div className="page-h"><div><h1>…</h1><p className="lede">…</p></div>{actions}</div>`.
4. **Body:** `.card`/`.card.pad` sections with `.sec-h` (h2 + optional right-side note or link). Tables use `.tbl`.
5. **States:** loading (`HexLoad`), empty (`.empty-ring` + `RestingBee`), error (`Banner kind="warn"` with how to fix),
   and the full state. Design all four before you call it done.
6. **Only tokens and existing classes.** A new class gets a short comment and goes in the right section of
   `app.css`. No inline colours; inline styles only for one-off layout numbers.
7. **Check it:** build, look at it in dark, light and at 390 px, then run the audit (§10) until it shows 0 blocking.

## 10. The audit

```bash
cd hive/apps/web && npx vite build   # then start the server against this build
HIVE_URL=http://localhost:4100 HIVE_USER=<owner> HIVE_PASS=<password> pnpm ui:audit
```

`scripts/ui-audit.mjs` opens every page (public and signed-in) at desktop and iPhone size, in dark and light (116 page
views), and checks: axe-core WCAG 2.2 AA (contrast, names, landmarks, tables), hit targets, 16 px phone inputs,
sideways scroll, text under 11 px, sizes off the type scale, `...` and straight quotes, text spilling out of boxes,
icon buttons without names, one h1, tab titles, and JavaScript errors. Exit code 1 on any blocking problem.
`--only=runs,settings` limits pages; `--json=out.json` saves everything. Set `PLAYWRIGHT=/path/to/playwright` if
Playwright lives elsewhere.

Last full run (15 Dec 2026): **0 blocking, 0 warnings** across 120 page views (30 pages incl. the 404), against the sample Hive from `apps/bridge/scripts/demo-seed.ts` (real runs, keys and ledger), which finds more than an empty Hive. Keep it there.

Also open every page once with the browser console and network panel open (or a Playwright crawl that listens to
`pageerror`, `console` errors and responses ≥ 400): a premium page logs nothing red.

## 11. Review checklist before shipping any UI change

1. Audit: 0 blocking (and no new warnings); no console errors or failed requests on the pages you touched.
2. Looked at it in dark and light, desktop and 390 px phone.
3. All four states designed (loading, empty, error, full).
4. Reduced motion shows final states.
5. Only tokens; honey used for one thing per view; status has words.
6. Type from the §3 scale; a quiet sans label where a group or section starts.
7. Copy follows §7.
8. Bees only where §6 allows, and realistic.

## 12. Sources

- Vercel Web Interface Guidelines — github.com/vercel-labs/web-interface-guidelines
- Rauno Freiberg, Web Interface Guidelines — github.com/raunofreiberg/interfaces
- Emil Kowalski, Great animations — emilkowal.ski/ui/great-animations
- Radix Colors, Understanding the scale — radix-ui.com/colors
- shadcn/ui theming — ui.shadcn.com/docs/theming
- IBM Carbon, Motion — carbondesignsystem.com/elements/motion
- GOV.UK Design System, Error summary — design-system.service.gov.uk
- GitHub Primer, Accessibility — primer.style/accessibility
- Nielsen Norman Group, 10 heuristics — nngroup.com
- Linear, How we redesigned the Linear UI — linear.app/now
- Open Props easings — github.com/argyleink/open-props
- awesome-design-systems — github.com/alexpate/awesome-design-systems
- Apple HIG, Material 3, Laws of UX, Refactoring UI, Vercel Geist
