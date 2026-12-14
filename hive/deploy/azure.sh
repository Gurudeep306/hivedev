#!/usr/bin/env bash
# Creates Hive's server on Azure and installs Hive on it. Paste into Azure Cloud Shell (Bash):
#
#   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/azure.sh | bash
#
# It makes one small Ubuntu server (its own resource group "hive", so nothing else in your account is touched),
# opens only the web ports, and installs Hive, which from then on updates itself. At the end it shows the address
# to put in your DNS and Hive's one-time setup code. Safe to run again: it reuses what is already there.
# Read whole before running, so a command reading the input can't eat the rest of a piped script.
{
set -euo pipefail
DOMAIN="${DOMAIN:-hivedev.in}"
BRANCH="${HIVE_BRANCH:-claude/youthful-darwin-wijb7u}"
RG="${RG:-hive}"
NAME="${NAME:-hive}"
RAW="https://raw.githubusercontent.com/Gurudeep306/hivedev/$BRANCH/hive/deploy"
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

az account show -o none 2>/dev/null || { echo "Open this in Azure Cloud Shell (the >_ button at the top of portal.azure.com)."; exit 1; }
# Use the student subscription when there is one.
SUB="$(az account list --query "[?contains(name, 'Students') && state=='Enabled'].id | [0]" -o tsv)"
[ -n "$SUB" ] && az account set --subscription "$SUB"
say "Subscription: $(az account show --query name -o tsv)"

if az vm show -g "$RG" -n "$NAME" -o none 2>/dev/null; then
  say "The server \"$NAME\" already exists; using it."
else
  # Student subscriptions only allow some regions: start with the one your other server uses.
  HERE="$(az vm list --query '[0].location' -o tsv 2>/dev/null || true)"
  REGIONS="${LOCATION:-$HERE centralindia southindia eastasia southeastasia}"
  INIT="$(mktemp)"
  cat > "$INIT" <<EOF
#cloud-config
runcmd:
  - curl -fsSL $RAW/setup.sh -o /root/hive-setup.sh
  - DOMAIN=$DOMAIN HIVE_BRANCH=$BRANCH bash /root/hive-setup.sh install > /var/log/hive-install.log 2>&1
EOF
  made=""
  for LOC in $REGIONS; do
    for SIZE in Standard_B1s Standard_B2ats_v2; do
      say "Creating the server in $LOC ($SIZE)…"
      az group create -n "$RG" -l "$LOC" -o none
      if az vm create -g "$RG" -n "$NAME" -l "$LOC" --size "$SIZE" \
          --image Canonical:ubuntu-24_04-lts:server:latest --admin-username hiveadmin --generate-ssh-keys \
          --public-ip-sku Standard --os-disk-size-gb 64 --storage-sku Premium_LRS \
          --custom-data "$INIT" -o none 2>/tmp/hive-az.err; then made="$LOC $SIZE"; break 2; fi
      echo "  Not possible there: $(grep -o 'Message: .*\|SkuNotAvailable\|RequestDisallowedByPolicy\|QuotaExceeded' /tmp/hive-az.err | head -1)"
      az vm delete -g "$RG" -n "$NAME" --yes -o none 2>/dev/null || true
      az group delete -n "$RG" --yes -o none 2>/dev/null || true
    done
  done
  [ -n "$made" ] || { echo "Azure didn't allow a server in any of: $REGIONS. Send me the messages above."; exit 1; }
  say "Server created: $made"
fi

say "Opening the web ports (80, 443) and closing remote login"
NSG="$(az network nsg list -g "$RG" --query '[0].name' -o tsv)"
az network nsg rule create -g "$RG" --nsg-name "$NSG" -n web --priority 900 --access Allow --protocol Tcp --direction Inbound --destination-port-ranges 80 443 -o none
az network nsg rule delete -g "$RG" --nsg-name "$NSG" -n default-allow-ssh -o none 2>/dev/null || true
IP="$(az vm show -d -g "$RG" -n "$NAME" --query publicIps -o tsv)"

say "Installing Hive on the server (about 10 minutes; it does this by itself)"
code=""
for i in $(seq 1 40); do
  out="$(az vm run-command invoke -g "$RG" -n "$NAME" --command-id RunShellScript --query 'value[0].message' -o tsv --scripts \
    'if [ -s /var/lib/hive/setup-code ]; then echo "CODE:$(cat /var/lib/hive/setup-code)"; elif grep -q "STOP:" /var/log/hive-install.log 2>/dev/null; then echo "FAILED"; tail -n 20 /var/log/hive-install.log; elif systemctl is-active -q hive; then echo "CODE:already-used"; else echo "WAIT"; fi' 2>/dev/null || true)"
  if grep -q 'CODE:' <<<"$out"; then code="$(grep -o 'CODE:[^ ]*' <<<"$out" | head -1 | cut -d: -f2)"; break; fi
  if grep -q FAILED <<<"$out"; then echo "$out"; echo; echo "The install stopped. Send me the lines above."; exit 1; fi
  printf '  still installing… (%s min)\n' "$((i * 1))"
  sleep 30
done
[ -n "$code" ] || { echo "The install is taking longer than usual. Run this script again in 10 minutes; it picks up where it is."; exit 1; }

cat <<EOF

  Hive is installed, and it will update itself from now on.

  1. In your domain's DNS settings, set:
       A   @     →  $IP
       A   www   →  $IP
     and delete the record for "new" (new.$DOMAIN), if you have one.

  2. After a few minutes, open https://$DOMAIN
     Setup code: $code

EOF
}
