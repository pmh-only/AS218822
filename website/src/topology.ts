import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

// Only the derived labels, session counts and coordinates reach the static page.
const configs = import.meta.glob<string>([
  "../../routing/bird/peers/*.conf",
  "../../routing/edge/*/bird/peers/*.conf",
], { eager: true, query: "?raw", import: "default" });

// Several BIRD files can describe sessions on the same exchange LAN.
const exchanges: Record<string, string> = {
  "frys-ix": "Frys-IX",
  fogixp: "FogIXP",
  "4ixp": "4IXP",
  "as219079-evix": "EVIX",
  "evix-nz": "EVIX",
  "hfs-evix": "EVIX",
  "hkix-gretap": "P7IX HK",
  "p7ix-342": "P7IX LA",
  jsmsr: "MSR IX",
  verix: "VERIX",
  zxix: "ZXIX",
};

type Node = {
  kind: "core" | "edge" | "ix" | "peer";
  label: string;
  x: number;
  y: number;
  fx?: number;
  fy?: number;
  sessions: number;
  center: [number, number];
};

function router(label: string, x: number, y: number): Node {
  return { label, kind: label === "Core" ? "core" : "edge", x, y, fx: x, fy: y, center: [x, y], sessions: 0 };
}

// Give the larger exchange clusters space around the margins.
const centers: Record<string, [number, number]> = {
  "Frys-IX": [190, 133],
  FogIXP: [322, 690],
  "4IXP": [740, 745],
  EVIX: [1215, 714],
  ZXIX: [790, 116],
};

export function topology() {
  // Anchor the backbone around the homepage title; let the sessions fan out.
  const routers: Record<string, Node> = {
    core: router("Core", 581, 193),
    amsterdam: router("Amsterdam edge", 238, 239),
    switzerland: router("Switzerland edge", 253, 577),
    "gre-gateway": router("GRE gateway", 1200, 245),
  };
  const nodes = Object.values(routers);
  const links: { source: Node; target: Node }[] = [];
  const lans = new Map<string, Node>();

  function attach(source: Node, kind: "ix" | "peer", label: string) {
    const center = centers[label] ?? source.center;
    const angle = nodes.length * 2.4;
    const target = {
      kind, label, center, sessions: 0,
      x: center[0] + 120 * Math.cos(angle),
      y: center[1] + 120 * Math.sin(angle),
    };
    nodes.push(target);
    links.push({ source, target });
    return target;
  }

  for (const path of Object.keys(configs).sort()) {
    const location = path.match(/\/edge\/([^/]+)\//)?.[1] ?? "core";
    const file = path.split("/").pop()!.replace(/\.conf$/, "");
    const local = routers[location];
    const ix = file.startsWith("ixfabric_") ? `ixFabric ${file.slice(9).toUpperCase()}` : exchanges[file];

    const config = configs[path].replace(/#.*/g, "");
    for (const block of config.split(/^\s*protocol\s+bgp\s+/m).slice(1)) {
      const asn = block.match(/\bneighbor\s+\S+\s+as\s+(\d+|LOCAL_AS)\s*;/)?.[1];
      if (!asn) continue;
      local.sessions++;
      if (asn === "LOCAL_AS") {
        // Each backbone link has a matching session at the core.
        if (location !== "core") links.push({ source: routers.core, target: local });
        continue;
      }

      let parent = local;
      if (ix) {
        const key = `${location}:${ix}`;
        if (!lans.has(key)) lans.set(key, attach(local, "ix", ix));
        parent = lans.get(key)!;
        parent.sessions++;
      }
      attach(parent, "peer", `AS${asn}`);
    }
  }

  // Settle at build time so visitors don't have to run a physics loop.
  const simulation = forceSimulation(nodes).stop()
    .force("links", forceLink<Node, typeof links[number]>(links)
      .distance(({ source }) => source.kind === "ix" ? 78 : 246)
      .strength(({ source }) => source.kind === "ix" ? 0.65 : 0.13))
    .force("charge", forceManyBody().strength(-260).distanceMax(380))
    .force("x", forceX<Node>(node => node.center[0]).strength(0.085))
    .force("y", forceY<Node>(node => node.center[1]).strength(0.085))
    .force("spacing", forceCollide<Node>().radius(node => node.kind === "peer" ? 34 : node.kind === "ix" ? 46 : 60));

  // Keep labels inside the 1440 × 900 layout and clear of the central navigation.
  for (let i = 0; i < 300; i++) {
    simulation.tick();
    for (const node of nodes) {
      node.x = Math.max(70, Math.min(1370, node.x));
      node.y = Math.max(42, Math.min(773, node.y));
      if (node.x > 265 && node.x < 1175 && node.y > 255 && node.y < 610) {
        if (node.x < 380) node.x = 265;
        else if (node.x > 1060) node.x = 1175;
        else node.y = node.y < 430 ? 255 : 610;
      }
    }
  }
  return { nodes, links };
}
