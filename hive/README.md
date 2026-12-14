# Hive (new build)

Every AI you pay for, working as one hive. This folder is the new Hive described in
`docs/hive/FINAL-PLAN.md`; it moves to its own fresh public repository in phase 6.

| Package | What | Licence |
|---|---|---|
| `apps/server` | Fastify API, SQLite (Drizzle), auth, vault, audit, live stream, backups | AGPL-3.0 |
| `apps/web` | React 19 + Vite web app | AGPL-3.0 |
| `packages/tokens` | Design tokens (`tokens.json` → `tokens.css`) | Apache-2.0 |

## Develop

```bash
pnpm install
pnpm --filter @hivedev/tokens build
pnpm --filter @hivedev/server dev   # API on :4100
pnpm --filter @hivedev/web dev      # web on :5173, proxies /api
pnpm test
```

Needs Node 22.13+ (Node 24 LTS recommended).
