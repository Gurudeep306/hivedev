#!/usr/bin/env bash
# The cut-over dry run, inside a throwaway Ubuntu container with real Caddy (local certificates) and a stand-in systemctl.
# Started by dryrun.sh. Each step prints PASS or FAIL; the exit code is the number of failures.
set -uo pipefail
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
NODE=/opt/node22/bin/node
CUT="bash /opt/hive-new/hive/deploy/cutover.sh"
cp /opt/hive-new/hive/deploy/test/systemctl /usr/local/bin/systemctl
export PATH="/opt/node22/bin:$PATH"
fails=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; fails=$((fails + 1)); }
expect() { local what="$1"; shift; if "$@"; then pass "$what"; else fail "$what"; fi; }
get() { curl -sS --max-time 5 --resolve "$1:443:127.0.0.1" "https://$1$2"; }
code() { curl -sS -o /dev/null -w '%{http_code}' --max-time 5 --resolve "$1:443:127.0.0.1" -X "${3:-GET}" "https://$1$2"; }
loc() { curl -sS -o /dev/null -w '%{redirect_url}' --max-time 5 --resolve "$1:443:127.0.0.1" "https://$1$2"; }

# ── The server as it is today ──
mkdir -p /etc/caddy /etc/hive /var/lib/hive /opt/hive /var/lib/hive-new
useradd --system hive; useradd --system hive-new
cp /opt/hive-new/hive/deploy/test/old-hive.mjs /opt/hive/server.mjs; echo old-data > /var/lib/hive/hive.db
cat > /etc/systemd/system/hive.service <<EOF
[Service]
User=hive
ExecStart=$NODE /opt/hive/server.mjs
EOF
cat > /etc/systemd/system/hive-new.service <<EOF
[Unit]
Description=Hive (new.hivedev.in)
[Service]
User=hive-new
WorkingDirectory=/opt/hive-new/hive/apps/server
Environment=NODE_ENV=production
Environment=PORT=4101
Environment=HOST=127.0.0.1
Environment=HIVE_ORIGIN=https://new.hivedev.in
Environment=HIVE_DATA_DIR=/var/lib/hive-new
Environment=HIVE_TRUST_PROXY=1
ExecStart=$NODE dist/index.js
EOF
cat > /etc/systemd/system/caddy.service <<EOF
[Service]
ExecStart=/usr/bin/caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
EOF
printf 'HIVE_DOMAIN=new.hivedev.in\nHIVE_BRANCH_SAVED=x\nHIVE_REPO_SAVED=x\nHIVE_PORT_SAVED=4101\n' > /etc/hive/hive-new.env
cat > /etc/caddy/Caddyfile <<'EOF'
{
	local_certs
	skip_install_trust
}

hivedev.in, www.hivedev.in {
	encode gzip
	reverse_proxy 127.0.0.1:3000
}

new.hivedev.in {
	encode gzip
	reverse_proxy 127.0.0.1:4101 {
		flush_interval -1
	}
}
EOF
systemctl start hive; systemctl enable hive; systemctl start hive-new; systemctl start caddy
for _ in $(seq 1 60); do [ -f /root/.local/share/caddy/pki/authorities/local/root.crt ] && curl -fsS http://127.0.0.1:4101/api/health >/dev/null 2>&1 && break; sleep 0.5; done
export CURL_CA_BUNDLE=/root/.local/share/caddy/pki/authorities/local/root.crt
for _ in $(seq 1 40); do [ "$(get hivedev.in /x 2>/dev/null)" = '{"old":true}' ] && break; sleep 0.5; done
expect "before: hivedev.in is the old Hive" test "$(get hivedev.in /api/setup)" = '{"old":true}'
expect "before: new.hivedev.in is the new Hive" grep -q '"rpId":"new.hivedev.in"' <(get new.hivedev.in /api/setup)

# ── Someone has passkey-locked keys: the check refuses ──
SC="$(cat /var/lib/hive-new/setup-code)"
curl -fsS -o /dev/null -H 'x-hive: 1' -H 'content-type: application/json' -H 'origin: https://new.hivedev.in' --resolve new.hivedev.in:443:127.0.0.1 \
  -d "{\"setupCode\":\"$SC\",\"username\":\"gurudeep\",\"displayName\":\"G\",\"password\":\"correct horse battery staple\"}" https://new.hivedev.in/api/setup
sql() { (cd /opt/hive-new/hive/apps/server && $NODE -e "const D=require('better-sqlite3'); new D('/var/lib/hive-new/hive.db').exec(process.argv[1])" "$1"); }
sql "insert into vault_items (id,user_id,name,kind,sealed,locked,created_at,updated_at) select 'v1', id, 'k', 'api-key', x'00', 1, 0, 0 from users"
out="$($CUT --check 2>&1)"; rc=$?
expect "check refuses while keys are passkey-locked" test $rc -ne 0
expect "…and names who has them" grep -q 'gurudeep: 1 locked key' <<<"$out"
sql "update vault_items set locked = 0"
out="$($CUT --check 2>&1)"; rc=$?
expect "check passes once they're unlocked" test $rc -eq 0
[ $rc -eq 0 ] || echo "$out"
expect "check changed nothing" grep -q '127.0.0.1:3000' /etc/caddy/Caddyfile

# ── A failure half-way puts everything back ──
mkdir -p /tmp/broken; printf '#!/bin/sh\ncase "$*" in *--resolve*) exit 7 ;; esac\nexec /usr/bin/curl "$@"\n' > /tmp/broken/curl; chmod +x /tmp/broken/curl
out="$(PATH="/tmp/broken:$PATH" $CUT 2>&1)"; rc=$?
expect "a failed confirmation stops the switch" test $rc -ne 0
expect "…and says it put everything back" grep -q 'putting everything back' <<<"$out"
sleep 1
expect "…hivedev.in is the old Hive again" test "$(get hivedev.in /api/setup)" = '{"old":true}'
expect "…the new Hive is back on new.hivedev.in" grep -q '"rpId":"new.hivedev.in"' <(get new.hivedev.in /api/setup)
expect "…the old service is running" systemctl is-active -q hive

# ── The switch ──
out="$($CUT 2>&1)"; rc=$?
expect "the switch succeeds" test $rc -eq 0
[ $rc -eq 0 ] || echo "$out"
expect "hivedev.in is the new Hive, under its own name" grep -q '"rpId":"hivedev.in"' <(get hivedev.in /api/setup)
expect "www.hivedev.in goes to hivedev.in" test "$(loc www.hivedev.in /runs?x=1)" = "https://hivedev.in/runs?x=1"
expect "new.hivedev.in sends people to hivedev.in" test "$(loc new.hivedev.in /settings)" = "https://hivedev.in/settings"
expect "new.hivedev.in still takes Bridge pairing" test "$(code new.hivedev.in /api/bridge/pair POST)" = 400
expect "new.hivedev.in still takes GitHub webhooks" test "$(code new.hivedev.in /api/github/webhook POST)" = 403
expect "the old Hive is stopped" bash -c '! systemctl is-active -q hive'
newest() { ls -t /var/backups/hive/old-hive-*.tar.gz | head -1; }
expect "its archive exists, root-only" test "$(stat -c %a "$(newest)")" = 400
expect "the archive holds the old data" bash -c "tar -tzf '$(newest)' | grep -q var/lib/hive/hive.db"
expect "the new Hive was backed up first" bash -c 'ls /var/backups/hive/pre-cutover-*/hive.db >/dev/null'
expect "the installer's settings now say hivedev.in" grep -q '^HIVE_DOMAIN=hivedev.in' /etc/hive/hive-new.env
expect "a second run changes nothing" grep -q 'already points to the new Hive' <($CUT 2>&1)
expect "finish refuses inside the 14 days" bash -c "! $CUT --finish >/dev/null 2>&1"

# ── The way back ──
out="$($CUT --rollback 2>&1)"; rc=$?
expect "rollback succeeds" test $rc -eq 0
[ $rc -eq 0 ] || echo "$out"
sleep 1
expect "hivedev.in is the old Hive again" test "$(get hivedev.in /api/setup)" = '{"old":true}'
expect "the new Hive is back on new.hivedev.in, with its data" bash -c "curl -sS --resolve new.hivedev.in:443:127.0.0.1 https://new.hivedev.in/api/setup | grep -q '\"needsSetup\":false,.*\"rpId\":\"new.hivedev.in\"'"

# ── Again, then tidy up ──
expect "switching again works" bash -c "$CUT >/dev/null 2>&1"
expect "hivedev.in is the new Hive" grep -q '"rpId":"hivedev.in"' <(get hivedev.in /api/setup)
out="$($CUT --finish --force 2>&1)"; rc=$?
expect "finish (forced) succeeds" test $rc -eq 0
[ $rc -eq 0 ] || echo "$out"
expect "the old code and data are gone" bash -c '[ ! -e /opt/hive ] && [ ! -e /var/lib/hive ]'
expect "the old service and its user are gone" bash -c '! systemctl cat hive >/dev/null 2>&1 && ! id hive >/dev/null 2>&1'
expect "the archives stay" bash -c 'ls /var/backups/hive/old-hive-*.tar.gz >/dev/null'
expect "the new Hive keeps running" grep -q '"rpId":"hivedev.in"' <(get hivedev.in /api/setup)

echo "── $fails failed"
exit $fails
