# Hive design system — the rules every screen follows

Status: **in force** (15 Dec 2026). This file overrides the visual parts of `UI-PREMIUM.md`, `UI-PREMIUM-V2.md`,
`UI-SYSTEM-RESEARCH.md` and §2 of `HIVE-V2-PLAN.md`. Every new page, feature or component must follow it, so the
product keeps one look as it grows. When something here is unclear, copy the nearest existing screen.

## 0. What stays fixed (the owner's decisions)

- The Hive "H" hex logo (`Mark`) and its honey colour. Never redraw or recolour it.
- Geist and Geist Mono. No new fonts.
- **Dark theme is the default**; the light theme stays and must look as finished as the dark one.
- Honey is the only accent. Teal, sage, copper and red are for meaning (live, done, warning, error) only.
- Bees are **realistic honeybees** (`BeeShape` in `apps/web/src/ui/Bees.tsx`, gradients in `BeeDefs`), never cartoon bees.
  No faces, no smiles, no bee puns in copy.

## 1. What we learned from the best (research, 15 Dec 2026)

Product sites studied: Linear, Stripe, Apple, Vercel, Resend, Raycast, Attio, Supabase, Clerk, Superhuman, Arc, Framer,
Luma, Cursor, Anthropic, Family. UI libraries, galleries and guides studied: Vercel Geist (materials, typography),
Apple HIG (motion), Laws of UX, Material 3, Refactoring UI, shadcn/ui, Radix Themes, 21st.dev, Magic UI, Aceternity,
React Bits, Motion, v0, Mobbin, Godly, SaaS Landing Page, Awwwards.

What all the premium ones share, and what we copy:

1. **Restraint.** Near-black canvas, one accent, generous space. Decoration is rare and therefore noticed.
2. **Two-tone headlines.** The point in bright text, the rest of the sentence in muted text
   (`<h2>Point. <span>Supporting clause.</span></h2>`).
3. **Hairlines, not boxes.** 1 px lines at 6–12% white separate things. Logo rows and feature grids sit in ruled grids.
4. **Mono micro-labels.** Small uppercase mono labels (`01 · A RUN`, `WORK`) above headings orient the reader.
5. **Materials by elevation** (Geist): base card r12 → raised → menu r12 → modal r16. Use the lowest elevation that
   reads; never stack two shadows on one element.
6. **Floating glass only for navigation** that sits over content (front-page pill nav, app top bar). Everything else is solid.
7. **Real product on the front page.** Show the actual run UI, not illustrations of it.
8. **Motion with purpose** (Apple HIG, Doherty threshold <400 ms): brief, precise, follows cause and effect, optional.
   Frequent interactions get almost no motion. Everything stops under `prefers-reduced-motion`.
9. **Laws of UX we apply:** few choices per view (Hick), group with space and common regions (proximity, common region),
   big targets for main actions (Fitts), familiar patterns (Jakob), progress that shows the goal getting closer
   (goal-gradient: the comb progress cells, the Get-Hive-working bar).

## 2. Tokens

Source of truth: `packages/tokens/tokens.json` → `dist/tokens.css`. Use variables, never raw colours, except inside the
bee drawing.

| Role | Variable |
|---|---|
| Page / panel / raised / sunken | `--canvas` `--panel` `--raised` `--sunken` |
| Hairlines | `--line` (dividers) `--line-2` (control borders) |
| Text | `--text` (primary) `--text-2` (secondary) `--text-3` (labels, hints) |
| Accent | `--honey` (fills) `--honey-text` (text on dark/light) `--honey-soft` (tints) `--honey-line` (accent borders) |
| Meaning | `--teal` live · `--sage` done · `--copper` warning · `--red` error |

Radius: 6 (controls) · 8 (inputs, small cards) · 12 (cards, menus) · 16 (modals, hero cards).
Spacing: 4 px grid. Page gutter 32 px desktop, 16 px phone. Section gap 16 px in the app, 96–120 px on the front page.

## 3. Type

| Use | Style |
|---|---|
| Front page hero | 64–72 px, weight 660, tracking −0.045em, two-tone |
| Front page section | 34–40 px, 640, −0.035em, two-tone, mono label above |
| App page title | 28 px, 640, −0.032em, mono group label above (`WORK`, `YOUR AI`…) |
| Card / section title | 14 px, 600 |
| Body | 13.5–14 px, `--text-2` for descriptions |
| Labels, table heads | 11 px mono uppercase, +0.06em, `--text-3` |
| Numbers | `font-variant-numeric: tabular-nums` |

## 4. Components (one way to do each thing)

- **Buttons.** `primary` = ink (cream on dark, near-black on light) with a top highlight. `ghost` = hairline.
  `quiet` = text only. `honey` = rare, for the one action Hive wants you to take now. Height 30 (sm 26, lg 40).
- **Inputs.** Sunken fill, hairline, honey focus ring (3 px soft). Labels above, hints below in `--text-3`.
- **Cards.** Panel fill, `--line` hairline, faint top highlight. Hover only lifts the hairline, never moves the card.
- **Tables.** No header fill; mono uppercase heads; rows divided by hairlines; row hover `--hover`.
  On phones, rows become stacked blocks (see `.runs-tbl`).
- **Tabs.** Text tabs with a 2 px honey underline on the active one.
- **Status.** `St` dots; running work shows `BusyBees`; run progress shows `HexSteps` (comb cells).
- **Empty states.** `RestingBee` + one sentence + one action.
- **Toasts.** Raised material; success toasts get a bee flying across once.

### Page layouts (pass 2)

- **Settings and Admin.** One page with a sticky section menu on the left (`.set-layout`, `.set-nav`),
  grouped under mono labels "You" and "Admin". On phones it becomes a scrolling row of chips.
- **Detail pages** (a run, and later a Work Order or project). Header → full-width stage track (`.run-track`)
  → main column with the work, plus a 300 px sticky rail on the right (`.run-rail`) with a `Details` list
  (`.rail-kv`) and the timeline. Under 1100 px the rail drops below the main column.
- **Create and edit forms.** Fields on the left in numbered cards (`.step-n`), and a sticky summary on the
  right (`.form-layout`, `.form-aside`) holding what will happen and the one primary button, full width.
- **Lists of runs** anywhere use the same row: title, `HexSteps` + stage, state with `BusyBees`/`St`, age.
- **The side menu** highlights exactly one item: Admin pages light "Admin panel", not "Settings".

## 5. Bees and motion

- Living comb (`LiveHive`): bees fly curved paths, bank into turns, land and fill cells, follow the mouse gently.
  Use on the front page hero, the sign-in art, Home's Today banner and the closing section. Nowhere else.
- Working bees (`BusyBees`) only where something is actually running.
- Page enter: 320 ms rise of 6 px. Section reveal on the front page: once, 700 ms. Wingbeat: 45 ms.
- Never animate layout on frequent actions (typing, row hover, tab switch).

### Motion and light (pass 4)

- Cards carry a soft honey light that follows a mouse pointer (`main.tsx` sets `--mx/--my`); none on touch.
- Lists ease in a row at a time (≤ 210 ms total stagger). The run track fills once on arrival; the current
  stage breathes. Dialogs rise 8 px. Primary buttons catch a light sweep on hover and press in slightly.
- Numbers on Home count up once (`CountUp`). The front page hero light breathes slowly (9 s).
- Everything above stops under `prefers-reduced-motion`.

## 6. Writing

Plain words, short sentences, no jargon the owner wouldn't use, no puns. Numbers are real or marked `~`.

## 7. Checklist before shipping any UI change

1. Dark and light both checked with a screenshot.
2. Phone width (390 px) checked.
3. Reduced motion shows final states.
4. Only tokens used; honey used for one thing per view.
5. Type sizes from §3; mono labels where a group or section starts.
