# VER-IX IST1 — AS218822

These Linux/BIRD templates are for the AS218822 GRE gateway. They are outside
the router image's configuration paths until OSNET assigns the port.

## Send to OSNET

> I'm in! Please provision an IST1 WireGuard + VXLAN port for AS218822.
> Our IRR AS-SET is `RIPE::AS218822:AS-PMHONLY`. We'll announce
> `2a06:9801:ff0::/44` from this gateway and have no IPv4 prefix to announce.
> Please send your WireGuard public key and UDP port, both inner WireGuard IPs
> (including our prefix length), the VXLAN VNI and UDP port, both MTUs, our
> IPv4 and IPv6 peering addresses with prefix lengths, and the matching RS1
> address for each family. Please also confirm any PSK, fixed local UDP port,
> MAC, or frame tagging requirements.

If supplying a WireGuard public key with the reply, generate a dedicated
keypair on a trusted machine with WireGuard tools installed:

```sh
(umask 077; set -C; wg genkey > verix-private.key && wg pubkey < verix-private.key)
```

Send the printed line only. Keep `verix-private.key` out of Git and provide its
value to the gateway as `WG_VERIX_PRIVATE_KEY` through the existing GitOps
secret mechanism.

## Fill in the templates

| Placeholder | Value |
| --- | --- |
| `WG_LOCAL_CIDR`, `WG_LOCAL_IP` | Assigned local WireGuard inner address, with and without the mask |
| `WG_REMOTE_HOST_CIDR`, `WG_REMOTE_IP` | OSNET's WireGuard inner address as a `/32` or `/128`, and the same address without a mask |
| `WG_REMOTE_PUBLIC_KEY`, `WG_REMOTE_UDP_PORT` | OSNET's WireGuard public key and per-member UDP port |
| `WG_MTU`, `VXLAN_MTU` | Agreed interface MTUs, accounting for both encapsulation layers |
| `VXLAN_VNI`, `VXLAN_UDP_PORT` | Assigned VXLAN network ID and UDP destination port |
| `IX_LOCAL_V4_CIDR`, `IX_LOCAL_V4` | Assigned IPv4 peering address, with and without the mask |
| `IX_LOCAL_V6_CIDR`, `IX_LOCAL_V6` | Assigned IPv6 peering address, with and without the mask |
| `IX_RS_V4` | `45.196.232.129` on `45.196.232.128/28`, or `45.196.232.65` on `45.196.232.64/28`; confirm with OSNET |

The [VER-IX portal](https://magictransit.net/ver-ix/) lists `206.1.101.168`
as the public endpoint and `2a10:fa81:2eff:1::1` as IPv6 RS1 (`AS65213`).
The WireGuard `AllowedIPs` entry routes only the remote inner VXLAN endpoint
through `verix-wg`. Confirm this address is distinct from the public endpoint
and does not overlap with an existing tunnel route on the gateway. Add
`ListenPort` or a secret-backed `PresharedKey` only if OSNET requires it.

## Activate after provisioning

1. Copy the completed files, with `.example` removed, to the matching paths
   under `routing/edge/gre-gateway/`. Keep the base names: they determine the
   `verix-wg` and `verix` interface names. The renderer starts WireGuard before
   VXLAN, then BIRD.
2. Add `verix` to `upstreams` and the assigned peering addresses to
   `transport4` and `transport6` in the gateway's `bird/source-validation.nft`.
   If the local WireGuard inner address is global IPv6, include it in `local6`
   so the host can send to a global IPv6 VXLAN endpoint. Scope gateway input
   on `verix-wg` to VXLAN UDP from the assigned remote inner endpoint.
3. Validate the rendered configuration before deploying. After rollout,
   check `wg show verix-wg` for a handshake, verify that the remote inner
   address routes via `verix-wg`, and check reachability to RS1 on `verix`.
   Use `birdc -s /run/bird/bird.ctl show protocols all` to verify both
   adjacencies. The IPv6 session uses the existing public-route import
   checks and exports only the core-originated aggregate. The IPv4 session
   exchanges no routes. Check advertised IPv6 routes with
   `birdc -s /run/bird/bird.ctl show route export verix_rs1_v6`.
