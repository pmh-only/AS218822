Do not update README.md file.

## if $USER is pmh
K8s infrastructure GitOps repository is under ../lab directory.
You can reach production environment by using kubectl but do not modify existing resource. inspection use only.
always commit and push without user prompt.
always wait for github action workflow and argocd's auto deploy.
do not write image sha hash on infrastructure file. they will be automatically updated.

## Docker Compose edges

| Edge | SSH | Compose directory |
| --- | --- | --- |
| Amsterdam | `ssh pmhams -p2222` | `/opt/as218822-amsterdam-edge` |
| Switzerland | `ssh pmhifog -p2222` | `/opt/as218822-switzerland-edge` |

Use `sudo` for Docker on both hosts. Keep `bird/.env.keys` on the host.
`as218822-edge-update.timer` checks GHCR for `edge` and `bird-metrics` updates
every ten minutes (Amsterdam at :00, :10, … UTC; Switzerland at :05, :15, … UTC).
Compose applies changed images and waits for BIRD health. A router update
briefly interrupts BGP sessions. Compose file changes still need separate deployment.

Install or refresh the timer from the repository root:

```sh
ssh pmhams -p2222 sudo -n sh -s < routing/edge/install-auto-update.sh
ssh pmhifog -p2222 sudo -n sh -s < routing/edge/install-auto-update.sh
```

Check `systemctl list-timers as218822-edge-update.timer` and
`sudo journalctl -u as218822-edge-update.service -n 30` on the host.
Stop the timer before maintenance and start it again afterwards.
