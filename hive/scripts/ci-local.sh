#!/usr/bin/env bash
# Runs exactly what .github/workflows/hive-ci.yml runs, in the same order. Run it before every push:
#   bash scripts/ci-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm install --frozen-lockfile
pnpm --filter @hivedev/tokens build
pnpm typecheck
pnpm test
pnpm build
node scripts/budgets.mjs
VITE_DEMO=1 pnpm --filter @hivedev/web build
echo "✓ Same checks as GitHub: all passed."
