# VER-IX Main (Rijeka) — AS218822

OSNET provisioned slot 24 for IPv6 peering. WireGuard uses
`45.196.232.250:52124` with inner addresses `10.253.24.2/30` (local) and
`10.253.24.1` (remote). VXLAN uses VNI `21324`, UDP `4789`, and MTU `1370`.
The GRE gateway peers from `2a10:fa81:2eff:1::124/64` to RS1
`2a10:fa81:2eff:1::1` (`AS65213`). It advertises only the core-originated
`2a06:9801:ff0::/44` and uses the existing IPv6 import policy.

## Activate

Add `WG_VERIX_PRIVATE_KEY` to the existing Vault KV secret at
`secret/as218822/as218822-router-wireguard`. Use the private key matching OSNET's
authorized public key `jZXDvK+iEj2jECxhJu8xcWhxCOCXYpgfFnV54wYQSUs=`.
The private key is stored locally at `~/.config/as218822/wireguard/verix-private.key`.
To preserve the other router keys, patch the secret:

```sh
tr -d '\n' < "$HOME/.config/as218822/wireguard/verix-private.key" |
  vault kv patch -mount=secret as218822/as218822-router-wireguard WG_VERIX_PRIVATE_KEY=-
```

After Vault syncs the key, make the `WG_VERIX_PRIVATE_KEY` reference required
in the GitOps GRE gateway manifest. The GitOps rollout will start WireGuard,
then VXLAN, then BIRD. Until the key is available to the gateway container,
the renderer skips all three VER-IX files.

After rollout, check `wg show verix-wg` for a handshake, then verify RS1
reachability from `verix`. Check BGP state and the advertised aggregate with
`birdc -s /run/bird/bird.ctl show protocols all verix_rs1_v6` and
`birdc -s /run/bird/bird.ctl show route export verix_rs1_v6`.
