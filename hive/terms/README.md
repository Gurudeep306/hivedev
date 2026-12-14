# Terms cards

One file per source in the catalog (`apps/server/src/providers/catalog.ts`). Hive shows these next to every source.

- `status`: `ok`, `caution` or `blocked` (a blocked source can't be added).
- `checkedOn`: the date someone last read the sources, or `null` if nobody has yet. Hive shows **re-check** after 90 days.
- `summary`: plain words, facts only, no guesses.
- `privacy`: what happens to prompts, when known.

To update a card, read the linked pages, change the summary and set `checkedOn` to today. Pull requests welcome.
