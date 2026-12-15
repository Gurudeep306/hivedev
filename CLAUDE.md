# Notes for Claude

- Any UI work (web app, front page, sign-in, new features) must follow `docs/hive/DESIGN-SYSTEM.md`:
  keep the Hive logo, Geist fonts, dark-by-default, honey as the only accent and realistic bees.
  New screens copy the patterns of existing ones (recipe in §9 of that file). Check dark, light and phone width before pushing.
- Before pushing any UI change, run the UI audit (`pnpm --filter @hivedev/web ui:audit` against a running build, see §10)
  and fix everything until it shows 0 blocking. Add new pages to the audit's route list.
- The app lives in `hive/` (pnpm monorepo). Web: `hive/apps/web`, server: `hive/apps/server`, tokens: `hive/packages/tokens`.
