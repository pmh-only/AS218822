import subprocess
import sys
import tempfile
import unittest
from ipaddress import IPv6Address, IPv6Network
from pathlib import Path
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "edge"))
import ix_peering as ix


class PeeringTest(unittest.TestCase):
    def test_parse_every_lan_with_static_peers(self):
        for path in (root / "edge").glob("*/bird/ix-lans.json"):
            directory = path.parent
            config = ix.inventory(directory)
            self.assertEqual(config["edge"], directory.parent.name)
            rows = []
            static = "\n".join(file.read_text() for file in (directory / "peers").glob("*.conf"))
            for lan, source in config["lans"].items():
                self.assertIn(source, static)
                remote = IPv6Network((source, 64), strict=False)[12345]
                rows.append(dict(lan=int(lan), asn=13335, source=str(IPv6Address(source)), remote=str(remote)))
            rendered = ix.render(config, dict(edge=config["edge"], sessions=rows))
            self.assertEqual(rendered.count("!= ROA_VALID"), len(rows))
            self.assertEqual(rendered.count("enforce first as on"), len(rows))
            self.assertEqual(rendered.count("receive limit 1000 action disable"), len(rows))
            with tempfile.TemporaryDirectory() as tmp:
                file = Path(tmp) / "bird.conf"
                contents = (directory / "bird.conf").read_text()
                contents = contents.replace("/etc/bird/local.conf", str(directory / "local.conf"))
                contents = contents.replace("/etc/bird-policy.conf", str(root / "policy.conf"))
                contents = contents.replace('include "/run/bird/peers/*.conf";', static + "\n" + rendered)
                file.write_text(contents)
                subprocess.run(["bird", "-p", "-c", file], check=True)

    def test_pins_router_address_and_policy(self):
        config = ix.inventory(root / "edge/gre-gateway/bird")
        base = dict(lan=2447, source=config["lans"]["2447"], remote="2001:7f8:d0::cafe", asn=13335)
        for change in [dict(asn=True), dict(asn=64512), dict(asn=218822), dict(asn="13335;"),
                       dict(lan=123), dict(source="2001:7f8:d0::a"), dict(remote=base["source"]),
                       dict(remote="2001:7f8:d0::3:3e21:1"), dict(remote="2001:7f8:d0::2%scope"),
                       dict(remote="2606:4700::3")]:
            with self.assertRaises((ValueError, KeyError)):
                ix.render(config, dict(edge=config["edge"], sessions=[base | change]))
        with self.assertRaises(ValueError):
            ix.render(config, dict(edge="amsterdam", sessions=[base]))
        with self.assertRaises(ValueError):
            ix.render(config, dict(edge=config["edge"], sessions=[base, base]))

    def test_reload_only_on_change_and_restore_after_failure(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(ix.subprocess, "run") as parse, \
                patch.object(ix.subprocess, "check_output", return_value="Reconfigured") as reload:
            file = Path(tmp) / "generated.conf"
            ix.apply("good", file)
            ix.apply("good", file)
            reload.assert_called_once()
            reload.return_value = "Configuration error"
            with self.assertRaises(RuntimeError):
                ix.apply("bad", file)
            self.assertEqual(file.read_text(), "good")
            parse.side_effect = subprocess.CalledProcessError(1, "bird")
            with self.assertRaises(subprocess.CalledProcessError):
                ix.apply("invalid", file)
            self.assertEqual(file.read_text(), "good")
            self.assertEqual(reload.call_count, 2)


if __name__ == "__main__":
    unittest.main()
