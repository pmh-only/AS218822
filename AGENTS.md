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
When GitHub Actions publishes an edge image on `main`, it immediately triggers
`as218822-edge-update.service` on that edge. A `looking-glass` release triggers
both edges for `bird-metrics`. There is no polling. Compose pulls the host's
configured images and waits for BIRD health. Router updates briefly interrupt
BGP sessions. Deploy Compose file changes separately.

The `as218822-update` SSH key can only trigger the service. The workflow pins
both SSH host keys in `.github/scripts/update-edges.sh`. To provision both hosts
or rotate the deployment key, run from the repository root on a trusted machine:

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  ssh-keygen -q -t ed25519 -N '' -f "$tmp/update"
  pub=$(cut -d' ' -f2 "$tmp/update.pub")
  ssh pmhams -p2222 sudo -n sh -s -- "$pub" < routing/edge/install-auto-update.sh
  ssh pmhifog -p2222 sudo -n sh -s -- "$pub" < routing/edge/install-auto-update.sh
  gh secret set EDGE_UPDATE_KEY < "$tmp/update"
)
```

Check `sudo journalctl -u as218822-edge-update.service -n 30` on the host.
If an edge was offline during publication, run `gh workflow run update-edges.yml`
to retry both hosts against the current `latest` tags.
