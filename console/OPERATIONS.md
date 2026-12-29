# Console Operations

The console combines read-only public and operator telemetry with separate
authenticated services for IP tunnels and bilateral IX peering. Private
diagnostics are never added to the public response.

## Public looking glass

`/looking-glass` runs BGP route, ping and traceroute queries on demand. The
console HTTPRoute sends `POST /api/query` from `https://bgp.pmh.codes` to the
looking-glass service, removing the checked origin and credentials. Target
validation, timeouts and per-client limits stay on that service. For local
testing, route this path to a test service or mock it in the browser; the
standalone console server does not run router commands.

## Activate bilateral peering

1. [Register a PeeringDB client](https://www.peeringdb.com/oauth2/applications/)
   with confidential authorization code flow, an OIDC algorithm and the callback
   `https://bgp.pmh.codes/auth/peeringdb/callback`. The service uses PKCE S256
   and the `profile networks` scopes. Console OIDC access grants no peering rights.
2. Add `PEERINGDB_CLIENT_ID`, `PEERINGDB_CLIENT_SECRET` and a separate random
   `PEERING_GRE_GATEWAY_TOKEN` to the existing Vault KV `secret/as218822/console-oidc`,
   preserving its other keys. Use 32 random bytes encoded as hex for each router
   token. The GRE gateway receives only its own token as `PEERING_ROUTER_TOKEN`.
   After Vault sync, roll out the console and gateway through GitOps to pick up
   changed environment variables. Missing credentials leave sign-in disabled.
3. To activate Frys-IX or FogIXP, also set `PEERING_AMSTERDAM_TOKEN` or
   `PEERING_SWITZERLAND_TOKEN` in that Vault entry. Supply the corresponding
   `PEERING_ROUTER_TOKEN` through the edge's private Compose `env_file` and
   deploy the updated edge image. Each enabled router needs outbound HTTPS to
   `bgp.pmh.codes`. Never commit tokens or `.env.keys`.
4. Verify `/peering` shows the sign-in button and a verified network with
   permission to create peering sessions sees eligible ports. The server
   rechecks network authority and both operational IPv6 connections on submission.
   Each request records the PeeringDB user ID, network, exchange, addresses and
   timestamps. PeeringDB sessions use an in-memory access token and expire
   after at most 15 minutes. Sign in again after a console restart.

`PEERING_DATABASE` points to `/var/lib/peering/sessions.sqlite` on a persistent
volume. Keep one console replica with the Recreate strategy. Back up this
database before replacing its volume. A fresh database represents zero desired
sessions. The service checks one due membership pair per minute, normally after
six hours. A confirmed mismatch suspends the session until the exact pair
returns. API errors keep the previous decision and retry after 15 minutes.

Routers report their `bird/ix-lans.json` addresses and static neighbors to
`POST /api/peering/sync` every 30 seconds. Only routers seen within 90 seconds
can receive new requests. Each router validates the returned ASN, local address,
remote /64 and uniqueness, renders a separate runtime include, parses the full
BIRD configuration and reloads only on changes. A failed sync preserves the
running configuration. After a router restart dynamic sessions resume on the
first successful sync. Check `ix_<LAN>_as<ASN>_v6` in Routing for BGP state.
The peer must configure their end. Delete permission in PeeringDB is required
to remove a requested session. Hand-written sessions are managed separately.

## Runtime Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CONSOLE_HOST` | `0.0.0.0` | HTTP listen address |
| `CONSOLE_LISTEN_PORT` | `8080` | HTTP listen port |
| `PROMETHEUS_URL` | `http://prometheus.monitoring.svc.cluster.local:9090` | Server-side Prometheus address |
| `OIDC_ISSUER_URL` | unset | HTTPS issuer identifier, not the discovery document URL |
| `OIDC_CLIENT_ID` | unset | Confidential OIDC client ID |
| `OIDC_CLIENT_SECRET` | unset | Confidential client secret; token endpoint uses `client_secret_post` |
| `OIDC_REDIRECT_URI` | unset | Exact registered callback, e.g. `https://bgp.pmh.codes/auth/callback` |
| `OIDC_SESSION_SECRET` | unset | Random secret of at least 32 characters for authenticated cookie encryption |
| `OIDC_ALLOWED_SUBJECTS` | unset | Comma-separated, case-sensitive allowed `sub` claims |
| `OIDC_ALLOWED_GROUPS` | unset | Comma-separated, case-sensitive allowed group memberships |
| `OIDC_GROUPS_CLAIM` | `groups` | Top-level array claim containing group memberships in the ID token |
| `OIDC_OPERATOR_SUBJECTS` | unset | Explicit operator `sub` allowlist, separate from ordinary sign-in |
| `OIDC_OPERATOR_GROUPS` | unset | Explicit operator groups matched against `OIDC_GROUPS_CLAIM` |
| `OIDC_SCOPES` | `openid profile email` | Requested scopes; defaults also include `groups` when group rules are configured |
| `OIDC_ALLOW_ANY_AUTHENTICATED` | `false` | Explicitly authorize every identity admitted to this OIDC client |
| `OIDC_SESSION_TTL_SECONDS` | `3600` | Session lifetime, 60-86400 seconds, capped by the ID token's expiration |

With all five required `OIDC_*` connection/session variables unset, the console
operates publicly and `/api/operator` always returns 401. Setting any of those
five requires all five. Incomplete or unsafe configuration stops startup rather
than silently disabling authentication. At least one subject/group allowlist is
required unless `OIDC_ALLOW_ANY_AUTHENTICATED=true` is explicitly chosen.

## Enable Operator Access

1. Register a confidential authorization-code client at your OIDC provider with
   PKCE S256 support and the exact callback URL above. HTTPS is required; an HTTP
   callback is permitted only on `localhost`, `127.0.0.1`, or `[::1]` for local work.
2. Supply the five connection/session variables using your deployment's secret
   mechanism. Generate a session secret with `openssl rand -hex 32`; do not commit
   it, the client secret, or tokens. Use the same session secret on all replicas.
3. Set allowed subjects and/or groups. Matching either list permits access. For
   group authorization, configure the provider to include the selected array
   claim in its **ID token**, and request any provider-specific scope it needs.
   Email addresses are not used as authorization identities.
4. Deploy through GitOps and use **Sign in with OIDC** in the operator section.
   A provider account outside the allowlist is denied without receiving a session.
5. Configure `OIDC_OPERATOR_SUBJECTS` or `OIDC_OPERATOR_GROUPS` separately for
   private telemetry. Ordinary admitted users can manage only their own tunnels.
   `OIDC_ALLOW_ANY_AUTHENTICATED=true` never grants operator access. With no
   operator allowlist, every login is a regular-user login. Existing cookies
   without an explicit operator flag are denied private telemetry.

No provider credentials are bundled into the frontend, and this repository does
not provision an identity provider or activate OIDC in production automatically.

## OIDC Authentication Boundaries

- Authorization code flow validates state, nonce, PKCE, issuer, audience, token
  expiry, and the ID token signature using the issuer's keys.
- Session and ten-minute login-transaction cookies use authenticated encryption,
  `HttpOnly`, `SameSite=Lax`, and `Secure` plus a `__Host-` prefix on HTTPS. Provider
  access/refresh tokens are not retained or sent to the browser.
- Callback and origin checks use the configured URL, not `Host` or forwarded
  headers. Logout requires POST, the exact origin, and a session-bound CSRF token.
- Sessions are stateless and work across replicas. Local sign-out clears the
  browser session, not the provider's SSO session. There is no provider back-channel
  logout or per-session server revocation; a copied cookie can remain valid until
  expiry. Use short lifetimes or rotate `OIDC_SESSION_SECRET` to invalidate all
  sessions immediately. Changes to access rules take effect at the next login.
- Private API authorization runs before cache access. Public/private caches are
  separate, and API/auth responses carry `Cache-Control: private, no-store`.
- Third-party scripts and connections are excluded by the console CSP so external
  analytics cannot read authenticated diagnostics. Do not weaken this at a proxy.

## Telemetry Contract

| Endpoint | Access | Result |
| --- | --- | --- |
| `GET /healthz` | Public | Process health, independent of Prometheus or OIDC |
| `GET /api/auth` | Public | Whether OIDC is configured and the current session's display name, operator flag, expiry, and CSRF token |
| `GET /api/status?range=6h` | Public | Network telemetry and compatible summary fields |
| `GET /api/operator?range=6h` | Operator | Namespace and backing-node diagnostics |
| `GET /auth/login` | OIDC enabled | Begin sign-in |
| `GET /auth/callback` | OIDC enabled | Validate sign-in response |
| `POST /auth/logout` | Signed-in OIDC user | Clear local session (`X-CSRF-Token` required) |

Only `1h`, `6h`, and `24h` windows are accepted, at 60-, 300-, and 900-second
resolution respectively. The default is `6h`. Unknown or duplicate query
parameters are rejected. Query definitions and returned labels are fixed in
`monitoring.mjs`. The telemetry endpoints are read-only and expose no arbitrary
PromQL, Kubernetes access, logs, or secrets.

Each `metrics` entry contains a label, `state` (`ok`, `empty`, or `error`), and
sanitized series. Instant vectors carry `value` and `evaluatedAt`; history carries
timestamp/value pairs. `evaluatedAt` is the query evaluation time, **not** scrape
time. Protocol `observedAt` uses `timestamp(...)`; collector/target ages also use
actual Prometheus sample timestamps. Missing and non-finite values remain null.
Individual query failures do not discard other sources; total failure returns 503.
Requests are coalesced, cached for ten seconds, and limited to eight concurrent
upstream queries per snapshot.

Routing/probe gauges are grouped by their logical location/protocol/type or
location/target, not ephemeral pod or scrape-instance labels. This stitches
history across pod replacements. Overlapping exporters count once and a down
result wins when they disagree. BGP availability and state changes are calculated
after grouping, using 30-second subquery samples. Missing samples remain gaps.

The Routing page groups protocols by the router that reports them. Amsterdam
and Switzerland run the `bird-metrics` service from their edge Compose files.
Prometheus scrapes each edge through the core's internal metrics listener over
its existing WireGuard tunnel. Deploy the updated Compose project on each edge
host to start reporting its local sessions.

Public views cover routing protocol state, BGP state history/changes/sampled
availability, IPv6 reachability, overlay throughput/packets/paths/drops, RPKI VRPs,
trust anchors, validator freshness, workload readiness, and firing/pending alerts.

Operator views add CPU/memory history, requests/limits, container restarts and
start times, OOM events, failure reasons, images, pod/node placement and private
addresses, interface rates/errors/drops, disk I/O, persistent filesystem usage,
backing-node CPU/memory/load/uptime/filesystem/conditions, overlay route/health
counters, scrape endpoints/timing/samples, and RPKI repository fetch diagnostics.

CPU throttling is displayed only if the exporter provides it. Latency, BGP route
counts, and routing-table contents are not currently collected. Overlay traffic
is not total transit or necessarily unique traffic; host-network pod counters
can include shared host traffic. Volume filesystem capacity is not necessarily
the PVC's requested quota. Observed-sample availability is not a continuous SLA.

## Tunnel and Peering API

Tunnel and peering requests use separate sessions. For browser changes, send
the matching session's CSRF token in `X-CSRF-Token` from the console origin.

| Endpoint | Access | Result |
| --- | --- | --- |
| `GET /api/tunnels`, `POST /api/tunnels`, `DELETE /api/tunnels/:id` | Signed-in OIDC user | List, create, or revoke the user's own WireGuard tunnels |
| `GET /api/peering` | Public | PeeringDB sign-in availability and the current peering session's name, eligible networks, and CSRF token |
| `GET /auth/peeringdb/login`, `GET /auth/peeringdb/callback` | PeeringDB sign-in enabled | Begin and complete PeeringDB sign-in |
| `GET /api/peering/:asn`, `POST /api/peering/:asn`, `DELETE /api/peering/:asn` | Verified PeeringDB user with network permissions | List shared ports and requests, request a session, or remove one with delete permission |
| `POST /auth/peeringdb/logout` | Signed-in PeeringDB user | End the peering session |
| `POST /api/peering/sync` | Router bearer token | Report the edge's inventory and fetch its desired sessions |

## Verification

Run `pnpm test` and `pnpm build` in `console/`. Tests include signed OIDC exchanges,
invalid identities and tokens, PKCE/state/nonce checks, authorization/cache
isolation, logout CSRF, partial telemetry failure, non-finite readings, and query
window boundaries. The container build runs both checks and retains only server
dependencies in its runtime image.

The container build also runs pod-replacement regressions against Prometheus'
actual query engine using a build-only `promtool`. To run that test outside Docker,
set `PROMTOOL` to a local promtool executable when running `pnpm test`; otherwise
the query-engine test is skipped, while the Node tests still run.
