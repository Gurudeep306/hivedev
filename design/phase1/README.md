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
