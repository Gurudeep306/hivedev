#!/usr/bin/env bash
# Runs once, when GitHub makes your cloud box: installs the official plan programs.
set -euo pipefail
npm install -g --no-fund --no-audit @anthropic-ai/claude-code @openai/codex
mkdir -p "${HIVE_BRIDGE_HOME:-/workspaces/.hive-bridge}"
chmod 700 "${HIVE_BRIDGE_HOME:-/workspaces/.hive-bridge}"
echo "Cloud box ready. Hive pairs it on start."
