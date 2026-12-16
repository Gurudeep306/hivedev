#!/usr/bin/env bash
# Builds the Hive image and checks it end to end: health, web app, Bridge file, terms cards, first setup,
# sign-in after a restart (data kept in the volume), the health check, and docker compose.
#   bash deploy/test/docker.sh            (from hive/; needs Docker)
# Behind a TLS-re-signing proxy, pass its CA: CA_FILE=/path/ca.pem bash deploy/test/docker.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
IMG=hive:dockertest NAME=hive-dockertest VOL=hive-dockertest-data PORT=${PORT:-4290} B="http://localhost:${PORT:-4290}"
pass=0; fail=0; ok() { if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }
cleanup() { docker rm -f $NAME >/dev/null 2>&1; docker volume rm $VOL >/dev/null 2>&1; HIVE_IMAGE=$IMG HIVE_PORT=$((PORT+1)) docker compose -p hive-dockertest down -v >/dev/null 2>&1; }
trap cleanup EXIT; cleanup

extra=(); [ -n "${CA_FILE:-}" ] && extra=(--network host --secret "id=ca,src=$CA_FILE" --build-arg "https_proxy=${HTTPS_PROXY:-}" --build-arg "HTTPS_PROXY=${HTTPS_PROXY:-}")
sha=$(git rev-parse HEAD 2>/dev/null || echo test)
ok "image builds" "docker build -q ${extra[*]} --build-arg HIVE_COMMIT=$sha -t $IMG . >/dev/null"
docker run -d --name $NAME -p $PORT:4100 -v $VOL:/data -e HIVE_ORIGIN=$B $IMG >/dev/null
for _ in $(seq 30); do curl -fs $B/api/health >/dev/null && break; sleep 1; done
ok "health shows the commit" "curl -fs $B/api/health | grep -q '\"commit\":\"$sha\"'"
ok "web app is served" "curl -fs $B/ | grep -q '<title>'"
asset=$(curl -fs $B/ | grep -o '/assets/[^\"]*\.js' | head -1)
ok "web assets are served" "[ -n '$asset' ] && curl -fs -o /dev/null $B$asset"
bridge_ok() { local f; f=$(mktemp); curl -fs -o "$f" $B/bridge/hive-bridge.mjs && sed -n 1p "$f" | grep -q node; }
ok "Bridge file is served" bridge_ok
ok "runs as a non-root user" "[ \"\$(docker exec $NAME id -u)\" != 0 ]"
code=$(docker exec $NAME cat /data/setup-code)
jar=$(mktemp)
post() { curl -fs -c "$jar" -b "$jar" -H 'x-hive: 1' -H 'content-type: application/json' "$B$1" -d "$2"; }
setup_ok() { post /api/setup "{\"setupCode\":\"$code\",\"username\":\"owner\",\"displayName\":\"Owner\",\"password\":\"docker-test-password-1\"}" | grep -q recoveryCodes; }
terms_ok() { curl -fs -b "$jar" -H 'x-hive: 1' $B/api/catalog | grep -q '"checkedOn"'; }
login_ok() { rm -f "$jar"; post /api/auth/login '{"username":"owner","password":"docker-test-password-1"}' | grep -q '"ok":true'; }
ok "first setup works" setup_ok
ok "terms cards load" terms_ok
docker restart $NAME >/dev/null; for _ in $(seq 30); do curl -fs $B/api/health >/dev/null && break; sleep 1; done
ok "data survives a restart" login_ok
for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' $NAME)" = healthy ] && break; sleep 1; done
ok "health check reports healthy" "[ \"\$(docker inspect -f '{{.State.Health.Status}}' $NAME)\" = healthy ]"
HIVE_IMAGE=$IMG HIVE_PORT=$((PORT+1)) docker compose -p hive-dockertest up -d --no-build >/dev/null 2>&1
for _ in $(seq 30); do curl -fs http://localhost:$((PORT+1))/api/health >/dev/null && break; sleep 1; done
ok "docker compose starts it" "curl -fs http://localhost:$((PORT+1))/api/health | grep -q '\"ok\":true'"
echo "$pass passed, $fail failed"; [ $fail = 0 ]
