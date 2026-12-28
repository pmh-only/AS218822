"""Reconcile approved bilateral sessions without exposing a BIRD control socket."""
import json
import os
import re
import subprocess
import time
from http.client import HTTPSConnection
from ipaddress import IPv6Address, IPv6Network
from pathlib import Path


def inventory(directory):
    config = json.loads((directory / "ix-lans.json").read_text())
    reserved = set()
    for path in (directory / "peers").glob("*.conf"):
        for ip in re.findall(r"\bneighbor\s+([a-fA-F0-9:]+)\s+as\b", path.read_text()):
            reserved.add(str(IPv6Address(ip)))
    config["reserved"] = sorted(reserved)
    return config


def render(config, response):
    edge = config["edge"]
    if response["edge"] != edge or not isinstance(response["sessions"], list):
        raise ValueError("Invalid router response")
    export_filter = "export_peer_v6" if edge == "gre-gateway" else "export_own_v6"
    used = set(config["reserved"])
    protocols = {}
    for row in response["sessions"]:
        lan, asn = row["lan"], row["asn"]
        if type(lan) is not int or type(asn) is not int or not 0 < asn < 4200000000 \
                or asn in (23456, 218822) or 64496 <= asn < 65552:
            raise ValueError("Invalid IX LAN or peer ASN")
        local = IPv6Address(config["lans"][str(lan)])
        remote = IPv6Address(row["remote"])
        name = f"ix_{lan}_as{asn}_v6"
        if row["source"] != str(local) or remote.scope_id or remote == local \
                or remote not in IPv6Network((local, 64), strict=False) \
                or str(remote) in used or name in protocols:
            raise ValueError("Invalid or duplicate adjacency")
        used.add(str(remote))
        protocols[name] = f"""protocol bgp {name} {{
    local {local} as LOCAL_AS;
    neighbor {remote} as {asn};
    direct;
    enforce first as on;
    ipv6 {{
        import table on;
        import filter {{
            if !valid_public_v6() then reject;
            if bgp_next_hop != {remote} then reject;
            if bgp_path !~ [= {asn}+ =] then reject;
            if roa_check(rpki6, net, {asn}) != ROA_VALID then reject;
            bgp_local_pref = 320;
            accept;
        }};
        receive limit 1000 action disable;
        import limit 1000 action disable;
        export filter {export_filter};
    }};
}}
"""
    return "\n".join(protocols.values())


def sync(config, token):
    conn = HTTPSConnection("bgp.pmh.codes", timeout=10)
    try:
        conn.request("POST", "/api/peering/sync", json.dumps(config), {
            "Authorization": f"Bearer {token}", "Content-Type": "application/json",
        })
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Console returned HTTP {response.status}")
        data = response.read(1048577)
        if len(data) > 1048576:
            raise ValueError("Oversized session response")
        return render(config, json.loads(data))
    finally:
        conn.close()


def apply(desired, path=Path("/run/bird/peers/ix-managed.conf")):
    previous = path.read_text() if path.exists() else ""
    if previous == desired:
        return
    staging = path.with_suffix(".tmp")
    staging.write_text(desired)
    staging.replace(path)
    try:
        subprocess.run(["bird", "-p", "-c", "/etc/bird/bird.conf"], check=True, timeout=15)
        output = subprocess.check_output(["birdc", "-s", "/run/bird/bird.ctl", "configure"],
                                         text=True, timeout=15)
        if "Reconfigured" not in output and "Reconfiguration in progress" not in output:
            raise RuntimeError("BIRD did not accept configuration")
    except Exception:
        staging.write_text(previous)
        staging.replace(path)
        raise


if __name__ == "__main__":
    config = inventory(Path("/etc/bird"))
    token = os.environ.pop("PEERING_ROUTER_TOKEN")
    while True:
        try:
            if Path("/run/bird/bird.ctl").is_socket():
                apply(sync(config, token))
        except Exception as error:
            print(f"IX peering sync failed: {type(error).__name__}", flush=True)
        time.sleep(30)
