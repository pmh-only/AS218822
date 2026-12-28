# MANRS Network Operator Application — AS218822

Draft responses for Step 2: MANRS Actions. The **Confidential** and **Public**
labels refer to the corresponding fields in the MANRS form. This draft uses
information already published in the repository or in public records.

## Action 1: Prevent propagation of incorrect routing information

### Has your organization implemented Action 1?

Yes, we prevent propagation of incorrect routing information.

### Describe your implementation of Action 1. (Confidential, required; 2,000 characters)

We manually build and maintain exact IPv6 prefix and AS-path allowlists in version control after reviewing RIR registration, IRR route6 objects, and RPKI origin authorizations. There is no automatic IRR-to-filter generator.

The core originates 2a06:9801:ff0::/44. We accept only 2a0f:6284:b::/48 and 2a0f:6284:c::/48 from AS201423. The AS path must contain only AS201423 (prepending is allowed), and the route must be RPKI Valid. Customer routes are checked at ingress, on import to the core, and before external export.

External exports are default-deny. The core can export approved customer routes to transit providers only when learned from the GRE gateway. The GRE gateway and the Amsterdam and Switzerland edges announce only our aggregate to external peers and transit providers.

Full-table transit imports reject defaults, local and specified special-purpose space, unexpected prefix lengths, empty or overlong AS paths, reserved or private ASNs, and RPKI Invalid origins. The Route64 session (AS212895) accepts only `::/0`. Automated bilateral IX sessions accept up to 1,000 RPKI Valid IPv6 prefixes with an AS path containing only the requesting ASN.

Adjacent operators can identify authorized announcements from https://as218822.net/peering/, the RIPE route6 and aut-num objects, and RIPE::AS218822:AS-PMHONLY. Our change procedure calls for notifying affected neighbors before they need to update their filters.

### How frequently are these filters updated? (Confidential, required; 2,000 characters)

We update allowlists whenever authorized prefixes, customer relationships, or interconnections change, before enabling new announcements. Our documented review schedule is monthly for registry and authorization records and the corresponding allowlists. Revoked authorizations are removed through GitOps.

RPKI origin data is updated separately via an RTR cache with a configured 600-second refresh interval. Applicable BGP import and export filters revalidate when the ROA table changes; this does not regenerate the manual allowlists.

### What mechanism is used to check that a customer legitimately holds the ASN and IP blocks they intend to announce? (Confidential, required; 2,000 characters)

Our onboarding procedure requires checking the ASN assignment and address allocation or delegation in the authoritative RIR database, the corresponding IRR route6 origin, and a valid ROA covering each intended prefix and origin ASN. We confirm the request through an independently obtained registered operational contact or an authenticated resource-maintainer channel. The procedure requires retaining dated authorization or a letter of authorization and the reviewer's identity in private records.

We resolve discrepancies with the resource holder before enabling an announcement. A BGP session, tunnel key, or PeeringDB listing alone is insufficient. Additional prefixes or downstream ASNs require a new review and an explicit filter change.

### Other implementation details (Confidential, optional; 2,000 characters)

The AS201423 session has an import limit of two accepted routes and a receive limit of ten routes. Exceeding either limit disables the session. CI validates the routing configurations and tests that incorrect prefixes, unauthorized paths, and customer routes without valid RPKI origin authorization are rejected. We deploy reviewed changes through GitOps.

### Comment on Action 1 (Public, required)

AS218822 uses explicit IPv6 prefix and AS-path allowlists, RPKI origin validation, and default-deny export filters to prevent unauthorized announcements and route leaks. Our routing policy is published at https://as218822.net/peering/.

## Action 2: Prevent traffic with spoofed source IP addresses

### Has your organization implemented Action 2?

Yes, we prevent traffic with spoofed source IP addresses.

### Link to CAIDA Spoofer Results (Required)

https://spoofer.caida.org/report.php?sessionkey=v2p36gxaburub6

### Describe your implementation of Action 2. (Confidential, required; 2,000 characters)

We use interface-specific source-prefix filters at customer and external routing boundaries. The customer WireGuard peer may source packets only from its two approved /48s and its exact peering /128. nftables enforces that boundary for both traffic addressed to the router and forwarded traffic. End-user peers authenticate through Tailscale, and the core rejects sources outside the Tailscale address ranges on that interface.

The core and GRE gateway reject forged local infrastructure and tailnet sources on external ingress. Their external routing tunnels allow only our aggregate and authorized customer prefixes on egress, with explicitly allowed transport addresses limited to router-originated traffic. Egress checks run after source NAT. The Amsterdam and Switzerland edges restrict sources on their core tunnels to our aggregate and the core's peering address for peering traffic.

On December 12, 2026, we tested two routed, non-NAT IPv6 segments behind the GRE gateway: 2a06:9801:ff0:100::/64 and 2a06:9801:ff0:101::/64. We enabled public anonymized sharing. Both CAIDA runs reported that outbound private and unrelated routable spoofing and inbound private and forged internal spoofing were blocked. Each measurement peer could source its assigned /64. We retired both temporary routes after testing.

Report for the other segment: https://spoofer.caida.org/report.php?sessionkey=2xnzsfn79v7dum

AS218822 does not originate IPv4 prefixes. These results cover our IPv6 routing service. Please confirm how the IPv4 testing requirement applies.

### Comment on Action 2 (Public, required; 1,200 characters)

AS218822 checks source prefixes at customer boundaries, rejects forged local sources on external ingress, and filters traffic leaving external routing tunnels. Public CAIDA Spoofer reports from two routed IPv6 segments without NAT show that the tested forms of inbound and outbound source spoofing were blocked.

## Action 3: Facilitate global operational communication and coordination between network operators

### Has your organization implemented Action 3?

Yes, we facilitate global operational communication and coordination between network operators.

### Describe your implementation of Action 3. (Confidential, required; 2,000 characters)

Minhyeok Park is AS218822's operational contact. The public address pmh_only@pmh.codes is used for operational, peering, and abuse inquiries, including routing coordination and incident reports. RIPE publishes our administrative and technical contacts in the aut-num object and our organization's abuse mailbox through role ACRO65594-RIPE. The /44 assignment lists the sponsor's abuse role, LSRA2-RIPE. Our PeeringDB profile links to our website, routing policy and status dashboard.

Our documented procedure calls for checking the published records and mailbox delivery monthly, updating the records whenever details change, and having the operator handle routing incidents and coordination requests received through those contacts.

- Routing policy: https://as218822.net/peering/
- PeeringDB: https://www.peeringdb.com/asn/218822
- RIPE aut-num: https://rest.db.ripe.net/ripe/aut-num/AS218822
- RIPE abuse role: https://rest.db.ripe.net/ripe/role/ACRO65594-RIPE

### Comment on Action 3 (Public, required; 1,200 characters)

AS218822 publishes operational, peering, and abuse contact information through its website and the RIPE Database. Operators can reach pmh_only@pmh.codes to coordinate routing changes or report incidents.

## Action 4: Facilitate validation of routing information on a global scale

### Has your organization implemented Action 4?

Yes, we facilitate validation of routing information on a global scale.

### Describe your implementation of Action 4. (Confidential, required; 2,000 characters)

Our public routing policy and intended announcements are documented at https://as218822.net/peering/. The RIPE aut-num object publishes import and export policy. PeeringDB identifies the AS set RIPE::AS218822:AS-PMHONLY, which contains AS218822 and AS201423. The route set RIPE::AS218822:RS-PREFIXES lists our own origins.

The intended prefix/origin pairs are:

- AS218822: 2a06:9801:ff0::/44 (core-originated aggregate) and 2a06:9801:ffa::/48 (cloud-managed more-specific).
- AS201423: 2a0f:6284:b::/48 and 2a0f:6284:c::/48 (approved customer origins).

Corresponding route6 objects are published in RIPE. All four pairs were checked as RPKI Valid on December 28, 2026. The aggregate's ROA authorizes only the /44; the cloud-managed /48 has its own origin authorization.

- AS set: https://rest.db.ripe.net/ripe/as-set/AS218822:AS-PMHONLY
- Route set: https://rest.db.ripe.net/ripe/route-set/AS218822:RS-PREFIXES

### Comment on Action 4 (Public, required; 1,200 characters)

AS218822 publishes its routing policy, intended IPv6 prefixes and origin ASNs, and RIPE routing objects. Other operators can use these records and the corresponding RPKI authorizations to validate our announcements and build filters. See https://as218822.net/peering/.

## Before submitting

- Confirm that dated authorization evidence for AS201423 is retained privately and that the published operational mailbox receives and responds to verification and incident messages.
- Confirm how MANRS applies its IPv4 testing requirement to this IPv6-only routing service. The linked results are from December 2026; monthly public CAIDA submissions are requested by the form, and recurring tests are not currently scheduled in this repository.
