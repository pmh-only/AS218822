#!/bin/sh
set -eu

case "$(uname -n)" in
  pmhams)  site=amsterdam ;;
  pmhifog) site=switzerland ;;
  *) echo "Expected pmhams or pmhifog" >&2; exit 1 ;;
esac

dir="/opt/as218822-$site-edge"
unit=/etc/systemd/system/as218822-edge-update
account=as218822-update
home=/var/lib/$account
case "${1:-}" in
  ''|*[!A-Za-z0-9+/=]*) echo "Supply the base64 field of the deployment public key" >&2; exit 1 ;;
esac
printf 'ssh-ed25519 %s\n' "$1" | ssh-keygen -lf - >/dev/null
docker compose -f "$dir/compose.yml" config --quiet

if [ -f "$unit.timer" ]; then
  systemctl disable --now as218822-edge-update.timer
  rm "$unit.timer"
fi

cat > "$unit.service" <<EOF
[Unit]
Description=Update AS218822 $site edge containers
After=network-online.target docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=$dir
TimeoutStartSec=4min
ExecStart=/usr/bin/docker compose -f compose.yml pull --quiet
ExecStart=/usr/bin/docker compose -f compose.yml up -d --pull never --wait --wait-timeout 120
EOF

systemd-analyze verify "$unit.service"
systemctl daemon-reload

# Only the fixed service runs as root. The SSH account cannot edit its own keys.
if ! id "$account" >/dev/null 2>&1; then
  # Disable password login while permitting the forced key on non-PAM hosts.
  useradd --system --no-create-home --home-dir "$home" --shell /bin/sh --password '*' "$account"
fi
test "$(getent passwd "$account" | cut -d: -f6)" = "$home"
install -d -o root -g root -m 0755 "$home" "$home/.ssh"
start="/usr/bin/systemctl start as218822-edge-update.service"
printf '%s ALL=(root) NOPASSWD: %s\n' "$account" "$start" > "/etc/sudoers.d/.$account"
chmod 0440 "/etc/sudoers.d/.$account"
visudo -cf "/etc/sudoers.d/.$account"
mv "/etc/sudoers.d/.$account" "/etc/sudoers.d/$account"

# Serialize overlapping publications so systemd does not coalesce two starts.
printf 'restrict,command="/usr/bin/flock -w 300 %s /usr/bin/sudo -n %s" ssh-ed25519 %s\n' \
  "$home" "$start" "$1" > "$home/.ssh/authorized_keys"
chmod 0644 "$home/.ssh/authorized_keys"
