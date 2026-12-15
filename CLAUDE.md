# Notes for Claude

- Any UI work (web app, front page, sign-in, new features) must follow `docs/hive/DESIGN-SYSTEM.md`:
  keep the Hive logo, Geist fonts, dark-by-default, honey as the only accent and realistic bees.
  New screens copy the patterns of existing ones. Check dark, light and phone width before pushing.
- The app lives in `hive/` (pnpm monorepo). Web: `hive/apps/web`, server: `hive/apps/server`, tokens: `hive/packages/tokens`.
