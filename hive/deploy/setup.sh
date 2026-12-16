#!/usr/bin/env bash
# Hive on one Ubuntu server: install it once, and from then on it keeps itself up to date.
#
#   sudo DOMAIN=hivedev.in bash setup.sh install   the first time (the Azure script runs this for you)
#   sudo bash setup.sh update                      what the server runs by itself every 5 minutes
#   sudo bash setup.sh status                      what is running, and the last updates
#
# Every update is built next to the running version, the database is backed up, then Hive switches over and is
# checked. If the new version doesn't come up, Hive goes back to the previous version and database, and that
# version isn't tried again. Nothing is ever built in place.
#   Code: /opt/hive/current   Data: /var/lib/hive   Logs: journalctl -u hive -f   Updates: /var/log/hive-update.log
set -euo pipefail

ROOT="${HIVE_ROOT:-/opt/hive}"
DATA="${HIVE_DATA:-/var/lib/hive}"
ENV_FILE="${HIVE_ENV_FILE:-/etc/hive/hive.env}"
LOG="${HIVE_LOG:-/var/log/hive-update.log}"
SYSTEMD="${HIVE_SYSTEMD_DIR:-/etc/systemd/system}"
CADDYFILE="${HIVE_CADDYFILE:-/etc/caddy/Caddyfile}"
SELF="${HIVE_SELF:-/usr/local/sbin/hive-setup}"
CMD="${1:-}"

say() { printf '%s  %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$LOG" >&2; }
die() { say "STOP: $*"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
mkdir -p "$(dirname "$ENV_FILE")" "$(dirname "$LOG")" "$ROOT/releases" "$ROOT/failed"

if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  . "$ENV_FILE"
fi
DOMAIN="${HIVE_DOMAIN:-${DOMAIN:-}}"
BRANCH="${HIVE_BRANCH:-claude/youthful-darwin-wijb7u}"
REPO="${HIVE_REPO:-https://github.com/Gurudeep306/hivedev.git}"
PORT="${HIVE_PORT:-4100}"

node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)'; }
healthy() { # healthy <commit>: Hive answers, and it is that version
  local body
  body="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null)" || return 1
  [ -z "${1:-}" ] || printf '%s' "$body" | grep -q "\"commit\":\"$1\""
}

write_unit() {
  cat > "$SYSTEMD/hive.service" <<EOF
[Unit]
Description=Hive ($DOMAIN)
After=network-online.target
Wants=network-online.target

[Service]
User=hive
Group=hive
WorkingDirectory=$ROOT/current/hive/apps/server
EnvironmentFile=$ROOT/current/.runenv
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=HIVE_ORIGIN=https://$DOMAIN
Environment=HIVE_DATA_DIR=$DATA
Environment=HIVE_WEB_DIR=$ROOT/current/hive/apps/web/dist
Environment=HIVE_BRIDGE_FILE=$ROOT/current/hive/apps/bridge/dist/hive-bridge.mjs
Environment=HIVE_TRUST_PROXY=1
Environment=HIVE_REPO=$REPO
Environment=HIVE_BRANCH=$BRANCH
Environment=HIVE_ROOT=$ROOT
ExecStart=$(command -v node) dist/index.js
Restart=always
RestartSec=3
MemoryMax=450M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
  cat > "$SYSTEMD/hive-update.service" <<EOF
[Unit]
Description=Hive: install a new version if there is one
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $SELF update
EOF
  cat > "$SYSTEMD/hive-update.timer" <<EOF
[Unit]
Description=Hive: look for a new version every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
RandomizedDelaySec=30

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
}

# Builds one commit into releases/<commit>. Prints nothing on success; the log says what happened.
build() {
  local sha="$1" dir="$ROOT/releases/$1" tmp="$ROOT/releases/.build-$1"
  [ -f "$dir/.built" ] && return 0
  rm -rf "$tmp"
  git init -q "$tmp"
  git -C "$tmp" fetch -q --depth 1 "$REPO" "$sha" || git -C "$tmp" fetch -q --depth 1 "$REPO" "$BRANCH"
  git -C "$tmp" checkout -q FETCH_HEAD
  [ "$(git -C "$tmp" rev-parse HEAD)" = "$sha" ] || { rm -rf "$tmp"; return 1; }
  (
    cd "$tmp/hive"
    export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 npm_config_store_dir=/var/cache/hive-pnpm
    PNPM="npx -y pnpm@10.28.0"
    command -v corepack >/dev/null && PNPM="corepack pnpm"
    $PNPM install --frozen-lockfile --reporter=silent >>"$LOG" 2>&1 || {
      # No ready-made SQLite build for this Node: compile it.
      apt-get install -y -qq build-essential python3 >/dev/null 2>&1
      $PNPM install --frozen-lockfile --reporter=silent >>"$LOG" 2>&1
    }
    NODE_OPTIONS=--max-old-space-size=768 $PNPM -r run build >>"$LOG" 2>&1
    test -f apps/server/dist/index.js && test -f apps/web/dist/index.html && test -f apps/bridge/dist/hive-bridge.mjs
  ) || { rm -rf "$tmp"; return 1; }
  printf 'HIVE_COMMIT=%s\n' "$sha" > "$tmp/.runenv"
  touch "$tmp/.built"
  rm -rf "$dir"
  mv "$tmp" "$dir"
}

switch_to() { ln -sfn "$1" "$ROOT/current.new" && mv -T "$ROOT/current.new" "$ROOT/current"; }

update() {
  exec 9>/run/hive-update.lock
  flock -n 9 || { say "Another update is running."; return 0; }
  local want have prev backup
  want="$(git ls-remote "$REPO" "refs/heads/$BRANCH" | cut -f1)"
  [ -n "$want" ] || { say "Couldn't reach GitHub; trying again later."; return 0; }
  have="$(sed -n 's/^HIVE_COMMIT=//p' "$ROOT/current/.runenv" 2>/dev/null || true)"
  if [ "$want" = "$have" ] && [ "${FORCE:-0}" != 1 ]; then
    healthy "" || { say "Hive isn't answering; restarting it."; systemctl restart hive 9>&-; }
    return 0
  fi
  [ -e "$ROOT/failed/$want" ] && [ "${FORCE:-0}" != 1 ] && return 0
  [ "$(df -Pm "$ROOT" | awk 'NR==2 {print $4}')" -ge 1500 ] || { prune 1; [ "$(df -Pm "$ROOT" | awk 'NR==2 {print $4}')" -ge 1500 ] || die "Less than 1.5 GB of disk free."; }

  say "New version ${want:0:7} (running: ${have:0:7}). Building next to the running one…"
  if ! build "$want"; then say "Version ${want:0:7} didn't build. Staying on ${have:0:7}."; touch "$ROOT/failed/$want"; return 1; fi

  prev="$(readlink "$ROOT/current" 2>/dev/null || true)"
  backup=""
  if [ -f "$DATA/hive.db" ] && [ -n "$prev" ]; then
    mkdir -p "$DATA/update-backups"
    backup="$DATA/update-backups/before-${want:0:7}.db"
    (cd "$prev/hive/apps/server" && node scripts/hive-db.mjs backup "$DATA/hive.db" "$backup" >>"$LOG" 2>&1) || die "Couldn't back up the database; not updating."
    chown hive:hive "$backup"
    ls -1t "$DATA"/update-backups/*.db 2>/dev/null | tail -n +6 | xargs -r rm -f
  fi

  switch_to "$ROOT/releases/$want"
  write_unit
  systemctl enable -q hive 9>&-
  systemctl restart hive 9>&-
  for _ in $(seq 1 60); do healthy "$want" && break; sleep 2; done
  if healthy "$want"; then
    say "Version ${want:0:7} is live."
    install -m 755 "$ROOT/current/hive/deploy/setup.sh" "$SELF"
    prune 3
    return 0
  fi

  say "Version ${want:0:7} didn't start. Going back to ${have:0:7}."
  journalctl -u hive -n 40 --no-pager >>"$LOG" 2>&1 || true
  touch "$ROOT/failed/$want"
  [ -n "$prev" ] || die "There is no earlier version to go back to. See $LOG."
  systemctl stop hive 9>&-
  [ -n "$backup" ] && { cp "$backup" "$DATA/hive.db"; rm -f "$DATA/hive.db-wal" "$DATA/hive.db-shm"; chown hive:hive "$DATA/hive.db"; }
  switch_to "$prev"
  systemctl restart hive 9>&-
  for _ in $(seq 1 60); do healthy "$have" && break; sleep 2; done
  healthy "$have" && say "Back on ${have:0:7}." || say "The earlier version isn't answering either. See $LOG."
  return 1
}

prune() { # keep the newest $1 releases, never the running one
  local cur; cur="$(readlink "$ROOT/current" 2>/dev/null || true)"
  ls -1dt "$ROOT"/releases/*/ 2>/dev/null | sed 's:/$::' | tail -n +"$(( $1 + 1 ))" | while read -r d; do [ "$d" = "$cur" ] || rm -rf "$d"; done
}

install_all() {
  [ -n "$DOMAIN" ] || die "Say which address: sudo DOMAIN=hivedev.in bash setup.sh install"
  printf 'HIVE_DOMAIN=%q\nHIVE_BRANCH=%q\nHIVE_REPO=%q\nHIVE_PORT=%q\n' "$DOMAIN" "$BRANCH" "$REPO" "$PORT" > "$ENV_FILE"
  say "Installing Hive for https://$DOMAIN"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq git curl ca-certificates caddy util-linux >/dev/null
  if ! node_ok; then
    say "Installing Node 22"
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y -qq nodejs >/dev/null
    node_ok || die "Node 22.13 or newer didn't install."
  fi
  # Small servers need swap for the build.
  if ! swapon --show | grep -q . && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 3000000 ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  id hive >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin hive
  mkdir -p "$DATA" && chown hive:hive "$DATA" && chmod 700 "$DATA"

  # HTTPS: Caddy gets the certificate by itself once the address points here.
  if ! grep -q '# hive:site' "$CADDYFILE" 2>/dev/null; then
    [ -f "$CADDYFILE" ] && cp "$CADDYFILE" "$CADDYFILE.before-hive"
    cat > "$CADDYFILE" <<EOF
# hive:site
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:$PORT {
		flush_interval -1
	}
}

www.$DOMAIN {
	redir https://$DOMAIN{uri} 308
}
EOF
    systemctl reload caddy 2>/dev/null || systemctl restart caddy
  fi

  install -m 755 "$0" "$SELF"
  FORCE=1 update || die "The first install didn't finish. See $LOG."
  write_unit
  systemctl enable -q --now hive-update.timer
  local code; code="$(cat "$DATA/setup-code" 2>/dev/null || echo 'already used')"
  say "Hive is installed and updates itself every 5 minutes."
  printf '\n  Address:     https://%s  (works once the DNS points here)\n  Setup code:  %s\n\n' "$DOMAIN" "$code"
}

status() {
  echo "Address:  https://$DOMAIN"
  echo "Running:  $(sed -n 's/^HIVE_COMMIT=//p' "$ROOT/current/.runenv" 2>/dev/null | cut -c1-7) ($(systemctl is-active hive 2>/dev/null))"
  echo "Updates:  $(systemctl is-active hive-update.timer 2>/dev/null), every 5 minutes"
  echo "Disk:     $(df -Pm "$ROOT" | awk 'NR==2 {print $4}') MB free"
  echo; tail -n 8 "$LOG" 2>/dev/null || true
}

case "$CMD" in
  install) install_all ;;
  update) update ;;
  status) status ;;
  *) echo "Usage: sudo bash $0 install|update|status"; exit 2 ;;
esac
