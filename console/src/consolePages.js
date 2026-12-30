export const pages = {
  overview: ["Network operations", "Live routing, reachability, and infrastructure telemetry for AS218822."],
  "looking-glass": ["Looking glass", "Inspect BGP routes and run IPv6 ping and traceroute from the AS218822 core router in Asia Pacific."],
  tunnels: ["Personal IPv6 tunnel", "Create a WireGuard connection with a random, globally routed IPv6 address."],
  peering: ["Request peering", "Set up a bilateral IPv6 BGP session with AS218822 at a shared internet exchange."],
  routing: ["Routing health", "Check BGP sessions, routing protocol status and stability across AS218822 routers."],
  traffic: ["Traffic & transport", "Tailscale overlay measurements only, not total BGP transit. Rates use a five-minute average."],
  validation: ["Reachability & route validation", "External IPv6 checks and the RPKI cache used by the routing daemons."],
  workloads: ["Workloads & alerts", "Readiness and AS218822 alert rules. Resource diagnostics are available in the operator view."],
  operator: ["Operator diagnostics", "Private infrastructure telemetry, protected by OIDC. All operations remain read-only."],
  sources: ["Data sources & coverage", "Review the monitoring data sources, available metrics and gaps in AS218822 network coverage."],
};
