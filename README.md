# AS218822

[AS218822](https://as218822.net/) is an IPv6-only network. This repository
contains the router configurations, public registry records, and services
that let operators inspect routes and request peering.

[Looking glass](https://bgp.pmh.codes/looking-glass) ·
[Peering policy](https://as218822.net/peering/) ·
[PeeringDB](https://www.peeringdb.com/asn/218822)

## How routes move through the network

The [core router](routing/bird/bird.conf) originates `2a06:9801:ff0::/44`.
It advertises that aggregate to upstream networks and sends it over internal
BGP sessions to three [edge routers](routing/edge/). The edges announce the
aggregate to their external neighbors and send routes they learn back to
the core. A separate cloud deployment announces `2a06:9801:ffa::/48` under
the same ASN.

| Router | Role |
| --- | --- |
| [GRE gateway](routing/edge/gre-gateway/) | Terminates IPv6 tunnels and connects to exchanges, transit providers, and Lunalight (AS201423). |
| [Amsterdam](routing/edge/amsterdam/) | Connects to peers at Frys-IX. |
| [Switzerland](routing/edge/switzerland/) | Connects to FogIXP and iFog. |

For example, a packet bound for a tunnel user can reach the core through
the `/44` announcement. The core has a more specific route for the tunnel
subnet, `2a06:9801:ff0:200::/64`, so it forwards the packet to the GRE
gateway. If no more specific route matches an address in the `/44`, the
core discards the packet to prevent a routing loop.

## What the routers accept and advertise

The [shared routing policy](routing/policy.conf) checks IPv6 prefixes,
AS paths, and RPKI origin authorizations. Full-table transit sessions
reject invalid origins, local address space, and default routes. A dedicated
Route64 session accepts only the IPv6 default route (`::/0`).

The edges advertise only the `/44` externally. The core can also advertise
two Lunalight prefixes to transit providers: `2a0f:6284:b::/48` and
`2a0f:6284:c::/48`. Both must arrive through the GRE gateway, have a valid
RPKI authorization, and contain only AS201423 in the AS path.

## How changes reach the network

- **Routing:** [GitHub Actions](.github/workflows/validate-bird.yml) checks
  router configurations and tests route filtering. Changes on `main` build
  and publish images for affected components. The Amsterdam and Switzerland
  hosts pull updated edge images and check router health after restarting.
- **Registry records:** [resources.yml](resources.yml) lists the RIPE objects
  tracked in [ripe/](ripe/). Scheduled workflows refresh those records and
  the [PeeringDB data](peeringdb/). Separate workflows apply supported edits
  merged into `main` to the corresponding registry.
- **Peering:** The [console](console/OPERATIONS.md) checks the requester's
  PeeringDB permissions and verifies that both networks share an exchange.
  The edge router retrieves the requested sessions, validates the new
  configuration, and reloads BIRD when it changes. The peer configures
  their side of the session.
