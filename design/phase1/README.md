# Phase 1 · design drafts

Three directions for Hive, in code, on the same sample data (see `docs/hive/UI-PREMIUM-V2.md`).

| Direction | File | Character |
|---|---|---|
| A · Engraved | `a-engraved.html` | Bone paper and graphite, guilloché rosettes, Instrument Serif titles, engraved gauge dials |
| B · Instrument | `b-instrument.html` | Brushed panels, machined keys, LCD and LED-bar readouts (Doto) |
| C · Cartographer | `c-cartographer.html` | Survey paper or night chart, contour lines, Fraunces titles, IBM Plex, compass dials |

Open any page with `?screen=signin|home|fuel&theme=light|dark`.
`stills/index.html` is the contact sheet of all 18 screens.

Shared parts: `shared.js` (screens and sample data), `base.css` (layout). Each direction CSS file holds only its tokens and character.
Fonts in `fonts/` are SIL OFL; their licences sit beside them.

## Round 2 (`v2/`)

Round 1 was rejected (themes felt dated, logo weak). Round 2 is one modern system in dark and light:
solid panels, crisp hairlines, Geist throughout, honey only for brand and "needs you", a honeycomb lattice as the texture.

- `v2/index.html?screen=logo|signin|home|fuel&theme=dark|light`
- `v2/stills/index.html` is the contact sheet.
- Logo: six concepts on the logo sheet; "Cell H" (a honeycomb cell with an H cut out) is recommended.

## Design system page (`v2/index.html?screen=design`)

Logo chosen: Cell H. The page documents brand, colour, background layers, type, space and depth,
status shapes, buttons, inputs, navigation, data display, feedback, Hive signatures, motion and icons,
with a live Dark/Light switch. Background: one warm light source, a fading honeycomb lattice and fine grain under solid panels.
