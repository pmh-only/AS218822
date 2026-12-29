#!/bin/sh
set -eu

case "$(uname -n)" in
  pmhams)  site=amsterdam; minute=00 ;;
  pmhifog) site=switzerland; minute=05 ;;
  *) echo "Expected pmhams or pmhifog" >&2; exit 1 ;;
esac

dir="/opt/as218822-$site-edge"
unit=/etc/systemd/system/as218822-edge-update
docker compose -f "$dir/compose.yml" config --quiet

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

cat > "$unit.timer" <<EOF
[Unit]
Description=Check for AS218822 $site edge image updates

[Timer]
OnCalendar=*:$minute/10:00 UTC
AccuracySec=1s

[Install]
WantedBy=timers.target
EOF

systemd-analyze verify "$unit.service" "$unit.timer"
systemctl daemon-reload
systemctl enable --now as218822-edge-update.timer
