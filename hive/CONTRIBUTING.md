# Contributing to Hive

Thanks for helping. Hive is small enough that one person can understand all of it; please help keep it that way.

## Before you start

- For anything bigger than a fix, open an issue first and say what you want to change and why.
- Be kind: this project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- Security problems go through [SECURITY.md](SECURITY.md), never a public issue.

## Set up

Needs Node 22.13 or newer (24 LTS recommended) and pnpm 10.

```bash
cd hive
pnpm install
pnpm --filter @hivedev/tokens build
pnpm --filter @hivedev/server dev   # API on :4100
pnpm --filter @hivedev/web dev      # web on :5173, sends /api to :4100
```

To try the whole app without any real AI account, run the server against the fake providers the tests use:

```bash
cd apps/server
HIVE_DATA_DIR=/tmp/hive-demo HIVE_ORIGIN=http://localhost:4100 HIVE_RP_ID=localhost pnpm tsx scripts/demo.ts
```

## Before you open a pull request

Run what CI runs (`.github/workflows/hive-ci.yml`), from `hive/`:

```bash
pnpm typecheck
pnpm test
pnpm build
node scripts/budgets.mjs
```

Rules the tests and reviewers hold to:

- **Tests never call real AI providers or real GitHub.** Use the fakes in `apps/server/test` and `apps/bridge/test`.
- **No secrets in the repository,** and no personal names or emails in code, tests or fixtures.
- **Every number Hive shows is real,** or marked `~` when it's an estimate.
- **Nothing costs money by default.** Anything paid goes behind the ₹0 guard.
- **UI changes follow [`docs/hive/DESIGN-SYSTEM.md`](../docs/hive/DESIGN-SYSTEM.md):** the Hive logo, Geist fonts, dark
  by default with a finished light theme, honey as the only accent, realistic bees. Check dark, light and a 390 px
  phone, and run the UI audit until it shows 0 blocking:
  `HIVE_URL=http://localhost:4100 HIVE_USER=… HIVE_PASS=… pnpm --filter @hivedev/web ui:audit`.
- **Budgets:** `scripts/budgets.mjs` limits bundle sizes. Raise a limit only on purpose, in the same pull request, and
  say why.
- User-facing changes get a line in [CHANGELOG.md](CHANGELOG.md) under *Unreleased*. When a release is cut, the newest
  entries also go in `apps/web/src/whatsnew.ts` (the app's "What's new").

## Licences

By contributing you agree that your contribution is licensed like the folder it lands in: AGPL-3.0 for
`apps/server` and `apps/web`, Apache-2.0 for `apps/bridge` and `packages/tokens`.
