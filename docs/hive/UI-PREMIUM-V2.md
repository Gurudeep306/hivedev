# Hive UI — premium rethink v2 (every part)

Status: **part of the final plan** (with [FINAL-PLAN.md](FINAL-PLAN.md), whose §11 adds final fixes UF1–UF10). Nothing is built.
Date: 14 Dec 2026.
This file **overrides** the visual parts of `UI-SYSTEM-RESEARCH.md`, `MASTER-PLAN.md` §10 and the UI tables in `PLAN-REVIEW-2.md`. Everything here is free to build: open-licence fonts and icons, textures generated in code, sounds made in code.

---

## 1. What "premium" means for Hive (the rules)

Premium is not decoration. It is **restraint, precision, speed and a few unforgettable moments.**

1. **90 / 10 rule.** 90% of the interface is quiet, precise and dense. 10% is signature moments (§9), where Hive shows its character. Decoration never sits on everyday paths.
2. **Ink, not colour.** Primary actions are **ink**: near-black on light, cream on dark. Colour is reserved for meaning. This is how the most expensive-feeling products work.
3. **One light source.** Everything is lit from the top. Highlights are on top edges and shadows below. Nothing contradicts it.
4. **Real materials, no glass.** Paper, graphite, engraving and machined metal. No blur, no translucency, no gradient blobs.
5. **Typography carries the design.** A strict type scale, optical tracking, tabular numbers and small caps for labels.
6. **Every pixel aligned.** A 4 px grid, hairlines on high-density screens, icons aligned to cap height.
7. **Instant.** Response under 100 ms, no layout shift, skeletons that match the final layout. Speed is the most premium feature.
8. **Honest motion.** Motion shows cause and effect, and is short, with exits faster than entrances.

---

## 2. Materials and light (the "Engraved v2" system)

### 2.1 Elevation

The same in both themes:

| Level | Used for | Light theme | Dark theme |
|---|---|---|---|
| **e0 Page** | app background | bone paper + fibre grain (2–3%) | graphite + fine grain (2%) |
| **e1 Card** | panels, cards, list containers | lighter paper, hairline border, 1 px inner top highlight | +1 step lighter graphite, hairline border, 1 px top highlight at 4% white |
| **e1-sunken** | inputs, code wells, meters | darker paper, 1 px inner top shadow | −1 step, 1 px inner top shadow |
| **e2 Raised** | menus, popovers, tooltips | card + 2-layer shadow (tight 1 px + soft 12 px, warm-tinted) | card + 2-layer shadow (black, higher opacity) + top highlight |
| **e3 Modal** | dialogs, palette, sheets | e2 + larger soft shadow; **solid** scrim (ink at 40%), no blur | same, scrim at 60% |
| **Pressed** | buttons and keys while pressed | moves down 1 px; the shadow collapses into a 1 px inner shadow | same |

### 2.2 Edges and corners
- **Hairlines:** 1 px on standard screens; **0.5 px** on screens at 2× and above (`@media (resolution >= 2dppx)`). Border colour is a token, never a raw value.
- **Corners:** radius tokens 6 (controls), 10 (cards), 14 (dialogs), with **`corner-shape: squircle`** where supported (Chrome/Edge 139+). Other browsers fall back to normal rounded corners, with no extra code needed.
- **Engraved rules:** section dividers are a 1 px line with a 1 px highlight under it, which reads as cut into the surface.

### 2.3 Texture (generated in code, free)
- **Grain:** generated once at start-up into a small 128 px tile (canvas → image), then tiled. This is cheap, unlike live SVG noise, which is slow to repaint on scroll.
- **Guilloché:** generated as SVG line patterns, used only on:
  - the sign-in page;
  - Work Order borders;
  - receipts;
  - project seals;
  - empty states.

  Lines snap to device pixels to avoid moiré, and are thicker on 1× screens.
- **Hex lattice:** a near-invisible hexagon pattern (1.5%) in the e0 page texture only. It is Hive's signature.
- **Off** for high contrast, forced colours, print and the "Reduce texture" setting.
- **Never under text smaller than 14 px.**

### 2.4 Colour (OKLCH, generated, wide-gamut ready)

Defined in OKLCH. On wide-gamut (P3) screens the accent colours are slightly richer; sRGB is the fallback. Gradients (rare) are dithered to avoid banding.

| Token role | Light theme | Dark theme | Use |
|---|---|---|---|
| page | oklch(0.965 0.012 85) | oklch(0.175 0.008 70) | e0 |
| card | oklch(0.985 0.008 85) | oklch(0.205 0.008 70) | e1 |
| sunken | oklch(0.935 0.012 85) | oklch(0.155 0.008 70) | wells |
| ink | oklch(0.22 0.01 70) | oklch(0.94 0.012 85) | text, **primary buttons** |
| ink-muted | oklch(0.48 0.01 70) | oklch(0.72 0.01 85) | secondary text (APCA ≥ Lc 60) |
| hairline | oklch(0.86 0.01 85) | oklch(0.30 0.008 70) | borders |
| **honey** | oklch(0.70 0.15 78) | oklch(0.80 0.15 82) | brand and **"needs you"** only; dark text on honey fills |
| **teal** | oklch(0.58 0.10 200) | oklch(0.76 0.10 200) | **live / running** |
| **vermilion** | oklch(0.57 0.19 30) | oklch(0.68 0.18 30) | danger, failed |
| **sage** | oklch(0.56 0.10 150) | oklch(0.74 0.10 150) | success |
| **copper** | oklch(0.60 0.12 55) | oklch(0.72 0.12 55) | warning |

Status always uses **shape + word + colour**:

| Status | Shape | Colour |
|---|---|---|
| needs you | ◆ | honey |
| live | ◐ | teal (slow rotation, off with reduced motion) |
| success | ● | sage |
| warning | ▲ | copper |
| failed | ■ | vermilion |
| idle | ○ | ink-muted |

These are checked with deuteranopia, protanopia and tritanopia simulation in screenshot tests.

- **Fixed error (U1):** v3 had honey (brand), amber-orange (attention) and an amber-like warning. Those three were too close to tell apart. Now honey means only brand and "needs you", warning moved to copper (a different hue, lightness and shape), and primary buttons are ink.
- **Selection** is honey at 28%. The **caret** is honey.
- **Links:** ink with an underline (1 px, offset 3 px); the underline turns honey on hover.

### 2.5 Light and dark switching
- The order of preference: **your choice** > system setting > optional "follow daylight".
- An inline script sets the theme before first paint (no flash).
- The switch is a **0-ms swap** (no fade): fades between themes look cheap and cost performance.

---

## 3. Typography

| Role | Font | Size / line | Tracking | Notes |
|---|---|---|---|---|
| Display XL | Instrument Serif (or Fraunces, D17) | 48 / 52 | −0.02em | sign-in, Morning edition masthead |
| Display | same | 34 / 40 | −0.015em | page titles, Work Order title, receipt total |
| Title | Geist 600 | 20 / 28 | −0.012em | section titles, dialog titles |
| Heading | Geist 600 | 16 / 24 | −0.01em | card titles |
| Body | Geist 400 | 14 / 20 | −0.006em | the base size of the app |
| Small | Geist 400 | 13 / 18 | 0 | secondary text, table cells |
| Label | Geist 500, **all small caps** | 12 / 16 | +0.06em | field labels, table headers, section kickers |
| Mono | Geist Mono 400 | 13 / 20 | 0 | code, ids, branches, hashes **only** |
| Devanagari | Noto Sans / Noto Serif Devanagari | matched with `size-adjust` | — | loaded only when used (`unicode-range`) |

- **Numbers:** tabular lining figures everywhere numbers change. Mono is not used for numbers (fixes U13).
- **Text:** `text-wrap: balance` on headings, `text-wrap: pretty` on paragraphs. Hanging punctuation in Safari. Real quotes (“ ”), real dashes and real ellipses.
- **Devanagari:** the display serif has no Devanagari, so Hindi titles use **Noto Serif Devanagari**, size-matched (fixes U3/U4).
- **Fonts** are self-hosted, subset (Latin + punctuation, Devanagari on demand), preloaded for Geist 400 and 600, with `font-display: swap` and fallback metrics matched to stop layout shift.

---

## 4. Iconography and imagery

- **Icons:** Phosphor (MIT), "regular" weight at 1.5 px stroke at 20 px and 16 px. They are optically aligned to text cap height. Filled versions are used only for selected states.
- **No emoji** in the interface (they look different on every system; fixes U11).
- **Illustrations** are procedural line art made with the same guilloché engine: empty states, error pages and onboarding. This needs no artist (fixes U19).
- **Project seals:** a guilloché rosette from a hash of the name. A two-letter monogram sits in the serif in the centre. Re-roll is available.
- **App icons:** an SVG favicon that changes with the light/dark theme; PWA maskable icons; a monochrome icon for Android themed icons; a badge dot for "needs you".

---

## 5. Motion

| Token | Curve | Duration | Used for |
|---|---|---|---|
| `--ease-out` | cubic-bezier(.23,1,.32,1) | 150–220 ms | entrances, popovers, toasts |
| `--ease-in-out` | cubic-bezier(.77,0,.175,1) | 250–300 ms | moving things on screen |
| `--ease-drawer` | cubic-bezier(.32,.72,0,1) | 300 ms | sheets and drawers |
| exits | `--ease-out` | 0.7× the entrance | everything |

**The motion vocabulary (only these):**
1. **Settle:** fade + 4 px rise, used for new content.
2. **Press:** 1 px down + shadow collapse, used for buttons and keys.
3. **Draw:** lines draw themselves, used for seals, ticks and the logo (once per day only; fixes U16).
4. **Stamp:** a scale 1.04 → 1 with a short inset shadow, used for "Signed", "Merged" and "Deployed".
5. **Slip:** a paper slip slides out, used for receipts and toasts.
6. **Waggle:** a path from the Master to a worker, used for hand-offs.
7. **Roll:** digits roll, used for numbers that change.

**Not animated:**
- keyboard actions, typing, or things done 100+ times a day;
- theme switching;
- list filtering.

Reduced motion keeps opacity changes and removes movement.

---

## 6. Sound and touch (free)

- **6 sounds made in code with Web Audio** (no licence cost): press, sign, merge, needs-you, failed, done. Each is under 150 ms and quiet. **Off by default.**
- **Touch:** hold buttons use `touch-action: none` and `-webkit-touch-callout: none`, with no text selection, so long-press doesn't open the iPhone menu (fixes U6).
- **Haptics:** Android only, always paired with a visual signal.

---

## 7. Every component, premium edition

| Component | The premium details |
|---|---|
| **Button** | Heights 28 / 32 / 36. **Primary = ink fill** with cream text. Secondary = card with hairline. Ghost = text only. Destructive = vermilion text that becomes a fill only in confirm dialogs. Press moves down 1 px. While loading, the label stays and a small hex spinner replaces the icon, so the width never changes. |
| **Icon button** | 32 px square with a squircle corner; tooltip after 500 ms, instant for neighbours once one is open. |
| **Keycap (kbd)** | Looks like a real key: card colour, a 1 px darker bottom edge, mono 11 px. It visibly presses when that shortcut is used. |
| **Input** | Sunken well with a 1 px inner top shadow. The label sits above in small caps. Focus = a **double ring** (2 px surface gap + 2 px ink), visible on any texture (fixes U12). Errors appear below with ▲ copper or ■ vermilion and a sentence. |
| **Textarea / composer** | Auto-grows (`field-sizing`). A toolbar of icon buttons sits inside the bottom edge. Draft state is shown as a small "Draft saved" in muted small caps. |
| **Select / combobox** | e2 paper menu from the trigger. Each item is 32 px, with its keyboard shortcut right-aligned. The checked item gets a drawn tick. |
| **Checkbox** | An engraved square that fills ink when checked, and the tick draws in 120 ms. |
| **Switch** | A machined track, sunken, with a raised thumb that has a top highlight. It moves 150 ms. On = ink track. |
| **Radio** | An engraved circle with an ink dot that scales from 0.6 to 1. |
| **Slider** | A sunken track with engraved **tick marks**, a machined thumb and a tabular value label. Arrow keys move one step; Shift moves 10. |
| **Tabs** | Text tabs with a 2 px ink rule that slides under the active tab. |
| **Segmented control** | A sunken well with a raised e1 thumb that slides. |
| **Tag / chip** | Pill shape, 22 px, hairline, small text. Status tags have shape + word. Ids and branches in mono. Removable tags show an × on hover or focus. |
| **Badge / counter** | Tabular, ink on sunken. The "needs you" counter is honey ◆ + number. |
| **Avatar / monogram** | People: photo or serif initials on card. Agents: the vendor's monogram (neutral ink, not the vendor's brand colours) with a status shape at the corner. |
| **Tooltip** | An ink-coloured slip (inverted), 12 px, radius 6, with a small arrow. Shows the shortcut if there is one. |
| **Menu / popover** | e2 paper. Separators are engraved rules. Section labels in small caps. |
| **Command palette (⌘K)** | e3 sheet, top-third of the screen. The placeholder is in the display serif, italic: *"What shall the hive do?"* Results are grouped under small-caps headings. The footer shows keycaps for ↑↓ ↵ esc. Nested pages appear as a breadcrumb inside the input. |
| **Dialog** | e3, radius 14, max 560 px wide. Title in Title style, a short explanation, then actions right-aligned (the safest action focused). Important dialogs (delete project) have an engraved rule above the actions. |
| **Sheet / drawer** | From the right on desktop and from the bottom on phones, with snap points and a grab handle. |
| **Toast** | A **paper slip** sliding in from the bottom right. Status shape at the left, one line, an action button (Undo), and a thin countdown hairline that pauses on hover. Stacked toasts look like a stack of slips. |
| **Banner** | Full width under the top bar; an engraved rule edge; shape + word; dismissible unless critical. |
| **Table (ledger)** | **Ledger style:** hairline rows, no zebra stripes, tabular numbers right-aligned, a small-caps sticky header with an engraved rule. Row height 36 (comfortable) or 28 (compact). Selected rows get a 2 px ink bar at the left. Totals row in Display weight with a double rule above, like a real ledger. |
| **List** | The same rhythm as tables. Hover = card colour; focus = the double ring inset. |
| **Card** | e1, radius 10, 16–20 px padding. A card title in Heading style with an optional small-caps kicker above it. |
| **Code block** | Sunken well, Geist Mono 13/20. **Custom Shiki themes "Bone" and "Graphite"** match the app's colours (fixes U9). Language label in small caps, line numbers in muted tabular, copy button. Lines over 30 collapse with a fade-to-paper edge. |
| **Diff** | Split or unified. Additions are a sage tint at 10% with a 2 px sage left bar; deletions are vermilion at 10%. Word-level highlights. Hunk headers in small caps. Files are cards with a "Viewed" checkbox. |
| **Chat / agent stream** | **Editorial, not bubbles.** The agent's text is set as a document, with headings, prose styles and code wells. Your messages appear as **margin notes**: right-aligned, card background, small serif italic name. Tool steps are compact ledger rows (icon, verb, target, duration, status shape) that expand to show details. |
| **Prose (markdown)** | The full typographic scale, 68-character measure, real lists, tables in ledger style, block quotes with an engraved left rule, footnotes. |
| **Approval card** | The card has a honey ◆ "Needs you" kicker and shows the exact command or diff in a well. Actions are Approve (ink), Approve always (secondary) and Reject (ghost vermilion). Any "always" choice shows where it can be revoked. |
| **Evidence chip** | A small tag: "✓ Verified · commit 3f2a · CI green". Hover lists each piece of proof as a link. |
| **Progress bar** | A sunken track with **engraved ticks** every 10%. The fill is ink (or teal while live). Numbers are tabular at the right. Steps-style: "Step 3 of 7" with step ticks. |
| **Ring meter (caps)** | A sunken circle track with a fill arc and engraved tick marks at 50/80/100%, plus a tabular value in the centre. |
| **Fuel dial** | An instrument gauge: engraved scale, tick numerals in small caps, a fine ink needle with a machined cap, and a readout window (sunken) with tabular digits that roll. The needle shows the exact value. Past 80%, the arc behind the scale fills copper; past 100%, vermilion. |
| **Charts** | **Engraved hatching** instead of solid fills (diagonal or cross-hatch by series). It is unique, prints well and helps colour-blind readers. Axis labels in small caps; tabular numbers; tooltips as ink slips; a "View as table" toggle. |
| **Skeleton** | Card-coloured blocks in the exact final layout, with a slow light sweep (1.6 s) like light across an engraving. Static with reduced motion. Shown only after 300 ms. |
| **Spinner** | A hexagon outline with one segment travelling around it (honey only if it's waiting for you; otherwise ink). |
| **Empty state** | A procedural line drawing, one serif sentence and one primary action. |
| **Error page** | A large serif number (404), a short sentence, what to do next, and a guilloché seal "Returned". |
| **Breadcrumbs** | Small text separated by a thin "/" in muted ink; the last item in ink. |
| **Nav rail** | Labels shown, 220 px; it collapses to 56 px. The active item has an **engraved notch** (a 2 px ink bar plus a sunken background). Counters are tabular. |
| **Top bar** | 48 px: breadcrumbs, then ⌘K hint, then the **Fuel mini-meter** (two tiny bars), then the **Bridge pill** (◐ teal when connected), then the Inbox ◆ count, then avatar. |
| **Scrollbars** | Thin (8 px), a hairline-colour thumb that becomes ink on hover; the track is invisible. |
| **Date / time** | Relative ("4 min ago"), with the exact time in an ink tooltip. Dates in the user's locale; IST by default for India. |
| **File tree** | Hairline guides, mono file names, a status shape for changed files (●/▲/■). Folder open and close is instant (no animation). |
| **Terminal** | Sunken well, Geist Mono, a theme that matches Bone and Graphite, honey caret. |
| **Voice dock** | A small bar at the bottom. While listening: an **oscillograph** line (an engraved waveform) with live captions above in serif italic. |
| **Membership tile** | A card with the vendor monogram, the plan name in Heading style, the route ("via Bridge · MacBook"), a main meter, "resets in 3 h 12 m", and the terms status shape. |
| **Seal** | A guilloché rosette, used as the project's icon (24 px simplified, 96 px full). |

---

## 8. Every page, premium edition

| Page | Composition |
|---|---|
| **Sign in** | A full-page bone or graphite surface with a **large guilloché rosette** drawn once (Draw, 900 ms, first visit of the day only). "Hive" in Display XL serif. A single passkey button in ink. The password link is small and muted. No clutter. |
| **Setup wizard** | Steps as a left column of engraved numbered circles. Each step is a calm card. The finish is a **Stamp** "Your hive is ready". |
| **Home: "Morning edition"** | A masthead with today's date in serif small caps and "The Hive" in Display. Below it, **Needs you** (approval cards), then **On the floor** (live runs as compact rows with ◐), then **Fuel today** (three dials). A one-paragraph brief, written like a newspaper lede. |
| **Fuel Station** | An **instrument panel**: a row of dials for the main memberships, a 24-hour reset timeline as an engraved ruler, a ledger table below, and a forecast sentence for each source. |
| **Keyring** | Memberships and keys as **physical key tags** on a ring (a visual layer over a list). Each tag shows its monogram, owner and health shape. Reordering works by drag or by "Move up/down". |
| **Bridge** | Each machine as a card with its OS icon and a heartbeat line (teal). Agents are listed in a ledger table with version, sign-in shape and "Update available". |
| **Run** | Three panes: the **plan** (left, steps with shapes), the **stream** (centre, editorial), **context** (right: Fuel, evidence, files). The view switch Plan / Comb / Score is a segmented control. The Comb's hex cells fill by plan steps done. |
| **Work Order** | A **certificate**: a guilloché border, the title in Display serif, sections in ledger style (goal, team, budget, ownership, risks), and a **Sign** button. Hold or click; the seal draws and stamps. |
| **Review Deck** | File cards like **proof sheets**; reviewer notes in the margin in serif italic with a honey pencil mark; test-guard flags as vermilion banners on the card. |
| **Receipt** | A **printed slip**: a perforated top edge (a CSS mask), a ledger of costs per model and membership, and the total in Display with a double rule. It prints well and can be saved as a PDF free through the browser. |
| **Projects** | A grid of cards, each with its **seal**, name in Heading style, CI shape, open PRs and the last run. |
| **Project** | A header with the seal (96 px), the name in Display, and tabs: Overview, Runs, Dossier, Decisions, Members, Settings. |
| **Chat** | The editorial stream at a 68-character measure, centred; the model switcher in the composer; compare mode splits into columns with hairline dividers. |
| **Control Room** | An **engine room** layout: server dials (CPU, memory, disk), the backup ledger, the audit ledger, users, and a **Break glass** button behind an engraved cover (click to lift, then hold). |
| **Settings** | A well-typeset document: sections with serif headings, setting rows with the description under each label, and instant-apply toggles that show "Saved" in small caps. |
| **`/design`** | Every token and component in both themes side by side, with their states. It is also the place to check screenshots. |
| **Public site** | The same system: the landing page has a slowly drawn rosette, one serif sentence, the install command in a code well, and screenshots in both themes. |

---

## 9. The seven signature moments (the 10%)

1. **Sign-in rosette draws** (first visit of the day).
2. **Work Order seal** stamps when you sign.
3. **"Merged" stamp** on a PR card.
4. **Receipt slip** slides out when a run finishes.
5. **Morning edition masthead** on the first open of the day.
6. **Project seal** generated when you create a project.
7. **Waggle hand-off** when the Master gives a worker a task.

Each can be turned down ("Calm mode") in Settings.

---

## 10. Errors found in the earlier UI plan (U1–U20)

| # | Error | Fix |
|---|---|---|
| U1 | Honey, attention amber and warning amber were nearly the same colour | Roles in §2.4: honey = brand and needs you, copper = warning, ink = primary |
| U2 | Live SVG noise is slow to repaint on scroll | Grain generated once into a tile (§2.3) |
| U3 | The display serif has no Devanagari | Noto Serif Devanagari for Hindi titles |
| U4 | Noto and Geist sizes don't match | `size-adjust` on the fallback faces |
| U5 | Guilloché fine lines can shimmer (moiré) or disappear | Lines snapped to device pixels and thicker on 1× screens; tested at 90–200% zoom |
| U6 | Hold buttons on iPhone open the long-press menu | `touch-action` and `touch-callout` rules (§6) |
| U7 | No defined type scale | §3 |
| U8 | Theme cross-fade looks cheap and costs performance | Instant swap (§2.5) |
| U9 | Code highlighting themes wouldn't match the app | Custom Shiki themes "Bone" and "Graphite" |
| U10 | Chart colours not defined | Hatching + status colours (§7 Charts) |
| U11 | Emoji look different on every system | No emoji in the interface; Phosphor icons |
| U12 | Focus rings disappear on textures | Double ring (§7 Input) |
| U13 | Mono used for numbers made tables wide and uneven | Tabular Geist for numbers; mono only for code and ids |
| U14 | Long live lists slow the page | `content-visibility: auto`, virtualised lists over 200 rows, updates batched once per frame |
| U15 | Favicons and PWA icons missing variants | §4 |
| U16 | The logo drawing on every sign-in becomes annoying | Once per day; Calm mode turns it off |
| U17 | Theme order undefined | Your choice > system > daylight (§2.5) |
| U18 | No print design | Print styles for receipts, Work Orders and Dossiers |
| U19 | Illustrations would need an artist | Procedural line art (§4) |
| U20 | Sounds would need licences | Sounds made with Web Audio (§6) |

---

## 11. How the design will be produced (free)

1. **Stills made in code**, not in a paid design tool:
   - one HTML page per direction (A, B, C), with Sign in, Home and Fuel Station, in both themes;
   - screenshots taken automatically with Playwright, which is already available;
   - optional: Penpot (free, open source) for anyone who wants to adjust layouts visually.
2. You pick a direction.
3. A full `/design` page is built first, so every later page uses the same parts.

---

## Sources

- CSS `corner-shape`:
  - [Smashing Magazine (Mar 2026)](https://www.smashingmagazine.com/2026/03/beyond-border-radius-css-corner-shape-property-ui/)
  - [caniuse](https://caniuse.com/mdn-css_properties_corner-shape_squircle)
  - [squircle.js](https://squircle.js.org/blog/squircles-in-css)
  - [Chrome blog](https://developer.chrome.com/blog/implementing-corner-shape)
- Tactile and depth trends 2026:
  - [inkbot](https://inkbotdesign.com/tactile-maximalism/)
  - [daisyUI trends](https://trends.daisyui.com/ui-design-trends-2026/)
  - [Apiko](https://apiko.com/blog/ux-design-trends/)
  - [Automattic "From flat to feel"](https://automattic.design/2025/07/01/from-flat-to-feel/)
- Earlier UI sources (Vercel guidelines, Emil Kowalski, Rauno, Radix, Geist, NN/g, APCA, W3C tokens): see `UI-SYSTEM-RESEARCH.md`.
