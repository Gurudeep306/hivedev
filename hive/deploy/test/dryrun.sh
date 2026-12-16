#!/usr/bin/env bash
# Runs the cut-over end to end in a throwaway container: real Caddy, the real new Hive, a stand-in old Hive.
# Needs Docker, a built server (pnpm -r build) and an image with Caddy and curl:
#   IMAGE=hive-cutover-test NODE_DIR=/opt/node22 bash hive/deploy/test/dryrun.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
IMAGE="${IMAGE:-hive-cutover-test}"
NODE_DIR="${NODE_DIR:-$(dirname "$(dirname "$(command -v node)")")}"
exec docker run --rm -v "$ROOT:/opt/hive-new:ro" -v "$NODE_DIR:/opt/node22:ro" "$IMAGE" bash /opt/hive-new/hive/deploy/test/in-container.sh
