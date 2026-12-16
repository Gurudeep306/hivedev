#!/usr/bin/env bash
# Kept so the old command still works: it runs install.sh from the same branch.
#   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/install-preview.sh | sudo bash
set -euo pipefail
BRANCH="${HIVE_BRANCH:-claude/youthful-darwin-wijb7u}"
curl -fsSL "https://raw.githubusercontent.com/Gurudeep306/hivedev/$BRANCH/hive/deploy/install.sh" | bash
