#!/usr/bin/env bash
# Installs or updates Hive on an Ubuntu server, behind Caddy (automatic HTTPS).
#
#   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/<branch>/app/deploy/install-ubuntu.sh | sudo DOMAIN=hivedev.in bash
#
# Safe to run again: it updates the code and keeps your data and secrets.
#   Code:    /opt/hive          Data:  /var/lib/hive (back this up)
#   Secrets: /etc/hive/hive.env Logs:  journalctl -u hive -f
set -euo pipefail

DOMAIN="${DOMAIN:-hivedev.in}"
BRANCH="${HIVE_BRANCH:-claude/youthful-darwin-wijb7u}"
REPO="${HIVE_REPO:-https://github.com/Gurudeep306/hivedev.git}"
PORT="${HIVE_PORT:-3100}"

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

free_mb() { df -Pm / | awk 'NR==2 {print $4}'; }
if [ "$(free_mb)" -lt 700 ]; then
  echo "Only $(free_mb) MB of disk is free; Hive needs about 700 MB to install. Make the disk bigger first."
  exit 1
fi

say "Installing packages (git, caddy, node)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git caddy ca-certificates openssl >/dev/null
node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)'; }
NODE_BIN="$(command -v node || true)"
case "$NODE_BIN" in /usr/bin/node|/usr/local/bin/node) ;; *) NODE_BIN="" ;; esac
if [ -z "$NODE_BIN" ] || ! node_ok; then
  apt-get install -y -qq nodejs npm >/dev/null
  NODE_BIN=/usr/bin/node
fi
node_ok || { echo "Hive needs Node 22.13 or newer; found $($NODE_BIN --version)."; exit 1; }

# A little swap keeps the web build from running out of memory on 1 GB servers.
if ! swapon --show | grep -q . && [ "$(free_mb)" -gt 3000 ]; then
  say "Adding 1 GB of swap"
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "Getting the code ($BRANCH)"
id hive >/dev/null 2>&1 || useradd --system --home /var/lib/hive --shell /usr/sbin/nologin hive
if [ -d /opt/hive/.git ]; then
  git -C /opt/hive fetch -q --depth 1 origin "$BRANCH"
  git -C /opt/hive checkout -q -B "$BRANCH" FETCH_HEAD
else
  rm -rf /opt/hive
  git clone -q --depth 1 --branch "$BRANCH" "$REPO" /opt/hive
fi

say "Building (a few minutes on a small server)"
cd /opt/hive/app
npm ci --omit=dev --no-audit --no-fund --loglevel=error
(cd web && npm ci --no-audit --no-fund --loglevel=error && NODE_OPTIONS=--max-old-space-size=512 npm run build)
rm -rf web/node_modules   # only needed for the build
npm cache clean --force >/dev/null 2>&1 || true

say "Settings"
mkdir -p /etc/hive /var/lib/hive
chown hive:hive /var/lib/hive && chmod 700 /var/lib/hive
if [ ! -f /etc/hive/hive.env ]; then
  cat > /etc/hive/hive.env <<EOF
NODE_ENV=production
PORT=$PORT
DATA_DIR=/var/lib/hive
TRUST_PROXY=1
# Encrypts stored API keys. Never change or lose it.
HIVE_SECRET=$(openssl rand -base64 48 | tr -d '\n')
# Used once, to create the owner account in the browser.
SETUP_CODE=$(openssl rand -hex 12)
EOF
fi
chmod 600 /etc/hive/hive.env

cat > /etc/systemd/system/hive.service <<EOF
[Unit]
Description=Hive
After=network-online.target
Wants=network-online.target

[Service]
User=hive
Group=hive
WorkingDirectory=/opt/hive/app
EnvironmentFile=/etc/hive/hive.env
ExecStart=$NODE_BIN --disable-warning=ExperimentalWarning server/index.js
Restart=always
RestartSec=3
MemoryMax=450M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/hive

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q hive
systemctl restart hive

say "HTTPS with Caddy for $DOMAIN"
SITE="$DOMAIN, www.$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:$PORT {
		flush_interval -1
	}
}"
if grep -q "^$DOMAIN" /etc/caddy/Caddyfile 2>/dev/null; then
  : # already configured
elif grep -qE '^:80' /etc/caddy/Caddyfile 2>/dev/null; then
  echo "$SITE" > /etc/caddy/Caddyfile   # replace Ubuntu's placeholder page
else
  printf '\n%s\n' "$SITE" >> /etc/caddy/Caddyfile
fi
systemctl enable -q caddy
systemctl reload caddy 2>/dev/null || systemctl restart caddy

for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
  sleep 1
done
if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
  say "Hive is running"
else
  echo "Hive didn't start. See: sudo journalctl -u hive -n 50"
  exit 1
fi

cat <<EOF

  Open:        https://$DOMAIN  (once DNS points here and ports 80/443 are open)
  Setup code:  $(grep '^SETUP_CODE=' /etc/hive/hive.env | cut -d= -f2)
  Logs:        sudo journalctl -u hive -f
  Update:      run this script again

  Disk free:   $(free_mb) MB
EOF
