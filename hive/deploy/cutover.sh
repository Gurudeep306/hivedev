#!/usr/bin/env bash
# Moves hivedev.in from the old Hive to the new one, with a way back for 14 days.
#
#   sudo bash /opt/hive-new/hive/deploy/cutover.sh --check      only checks; changes nothing
#   sudo bash /opt/hive-new/hive/deploy/cutover.sh              the switch
#   sudo bash /opt/hive-new/hive/deploy/cutover.sh --rollback   back to the old Hive on hivedev.in
#   sudo bash /opt/hive-new/hive/deploy/cutover.sh --finish     after 14 days: remove the old Hive (its archive stays)
#
# Every step is checked. If one fails, what was changed is put back.
set -euo pipefail

DOMAIN="${DOMAIN:-hivedev.in}"
PREVIEW="${PREVIEW:-new.hivedev.in}"
CODE="${CODE:-/opt/hive-new}"
DATA="${DATA:-/var/lib/hive-new}"
NEW_SERVICE="${NEW_SERVICE:-hive-new}"
OLD_SERVICE="${OLD_SERVICE:-hive}"
OLD_CODE="${OLD_CODE:-/opt/hive}"
OLD_DATA="${OLD_DATA:-/var/lib/hive}"
ENV_FILE="${ENV_FILE:-/etc/hive/hive-new.env}"
UNIT="${UNIT:-/etc/systemd/system/$NEW_SERVICE.service}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
BACKUPS="${BACKUPS:-/var/backups/hive}"
STATE="$BACKUPS/cutover.json"
KEEP_DAYS=14
# Tests run without real certificates: they check the new Hive directly instead of through Caddy.
CHECK_VIA_CADDY="${CHECK_VIA_CADDY:-1}"

MODE="${1:-}"
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✕\033[0m %s\n' "$*"; }
die() { bad "$*"; exit 1; }
free_mb() { df -Pm "$(dirname "$BACKUPS")" | awk 'NR==2 {print $4}'; }
SERVER="$CODE/hive/apps/server"
node_bin() { sed -n 's/^ExecStart=\([^ ]*\) .*/\1/p' "$UNIT" | head -1; }
NODE="$(node_bin 2>/dev/null || true)"; NODE="${NODE:-$(command -v node || true)}"
PORT="$(sed -n 's/^Environment=PORT=//p' "$UNIT" 2>/dev/null | head -1)"; PORT="${PORT:-4101}"
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
stamp() { date -u +%Y%m%d-%H%M%S; }

# ── Pieces ──
health() { # $1: the address the new Hive should answer for
  local url="http://127.0.0.1:$PORT"
  for _ in $(seq 1 40); do curl -fsS "$url/api/health" >/dev/null 2>&1 && break; sleep 1; done
  curl -fsS "$url/api/setup" 2>/dev/null | grep -q "\"rpId\":\"$1\""
}
via_caddy() { # The domain, through Caddy, must answer as the new Hive under the new address.
  [ "$CHECK_VIA_CADDY" = 1 ] || return 0
  for _ in $(seq 1 20); do
    curl -fsS --max-time 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/setup" 2>/dev/null | grep -q "\"rpId\":\"$DOMAIN\"" && return 0
    sleep 1
  done
  return 1
}
set_origin() { # $1: domain
  sed -i "s|^Environment=HIVE_ORIGIN=.*|Environment=HIVE_ORIGIN=https://$1|; s|^Description=Hive .*|Description=Hive ($1)|" "$UNIT"
  sed -i "s|^HIVE_DOMAIN=.*|HIVE_DOMAIN=$1|" "$ENV_FILE"
  systemctl daemon-reload
  systemctl restart "$NEW_SERVICE"
}
caddy_reload() { caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 && { systemctl reload caddy 2>/dev/null || systemctl restart caddy; }; }
json_get() { sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" "$STATE" | head -1; }

preflight() {
  say "Checking"
  local fail=0
  [ -f "$UNIT" ] && [ -f "$ENV_FILE" ] || { bad "The new Hive isn't installed with the current installer. Run install.sh (or install-preview.sh) once more first."; return 1; }
  systemctl is-active -q "$NEW_SERVICE" && ok "The new Hive is running" || { bad "The new Hive ($NEW_SERVICE) isn't running"; fail=1; }
  curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && ok "It answers on port $PORT" || { bad "It doesn't answer on port $PORT"; fail=1; }
  [ -x "$NODE" ] && [ -f "$SERVER/scripts/hive-db.mjs" ] && [ -f "$CODE/hive/deploy/caddy-cutover.mjs" ] && ok "Tools are there" || { bad "The new Hive's code is older than this script. Run the installer again first."; fail=1; }
  grep -q '^Environment=HIVE_ORIGIN=' "$UNIT" || { bad "The service file has no HIVE_ORIGIN line"; fail=1; }
  [ -f "$CADDYFILE" ] && ok "Caddy's settings: $CADDYFILE" || { bad "No Caddyfile at $CADDYFILE"; fail=1; }
  if [ -f "$CADDYFILE" ] && [ -x "$NODE" ]; then
    local trial; trial="$(mktemp)"; cp "$CADDYFILE" "$trial"
    if "$NODE" "$CODE/hive/deploy/caddy-cutover.mjs" "$trial" "$DOMAIN" "$PREVIEW" "$PORT" 2>/dev/null && caddy validate --config "$trial" --adapter caddyfile >/dev/null 2>&1; then ok "The new Caddy settings are valid"; else bad "The new Caddy settings wouldn't be valid (nothing was changed)"; fail=1; fi
    rm -f "$trial"
  fi
  if [ -x "$NODE" ] && [ -f "$DATA/hive.db" ]; then
    local locked; locked="$(cd "$SERVER" && "$NODE" scripts/hive-db.mjs locked "$DATA/hive.db" 2>&1)" && ok "Nobody has passkey-locked keys" || {
      bad "Passkey-locked keys can only be opened on the address where they were locked:"; printf '      %s\n' "$locked"
      bad "Unlock them in Keyring (turn the lock off for each key) on https://$PREVIEW, then run this again."; fail=1; }
  fi
  [ "$(free_mb)" -ge 300 ] && ok "$(free_mb) MB free for backups" || { bad "Less than 300 MB free"; fail=1; }
  if systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then ok "The old Hive ($OLD_SERVICE) is $(systemctl is-active "$OLD_SERVICE" 2>/dev/null || true)"; else ok "No old Hive service found: nothing to archive"; fi
  return $fail
}

# ── Modes ──
check() { preflight && { say "Ready"; echo "  Nothing was changed. Run the same command without --check to switch $DOMAIN to the new Hive."; }; }

switch() {
  if [ -f "$STATE" ] && [ "$(json_get state)" = switched ]; then
    echo "$DOMAIN already points to the new Hive (since $(json_get at)). To go back: --rollback"; exit 0
  fi
  preflight || die "Fix the above, then run again. Nothing was changed."
  local t; t="$(stamp)"
  mkdir -p "$BACKUPS" && chmod 700 "$BACKUPS"

  say "Backing up the new Hive"
  local nb="$BACKUPS/pre-cutover-$t"; mkdir -p "$nb"
  (cd "$SERVER" && "$NODE" scripts/hive-db.mjs backup "$DATA/hive.db" "$nb/hive.db") >/dev/null || die "The backup failed. Nothing was changed."
  cp -a "$DATA/instance.key" "$nb/" 2>/dev/null || true
  cp -a "$UNIT" "$ENV_FILE" "$nb/"
  chmod -R go-rwx "$nb"
  ok "$nb"

  local caddy_bak="$CADDYFILE.pre-cutover-$t" archive=""
  undo() {
    bad "Something failed: putting everything back"
    [ -f "$caddy_bak" ] && cp -a "$caddy_bak" "$CADDYFILE" && caddy_reload || true
    set_origin "$PREVIEW" || true
    if systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then systemctl enable -q "$OLD_SERVICE" 2>/dev/null || true; systemctl start "$OLD_SERVICE" || true; fi
    die "Nothing is switched. $DOMAIN shows the old Hive again. Logs: journalctl -u $NEW_SERVICE -n 50"
  }

  if systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then
    say "Archiving the old Hive"
    systemctl stop "$OLD_SERVICE" || true
    systemctl disable -q "$OLD_SERVICE" 2>/dev/null || true
    archive="$BACKUPS/old-hive-$t.tar.gz"
    local parts=(); for p in "$OLD_DATA" "$OLD_CODE"; do [ -e "$p" ] && parts+=("$p"); done
    if [ ${#parts[@]} -gt 0 ]; then
      tar --exclude='node_modules' -czf "$archive" "${parts[@]}" 2>/dev/null || { systemctl enable -q "$OLD_SERVICE"; systemctl start "$OLD_SERVICE"; die "The archive failed. The old Hive is running again; nothing else changed."; }
      chmod 400 "$archive"
      ok "$archive (root only). The old files stay in place until --finish."
    else archive=""; ok "No old files found to archive"; fi
  fi
  trap undo ERR

  say "Pointing the new Hive at $DOMAIN"
  set_origin "$DOMAIN"
  health "$DOMAIN" || { trap - ERR; undo; }
  ok "It runs as https://$DOMAIN"

  say "Caddy"
  cp -a "$CADDYFILE" "$caddy_bak"
  "$NODE" "$CODE/hive/deploy/caddy-cutover.mjs" "$CADDYFILE" "$DOMAIN" "$PREVIEW" "$PORT"
  caddy_reload || { trap - ERR; undo; }
  ok "$DOMAIN → the new Hive; $PREVIEW keeps Bridges and webhooks, and sends people to $DOMAIN"
  ok "Old settings saved: $caddy_bak"

  say "Confirming through Caddy"
  via_caddy || { trap - ERR; undo; }
  ok "https://$DOMAIN answers as the new Hive"
  trap - ERR

  local until; until="$(date -u -d "+$KEEP_DAYS days" +%Y-%m-%dT%H:%M:%SZ)"
  cat > "$STATE" <<JSON
{ "state": "switched", "at": "$(now)", "rollbackUntil": "$until", "domain": "$DOMAIN", "preview": "$PREVIEW", "caddyBackup": "$caddy_bak", "newBackup": "$nb", "oldArchive": "$archive" }
JSON
  chmod 600 "$STATE"
  say "Done: $DOMAIN is the new Hive"
  cat <<EOF

  Next (only you can do these):
   1. Open https://$DOMAIN and sign in with your password. Passkeys made for $PREVIEW don't work here:
      Settings → Passkeys → Add passkey, then remove the old ones.
   2. Control Room → GitHub → "GitHub App addresses": copy the Setup URL and Callback URL into the app's settings on GitHub.
      (Hive already moved the webhook.)
   3. On your phone, install the app again from https://$DOMAIN.
  Paired Bridges keep working and switch to $DOMAIN by themselves on their next connection.

  Way back until $until:   sudo bash $CODE/hive/deploy/cutover.sh --rollback
  After that, tidy up:      sudo bash $CODE/hive/deploy/cutover.sh --finish
EOF
}

rollback() {
  [ -f "$STATE" ] && [ "$(json_get state)" = switched ] || die "There's no cut-over to undo."
  local caddy_bak; caddy_bak="$(json_get caddyBackup)"
  [ -f "$caddy_bak" ] || die "The saved Caddy settings ($caddy_bak) are gone; put the old $DOMAIN block back by hand."
  say "Going back to the old Hive on $DOMAIN"
  cp -a "$caddy_bak" "$CADDYFILE"
  caddy_reload || die "Caddy refused its old settings. They are in $CADDYFILE; check them with: caddy validate --config $CADDYFILE"
  ok "Caddy: old settings back"
  set_origin "$PREVIEW"
  health "$PREVIEW" && ok "The new Hive is back at https://$PREVIEW (with everything made meanwhile)" || bad "The new Hive didn't come back; see journalctl -u $NEW_SERVICE -n 50"
  if systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then systemctl enable -q "$OLD_SERVICE"; systemctl start "$OLD_SERVICE"; ok "The old Hive is running again"; fi
  sed -i 's/"state": "switched"/"state": "rolled-back"/' "$STATE"
  say "Rolled back"
  echo "  To switch again later, run cutover.sh with no option."
}

finish() {
  [ -f "$STATE" ] && [ "$(json_get state)" = switched ] || die "Nothing to finish: the switch hasn't happened (or was rolled back)."
  local until; until="$(json_get rollbackUntil)"
  if [ "$(date -u +%s)" -lt "$(date -u -d "$until" +%s)" ] && [ "${2:-}" != "--force" ]; then
    die "The way back stays open until $until. Run this after that (or add --force)."
  fi
  local archive; archive="$(json_get oldArchive)"
  if [ -n "$archive" ]; then tar -tzf "$archive" >/dev/null || die "The archive $archive can't be read; keeping the old Hive's files."; fi
  say "Removing the old Hive (the archive stays)"
  if systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then
    local unitfile user; unitfile="$(systemctl show -p FragmentPath --value "$OLD_SERVICE")"; user="$(systemctl show -p User --value "$OLD_SERVICE")"
    systemctl stop "$OLD_SERVICE" 2>/dev/null || true; systemctl disable -q "$OLD_SERVICE" 2>/dev/null || true
    [ -n "$unitfile" ] && [ -f "$unitfile" ] && rm -f "$unitfile"
    systemctl daemon-reload
    ok "Service $OLD_SERVICE removed"
    if [ -n "$user" ] && [ "$user" = "$OLD_SERVICE" ] && id "$user" >/dev/null 2>&1; then userdel "$user" 2>/dev/null && ok "System user $user removed"; fi
  fi
  for p in "$OLD_CODE" "$OLD_DATA"; do [ -e "$p" ] && rm -rf "$p" && ok "$p removed"; done
  sed -i 's/"state": "switched"/"state": "finished"/' "$STATE"
  say "Finished"
  [ -n "$archive" ] && echo "  The old Hive's archive: $archive (keep it, or copy it to your computer and delete it here)."
}

case "$MODE" in
  --check) check ;;
  "") switch ;;
  --rollback) rollback ;;
  --finish) finish "$@" ;;
  *) echo "Usage: cutover.sh [--check | --rollback | --finish [--force]]"; exit 2 ;;
esac
