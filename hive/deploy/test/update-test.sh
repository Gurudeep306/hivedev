#!/usr/bin/env bash
# Inside a throwaway Ubuntu container: setup.sh's update path, end to end, with a real build.
#   install: first version goes live · update: a new commit goes live, the database is backed up first
#   broken: a version that won't start is rolled back, with the database, and isn't tried again
set -uo pipefail
export PATH="/opt/node22/bin:$PATH" NODE_EXTRA_CA_CERTS=/ca.crt
cp /opt/src/hive/deploy/test/systemctl /usr/local/bin/systemctl && chmod +x /usr/local/bin/systemctl
useradd --system hive 2>/dev/null; mkdir -p /var/lib/hive && chown hive /var/lib/hive
git config --global user.email t@t && git config --global user.name t && git config --global init.defaultBranch main
git clone -q --bare /opt/src /srv/hive.git
git clone -q /srv/hive.git /work && git -C /work checkout -q -b live
git -C /work push -q origin live
mkdir -p /etc/hive /usr/local/sbin
printf 'HIVE_DOMAIN=hive.test\nHIVE_BRANCH=live\nHIVE_REPO=/srv/hive.git\nHIVE_PORT=4100\n' > /etc/hive/hive.env
S=/opt/src/hive/deploy/setup.sh
pass=0; fail=0; ok() { if eval "$2"; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1"; fail=$((fail+1)); fi; }
commit() { curl -fsS http://127.0.0.1:4100/api/health | sed -n 's/.*"commit":"\([0-9a-f]*\)".*/\1/p' | grep . || echo none; }

FORCE=1 bash $S update; echo "exit $?"
v1=$(git -C /work rev-parse HEAD)
ok "first version is live" '[ "$(commit)" = "$v1" ]'
ok "setup code written" '[ -s /var/lib/hive/setup-code ]'
ok "updater installed itself" '[ -x /usr/local/sbin/hive-setup ]'
bash $S update; ok "nothing new: no rebuild" '[ "$(ls /opt/hive/releases | wc -l)" = 1 ]'

echo "// update $(date +%s)" >> /work/hive/apps/server/src/routes/health.ts
git -C /work commit -qam "v2" && git -C /work push -q origin live
v2=$(git -C /work rev-parse HEAD)
bash $S update; echo "exit $?"
ok "new version is live" '[ "$(commit)" = "$v2" ]'
ok "database backed up first" 'ls /var/lib/hive/update-backups/before-${v2:0:7}.db'

sed -i '1i throw new Error("boom: broken on purpose");' /work/hive/apps/server/src/index.ts
git -C /work commit -qam "v3 broken" && git -C /work push -q origin live
v3=$(git -C /work rev-parse HEAD)
bash $S update; echo "exit $? (1 expected)"
ok "broken version rolled back" '[ "$(commit)" = "$v2" ]'
ok "marked as failed" '[ -e /opt/hive/failed/$v3 ]'
ok "current points at v2" '[ "$(readlink /opt/hive/current)" = /opt/hive/releases/$v2 ]'
bash $S update; ok "failed version not retried" '[ "$(commit)" = "$v2" ] && ! grep -q "New version ${v3:0:7}.*" <(tail -n 1 /var/log/hive-update.log)'

git -C /work revert --no-edit HEAD >/dev/null && git -C /work push -q origin live
v4=$(git -C /work rev-parse HEAD)
bash $S update; ok "a fix after a failure goes live" '[ "$(commit)" = "$v4" ]'
bash $S status
echo "RESULT $pass passed, $fail failed"
