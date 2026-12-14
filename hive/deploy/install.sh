#!/usr/bin/env bash
# Installs or updates Hive on an Ubuntu/Debian server, behind Caddy (automatic HTTPS).
#
#   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/install.sh | sudo DOMAIN=example.com bash
#
# Safe to run again: it updates the code and keeps the data. Its settings (domain, port, branch) are saved in
# /etc/hive/hive-new.env the first time, and later runs use them, so an update never moves Hive to another address.
# Other sites in Caddy's settings are left alone.
#   Code: /opt/hive-new   Data: /var/lib/hive-new (back this up)   Logs: journalctl -u hive-new -f
set -euo pipefail

ENV_FILE=/etc/hive/hive-new.env
# Saved settings first; a value given on the command line only counts the first time (or with HIVE_RESET=1).
if [ -f "$ENV_FILE" ] && [ "${HIVE_RESET:-0}" != 1 ]; then
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  DOMAIN="$HIVE_DOMAIN"; BRANCH="$HIVE_BRANCH_SAVED"; REPO="$HIVE_REPO_SAVED"; PORT="$HIVE_PORT_SAVED"
else
  DOMAIN="${DOMAIN:-new.hivedev.in}"
  BRANCH="${HIVE_BRANCH:-claude/youthful-darwin-wijb7u}"
  REPO="${HIVE_REPO:-https://github.com/Gurudeep306/hivedev.git}"
  PORT="${HIVE_PORT:-4101}"
fi
CODE=/opt/hive-new
DATA=/var/lib/hive-new

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
free_mb() { df -Pm / | awk 'NR==2 {print $4}'; }
[ "$(free_mb)" -ge 900 ] || { echo "Only $(free_mb) MB of disk is free; the preview needs about 900 MB. Make the disk bigger first."; exit 1; }

say "Checking packages (git, caddy, node 22.13+)"
export DEBIAN_FRONTEND=noninteractive
command -v git >/dev/null && command -v caddy >/dev/null || { apt-get update -qq; apt-get install -y -qq git caddy ca-certificates >/dev/null; }
NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] && "$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || { echo "Hive needs Node 22.13 or newer (found: $(node --version 2>/dev/null || echo none))."; exit 1; }
NODE_DIR="$(dirname "$NODE_BIN")"

# The web build needs memory: keep 1 GB of swap on small servers.
if ! swapon --show | grep -q . && [ "$(free_mb)" -gt 3000 ]; then
  say "Adding 1 GB of swap"
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

mkdir -p /etc/hive && chmod 755 /etc/hive
printf 'HIVE_DOMAIN=%q\nHIVE_BRANCH_SAVED=%q\nHIVE_REPO_SAVED=%q\nHIVE_PORT_SAVED=%q\n' "$DOMAIN" "$BRANCH" "$REPO" "$PORT" > "$ENV_FILE"

say "Getting the code ($BRANCH)"
id hive-new >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin hive-new
if [ -d "$CODE/.git" ]; then
  git -C "$CODE" fetch -q --depth 1 origin "$BRANCH"
  git -C "$CODE" checkout -q -B "$BRANCH" FETCH_HEAD
else
  rm -rf "$CODE"
  git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$CODE"
fi
echo "Version: $(git -C "$CODE" log -1 --format='%h %s')"

say "Building (several minutes on a small server)"
cd "$CODE/hive"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 PATH="$NODE_DIR:$PATH"
PNPM="$NODE_DIR/corepack pnpm"
[ -x "$NODE_DIR/corepack" ] || PNPM="npx -y pnpm@10.28.0"
if ! $PNPM install --frozen-lockfile --reporter=silent; then
  # No ready-made SQLite build for this Node: compile it.
  apt-get install -y -qq build-essential python3 >/dev/null
  $PNPM install --frozen-lockfile --reporter=silent
fi
NODE_OPTIONS=--max-old-space-size=768 $PNPM -r run build >/dev/null
test -f apps/server/dist/index.js && test -f apps/web/dist/index.html && test -f apps/bridge/dist/hive-bridge.mjs || { echo "The build didn't finish."; exit 1; }

say "Service"
mkdir -p "$DATA" && chown hive-new:hive-new "$DATA" && chmod 700 "$DATA"
cat > /etc/systemd/system/hive-new.service <<EOF
[Unit]
Description=Hive ($DOMAIN)
After=network-online.target
Wants=network-online.target

[Service]
User=hive-new
Group=hive-new
WorkingDirectory=$CODE/hive/apps/server
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=HIVE_ORIGIN=https://$DOMAIN
Environment=HIVE_DATA_DIR=$DATA
Environment=HIVE_WEB_DIR=$CODE/hive/apps/web/dist
Environment=HIVE_BRIDGE_FILE=$CODE/hive/apps/bridge/dist/hive-bridge.mjs
Environment=HIVE_TRUST_PROXY=1
ExecStart=$NODE_BIN dist/index.js
Restart=always
RestartSec=3
MemoryMax=400M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q hive-new
systemctl restart hive-new

say "HTTPS with Caddy for $DOMAIN"
if ! grep -Eq "^(https?://)?$DOMAIN(:443)?[ ,{]" /etc/caddy/Caddyfile 2>/dev/null; then
  printf '\n%s {\n\tencode gzip\n\treverse_proxy 127.0.0.1:%s {\n\t\tflush_interval -1\n\t}\n}\n' "$DOMAIN" "$PORT" >> /etc/caddy/Caddyfile
fi
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || { echo "Caddy's settings don't validate; see /etc/caddy/Caddyfile"; exit 1; }
systemctl reload caddy 2>/dev/null || systemctl restart caddy

for _ in $(seq 1 40); do curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || { echo "The new Hive didn't start. See: sudo journalctl -u hive-new -n 50"; exit 1; }
say "The new Hive is running"

SETUP="$(cat "$DATA/setup-code" 2>/dev/null || echo 'already used: sign in with your account')"
cat <<EOF

  Open:        https://$DOMAIN   (once its DNS record points to this server)
  Setup code:  $SETUP
  Logs:        sudo journalctl -u hive-new -f
  Update:      run this script again
  Old Hive:    $(systemctl is-active hive 2>/dev/null || echo 'not found') (only the cut-over changes it)
  Disk free:   $(free_mb) MB
EOF
