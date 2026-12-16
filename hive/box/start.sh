#!/usr/bin/env bash
# Runs every time your cloud box starts: gets the latest Bridge from your Hive, pairs once, then connects.
set -uo pipefail
B="${HIVE_BRIDGE_HOME:-/workspaces/.hive-bridge}"
mkdir -p "$B" && chmod 700 "$B"
export HIVE_BRIDGE_HOME="$B"

# Your Hive's address: from the pair secret (first start) or from the saved pairing.
origin=""
if [ -n "${HIVE_PAIR:-}" ]; then origin="${HIVE_PAIR%% *}"; fi
if [ -z "$origin" ] && [ -f "$B/config.json" ]; then origin="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).origin)' "$B/config.json")"; fi
if [ -z "$origin" ]; then echo "No pair code: make the box again from Your AIs in Hive, or use “Pair again”."; exit 0; fi
case "$origin" in https://*) ;; *) echo "Hive's address must be https: $origin"; exit 0 ;; esac

curl -fsSL "$origin/bridge/hive-bridge.mjs" -o "$B/hive-bridge.mjs.new" && mv "$B/hive-bridge.mjs.new" "$B/hive-bridge.mjs"
[ -f "$B/hive-bridge.mjs" ] || { echo "Couldn't download the Bridge from $origin."; exit 0; }

# Pair when there's no pairing yet, or when Hive put a new code up (Pair again).
if [ -n "${HIVE_PAIR:-}" ] && [ "${HIVE_PAIR}" != "$(cat "$B/.paired-with" 2>/dev/null)" ]; then
  if node "$B/hive-bridge.mjs" pair --from-env --name "Cloud box"; then printf '%s' "$HIVE_PAIR" > "$B/.paired-with"; chmod 600 "$B/.paired-with"; fi
fi

pkill -f "$B/hive-bridge.mjs start" 2>/dev/null || true
# setsid + nohup: keeps the Bridge running after this start script ends.
setsid nohup node "$B/hive-bridge.mjs" start >> "$B/bridge.log" 2>&1 < /dev/null &
echo "Hive Bridge started (log: $B/bridge.log)."
