# Hive

**Every AI you pay for, working as one hive.** Hive is a self-hosted workspace that puts the AI subscriptions you
already have (Claude, ChatGPT/Codex, Copilot, Cursor, Antigravity…) and free models to work together on your GitHub
repositories, on a server you own, at no extra cost.

- **Your subscriptions, not new bills.** Coding agents run on your own machine through the **Bridge**, signed in as
  you. The **₹0 guard** is on by default: nothing that costs money runs unless the owner allows it, with a cap.
- **Work Orders → runs → pull requests.** Write what you want and sign it. A run plans, builds, runs the checks,
  reviews and opens a pull request. You approve the merge.
- **Scout.** One message starts, schedules or stops runs. It asks you before anything is merged.
- **Yours to run.** Passkeys, sealed keys, an audit log, encrypted nightly backups with restore tests, break-glass,
  and a Control Room for people and the server.

**[Try the live demo](https://gurudeep306.github.io/hivedev/)**: the real app with sample data, in your browser.
**[Read the user guide](docs/README.md)**.

## Run it

**Docker** (any machine):

```bash
cd hive
docker compose up -d                 # then open http://localhost:4100
docker compose logs hive | grep -i "setup code"
```

On a server with a domain, Caddy adds HTTPS:
`HIVE_DOMAIN=hive.example.com HIVE_ORIGIN=https://hive.example.com docker compose --profile https up -d`.
Your data lives in the `hive-data` volume.

**One Ubuntu server**, updating itself every 5 minutes with automatic rollback:
`sudo DOMAIN=hive.example.com bash deploy/setup.sh install` (see [deploy/setup.sh](deploy/setup.sh)). Azure:
[docs/hive/AZURE-GUIDE.md](../docs/hive/AZURE-GUIDE.md).

**The Bridge** on your own computer: download it from your Hive's Bridge page, or `npm install -g @hivedev/bridge`
(see [apps/bridge](apps/bridge/README.md)).

## Inside

| Folder | What | Licence |
|---|---|---|
| `apps/server` | Fastify API, SQLite (Drizzle), auth, vault, runs, audit, live stream, backups | AGPL-3.0 |
| `apps/web` | React 19 + Vite web app | AGPL-3.0 |
| `apps/bridge` | The Bridge: runs your agents on your machine (Agent Client Protocol) | Apache-2.0 |
| `packages/tokens` | Design tokens (`tokens.json` → `tokens.css`) | Apache-2.0 |
| `terms` | One terms card per AI source; correct one by pull request | — |
| `deploy` | Installers, self-update, Azure scripts, tests | AGPL-3.0 |

## Develop

```bash
pnpm install
pnpm --filter @hivedev/tokens build
pnpm --filter @hivedev/server dev   # API on :4100
pnpm --filter @hivedev/web dev      # web on :5173, proxies /api
pnpm test
```

Needs Node 22.13+ (Node 24 LTS recommended). Read [CONTRIBUTING.md](CONTRIBUTING.md) before a pull request.

- [User guide](docs/README.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) ·
  [Code of Conduct](CODE_OF_CONDUCT.md) · [Design system](../docs/hive/DESIGN-SYSTEM.md)
