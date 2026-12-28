import { createHash, randomBytes } from "node:crypto";
import { BlockList, isIPv6 } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { validCsrf } from "./tunnels.mjs";

const provider = "https://auth.peeringdb.com";
const checkInterval = 6 * 3600000;
const token = () => randomBytes(32).toString("base64url");
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const publicAsn = (n) => positive(n) && n < 4200000000 && ![23456, 218822].includes(n)
  && (n < 64496 || n >= 65552);
const canonicalIPv6 = (ip) => typeof ip === "string" && /^[\da-f:]+$/i.test(ip) && isIPv6(ip)
  ? new URL(`http://[${ip}]`).hostname.slice(1, -1) : null;
function ipv6(ip) {
  const address = canonicalIPv6(ip);
  return address && /^[23]/.test(address) ? address : null;
}

function managedNetworks(profile) {
  if (profile?.verified_user !== true || !positive(profile.id) || !Array.isArray(profile.networks)) return [];
  return profile.networks.flatMap((net) => {
    // Grainy CREATE on the sessions namespace. Older profiles lack this field.
    const perms = Object.hasOwn(net, "manage_peering_sessions")
      ? net.manage_peering_sessions : net.perms === 15 ? 15 : 0;
    if (!positive(net.id) || !publicAsn(net.asn) || !positive(perms) || !(perms & 4)) return [];
    return [{ id: net.id, asn: net.asn, name: String(net.name), canRemove: Boolean(perms & 8) }];
  });
}

function sharedLans(ours, theirs, network) {
  const active = (row, asn, id) => row.status === "ok" && row.operational === true
    && row.asn === asn && row.net_id === id && positive(row.id) && positive(row.ix_id)
    && positive(row.ixlan_id) && ipv6(row.ipaddr6);
  const options = [];
  for (const local of ours) {
    const source = active(local, 218822, 43433);
    if (!source) continue;
    const subnet = new BlockList();
    subnet.addSubnet(source, 64, "ipv6");
    for (const peer of theirs) {
      const remote = active(peer, network.asn, network.id);
      if (!remote || peer.ixlan_id !== local.ixlan_id || peer.ix_id !== local.ix_id
          || remote === source || !subnet.check(remote, "ipv6")) continue;
      options.push({
        lan: local.ixlan_id, name: String(local.name), source, remote,
        key: [local.id, peer.id, local.ixlan_id, source, remote].join("/"),
      });
    }
  }
  return options;
}

function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, asn INTEGER NOT NULL, network INTEGER NOT NULL,
    edge TEXT NOT NULL, lan INTEGER NOT NULL, name TEXT NOT NULL,
    source TEXT NOT NULL, remote TEXT NOT NULL, selection TEXT NOT NULL,
    requester INTEGER NOT NULL, created INTEGER NOT NULL, next_check INTEGER NOT NULL,
    suspended INTEGER NOT NULL DEFAULT 0, UNIQUE(asn, lan), UNIQUE(remote)
  ) STRICT`);
  return db;
}

export function createPeering({ env = process.env, request = fetch, now = Date.now } = {}) {
  const db = env.PEERING_DATABASE ? openStore(env.PEERING_DATABASE) : null;
  const edges = new Map();
  for (const edge of ["gre-gateway", "amsterdam", "switzerland"]) {
    const secret = env[`PEERING_${edge.replace("-", "_").toUpperCase()}_TOKEN`];
    if (!secret) continue;
    if (!/^[\w-]{32,128}$/.test(secret)) throw new Error(`Invalid peering token for ${edge}`);
    edges.set(edge, { secret, seen: null });
  }
  const client = env.PEERINGDB_CLIENT_ID;
  const secret = env.PEERINGDB_CLIENT_SECRET;
  const enabled = Boolean(db && client && secret && edges.size);
  const origin = env.PEERING_ORIGIN ?? "https://bgp.pmh.codes";
  if (new URL(origin).origin !== origin || !origin.startsWith("https://")) throw new Error("Invalid PEERING_ORIGIN");
  const callback = `${origin}/auth/peeringdb/callback`;
  const cookie = (id, seconds) => `__Host-peering=${id}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
  const logins = new Map();
  const users = new Map();
  const online = (edge) => edge.seen !== null && now() - edge.seen < 90000;

  async function get(url, options = {}) {
    const result = await request(url, { ...options, redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "AS218822-peering/1.0 (+https://as218822.net/peering/)", ...options.headers } });
    if (!result.ok) throw new Error("PeeringDB unavailable");
    return result.json();
  }

  const profile = (access) => get(`${provider}/profile/v1`, { headers: { authorization: `Bearer ${access}` } });
  async function memberships(network) {
    const rows = await Promise.all([218822, network.asn].map(async (asn) => {
      const result = await get(`https://www.peeringdb.com/api/netixlan?asn=${asn}`);
      if (!Array.isArray(result.data) || result.meta?.error || result.meta?.pagination?.next) throw new Error("Incomplete memberships");
      return result.data;
    }));
    return sharedLans(...rows, network);
  }

  // Check one stored pair per tick. Transport failures leave the previous decision intact.
  let checking = false;
  async function recheck() {
    if (!db || checking) return;
    checking = true;
    try {
      const row = db.prepare("SELECT * FROM sessions WHERE next_check <= ? ORDER BY next_check LIMIT 1").get(now());
      if (!row) return;
      // Schedule a shorter retry on errors without starving other networks.
      db.prepare("UPDATE sessions SET next_check=? WHERE id=?").run(now() + 15 * 60000, row.id);
      const choices = await memberships({ asn: row.asn, id: row.network });
      const valid = choices.some((item) => item.key === row.selection);
      db.prepare("UPDATE sessions SET next_check=?, suspended=? WHERE id=? AND selection=?")
        .run(now() + checkInterval, valid ? 0 : 1, row.id, row.selection);
    } finally { checking = false; }
  }
  const timer = db && setInterval(() => {
    recheck().catch(() => console.warn("PeeringDB session recheck failed"));
  }, 60000).unref();

  async function handle(req, res, respond, url, jsonBody) {
    const path = url.pathname;
    const json = (status, value) => respond(res, status, JSON.stringify(value), { "content-type": "application/json" });
    const fail = (status, error) => json(status, { error });
    const redirect = (location, value) => respond(res, 302, "", { location, "set-cookie": value });
    const id = req.headers.cookie?.match(/(?:^|;\s*)__Host-peering=([\w-]+)(?:;|$)/)?.[1];
    const method = req.method;
    try {
      if (path === "/api/peering/sync" && method === "POST") {
        const { edge, lans, reserved } = await jsonBody(req) ?? {};
        const router = edges.get(edge);
        if (!db || !router || !validCsrf({ csrf: `Bearer ${router.secret}` }, req.headers.authorization)) return fail(403, "Unauthorized router");
        if (!lans || !Object.keys(lans).length || !Object.keys(lans).every((key) => /^[1-9]\d*$/.test(key))
            || !Array.isArray(reserved) || !Object.values(lans).every(ipv6) || !reserved.every(canonicalIPv6)) return fail(400, "Invalid inventory");
        router.lans = Object.fromEntries(Object.entries(lans).map(([lan, ip]) => [lan, ipv6(ip)]));
        // Static neighbors include private core links; they can only exclude addresses.
        router.reserved = new Set(reserved.map(canonicalIPv6));
        router.seen = now();
        const sessions = db.prepare("SELECT asn, lan, source, remote FROM sessions WHERE edge=? AND suspended=0 ORDER BY lan, asn").all(edge)
          .filter((s) => router.lans[s.lan] === s.source && !router.reserved.has(s.remote));
        return json(200, { edge, sessions });
      }

      for (const map of [users, logins]) {
        for (const [key, entry] of map) if (entry.expires <= now()) map.delete(key);
      }
      const user = users.get(id);
      if (path === "/api/peering" && method === "GET") {
        return json(200, { enabled, user: user ? { name: user.name, networks: user.networks, csrf: user.csrf } : null });
      }
      if (!enabled) return fail(503, "Peering sign-in is unavailable.");
      if (path === "/auth/peeringdb/login" && method === "GET") {
        if (logins.size >= 1024 || users.size >= 1024) return fail(429, "Try again later.");
        const key = token(), state = token(), verifier = token();
        logins.set(key, { state, verifier, expires: now() + 600000 });
        const params = new URLSearchParams({
          client_id: client, redirect_uri: callback, response_type: "code", scope: "profile networks",
          state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
        });
        return redirect(`${provider}/oauth2/authorize/?${params}`, cookie(key, 600));
      }
      if (path === "/auth/peeringdb/callback" && method === "GET") {
        const tx = logins.get(id);
        logins.delete(id);
        const params = url.searchParams;
        if (!tx || params.get("state") !== tx.state || params.has("error") || !params.get("code")
            || params.getAll("state").length !== 1 || params.getAll("code").length !== 1) throw new Error("Invalid callback");
        const result = await get(`${provider}/oauth2/token/`, {
          method: "POST", body: new URLSearchParams({
            grant_type: "authorization_code", client_id: client, client_secret: secret,
            redirect_uri: callback, code: params.get("code"), code_verifier: tx.verifier,
          }),
        });
        const age = Math.min(900, Number(result.expires_in));
        if (!result.access_token || !positive(age)) throw new Error("Invalid token response");
        const person = await profile(result.access_token);
        if (!positive(person.id)) throw new Error("Invalid profile");
        const key = token();
        users.set(key, { id: person.id, name: String(person.name), networks: managedNetworks(person),
          access: result.access_token, csrf: token(), expires: now() + age * 1000 });
        return redirect("/peering", cookie(key, age));
      }
      if (!user) return fail(401, "Sign in with PeeringDB again.");
      if (method !== "GET" && (req.headers.origin !== origin || !validCsrf(user, req.headers["x-csrf-token"]))) return fail(403, "Refresh and try again.");
      if (path === "/auth/peeringdb/logout" && method === "POST") {
        users.delete(id);
        return respond(res, 204, "", { "set-cookie": cookie("", 0) });
      }
      const match = /^\/api\/peering\/([1-9]\d{0,9})$/.exec(path);
      if (!match || !["GET", "POST", "DELETE"].includes(method)) return fail(404, "Unknown peering endpoint.");
      const asn = Number(match[1]);
      const network = user.networks.find((n) => n.asn === asn);
      if (!network) return fail(403, "No permission for this network.");
      const body = method === "GET" ? null : await jsonBody(req);
      if (method !== "GET") {
        const person = await profile(user.access);
        const current = managedNetworks(person).find((n) => n.asn === asn && n.id === network.id);
        if (users.get(id) !== user || now() >= user.expires) return fail(401, "Sign in with PeeringDB again.");
        if (!current || person.id !== user.id || (method === "DELETE" && !current.canRemove)) return fail(403, "No permission for this change.");
        if (method === "DELETE") {
          if (!positive(body?.id)) return fail(400, "Choose a session.");
          db.prepare("DELETE FROM sessions WHERE id=? AND asn=? AND network=?").run(body.id, asn, network.id);
          return json(200, { removed: true });
        }
      }
      const choices = [];
      for (const item of await memberships(network)) {
        for (const [edge, router] of edges) {
          if (online(router) && router.lans[item.lan] === item.source && !router.reserved.has(item.remote)) {
            choices.push({ ...item, edge });
          }
        }
      }
      if (method === "GET") {
        const sessions = db.prepare("SELECT id, lan, name, source, remote, created, suspended FROM sessions WHERE asn=? AND network=?").all(asn, network.id);
        return json(200, { sessions, choices: choices.filter((c) => !sessions.some((s) => s.lan === c.lan)) });
      }
      const choice = choices.find((c) => c.key === body?.key);
      if (!choice) return fail(409, "Exchange membership changed or the router is unavailable. Refresh and check again.");
      if (users.get(id) !== user || now() >= user.expires) return fail(401, "Sign in with PeeringDB again.");
      const result = db.prepare(`INSERT INTO sessions (asn,network,edge,lan,name,source,remote,selection,requester,created,next_check)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`).run(asn, network.id, choice.edge, choice.lan,
        choice.name, choice.source, choice.remote, choice.key, user.id, now(), now() + checkInterval);
      if (!result.changes) return fail(409, "A session already exists at this LAN or address.");
      return json(201, { requested: true });
    } catch (error) {
      if (path === "/auth/peeringdb/callback") return redirect("/peering?login=failed", cookie("", 0));
      if ([400, 413].includes(error.status)) return fail(error.status, error.message);
      return fail(503, "Could not verify or save peering information. Try again shortly.");
    }
  }
  return { handle, recheck, close() { clearInterval(timer); db?.close(); } };
}
