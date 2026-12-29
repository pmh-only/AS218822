#!/bin/sh
set -eu

umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '%s\n' "${EDGE_UPDATE_KEY:?Missing deployment key}" > "$tmp/key"
unset EDGE_UPDATE_KEY
cat > "$tmp/known_hosts" <<'EOF'
[167.104.55.129]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICzzhl/8fYP40UlU0RlwpjKVRP80ZE8DvmzDrB1+3MXp
[185.44.82.152]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGedVE6rpqwTBunY079KzFwQEorUF4TPmzPZDvmHlcGY
EOF

status=0
for site in "$@"; do
  case "$site" in
    amsterdam) host=167.104.55.129 ;;
    switzerland) host=185.44.82.152 ;;
    *) echo "Unknown edge: $site" >&2; exit 1 ;;
  esac
  echo "Updating $site"
  ssh -F /dev/null -nT -p 2222 -i "$tmp/key" \
    -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=15 -o ConnectionAttempts=3 \
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$tmp/known_hosts" \
    "as218822-update@$host" update || status=1
done
exit "$status"
