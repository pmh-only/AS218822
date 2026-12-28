import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPeering } from "./peering.mjs";

const origin = "https://bgp.pmh.codes";
const lan = { id: 113080, net_id: 43433, asn: 218822, status: "ok", operational: true,
  ix_id: 2447, ixlan_id: 2447, ipaddr6: "2001:7f8:d0::3:56c6:1", name: "4IXP" };
const peer = { ...lan, id: 323, net_id: 8, asn: 13335, ipaddr6: "2001:7f8:d0::a" };
const edge = { edge: "gre-gateway", lans: { 2447: lan.ipaddr6 }, reserved: ["2001:7f8:d0::b", "fd00:218:822:100::"] };
const routerToken = "t".repeat(32);

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), "peering-"));
  const env = { PEERING_DATABASE: join(directory, "sessions.db"), PEERINGDB_CLIENT_ID: "id",
    PEERINGDB_CLIENT_SECRET: "secret", PEERING_GRE_GATEWAY_TOKEN: routerToken, PEERING_AMSTERDAM_TOKEN: "x".repeat(32) };
  const state = {
    now: Date.now(), theirs: [peer], ours: [lan],
    profile: { verified_user: true, id: 7, name: "Alice", networks: [
      { id: 8, asn: 13335, name: "Example", manage_peering_sessions: 15 },
      { id: 9, asn: 234, name: "Read only", perms: 15, manage_peering_sessions: 1 },
      { id: 10, asn: 12345, name: "Read only", perms: 1 },
      ...[23456, 218822, 65535, 65536, 4200000000].map((asn) => ({ id: 7, asn, perms: 15 })),
    ] },
  };
  async function request(url, options) {
    if (url === "https://auth.peeringdb.com/oauth2/token/") {
      state.grant = options.body;
      return Response.json({ access_token: "private-token", expires_in: 3600 });
    }
    if (url === "https://auth.peeringdb.com/profile/v1") {
      assert.equal(options.headers.authorization, "Bearer private-token");
      return Response.json(state.profile);
    }
    if (state.offline) throw new Error("private upstream details");
    assert.match(url, /^https:\/\/www\.peeringdb\.com\/api\/netixlan\?asn=(218822|13335)$/);
    return Response.json({ data: url.endsWith("218822") ? state.ours : state.theirs });
  }
  function restart() {
    state.service?.close();
    state.service = createPeering({ env, request, now: () => state.now });
  }
  restart();
  t.after(() => { state.service.close(); rmSync(directory, { recursive: true }); });
  async function call(path, method = "GET", body, headers = {}) {
    const req = { method, headers: { cookie: state.cookie, origin, "x-csrf-token": state.csrf, ...headers } };
    return state.service.handle(req, null, (_, status, content, response) => {
      if (response?.["set-cookie"]) state.cookie = response["set-cookie"].split(";")[0];
      return { status, body: content && JSON.parse(content), ...response };
    }, new URL(path, origin), () => body);
  }
  async function login() {
    const redirect = await call("/auth/peeringdb/login");
    const params = new URL(redirect.location).searchParams;
    assert.equal(params.get("scope"), "profile networks");
    assert.match(redirect["set-cookie"], /Secure; HttpOnly; SameSite=Lax/);
    const callback = await call(`/auth/peeringdb/callback?code=code&state=${params.get("state")}`);
    assert.equal(callback.location, "/peering");
    assert.equal(createHash("sha256").update(state.grant.get("code_verifier")).digest("base64url"), params.get("code_challenge"));
    const { body } = await call("/api/peering");
    assert.doesNotMatch(JSON.stringify(body), /private-token|secret/);
    state.csrf = body.user.csrf;
    return body.user;
  }
  const sync = (inventory = edge, token = routerToken) => call("/api/peering/sync", "POST", inventory, { authorization: `Bearer ${token}` });
  const sessions = (method, body, headers) => call("/api/peering/13335", method, body, headers);
  return { state, restart, call, login, sync, sessions };
}

test("separate OAuth state, verified identity, network permissions, CSRF and expiry", async (t) => {
  const { state, call, login, sessions } = setup(t);
  await call("/auth/peeringdb/login");
  assert.equal((await call("/auth/peeringdb/callback?code=x&state=wrong")).location, "/peering?login=failed");
  assert.equal(state.grant, undefined);
  assert.equal((await sessions()).status, 401);
  state.profile.verified_user = false;
  assert.deepEqual((await login()).networks, []);
  state.profile.verified_user = true;
  assert.deepEqual((await login()).networks.map((n) => n.asn), [13335]);
  assert.equal((await call("/api/peering/234")).status, 403);
  assert.equal((await sessions("POST", {}, { origin: "https://invalid.example" })).status, 403);
  assert.equal((await sessions("POST", {}, { "x-csrf-token": "" })).status, 403);
  assert.equal((await call("/auth/peeringdb/logout", "POST")).status, 204);
  assert.equal((await sessions()).status, 401);
  await login();
  state.now += 901000;
  assert.equal((await sessions()).status, 401);
});

test("only active matching LANs, edge inventory and exact previously selected addresses qualify", async (t) => {
  const { state, login, sync, sessions } = setup(t);
  await login();
  assert.equal((await sync(edge, "wrong")).status, 403);
  assert.equal((await sync({ ...edge, lans: { 2447: "fd00:218:822:100::" } })).status, 400);
  assert.equal((await sync({ ...edge, reserved: ["invalid"] })).status, 400);
  assert.deepEqual((await sessions()).body.choices, []);
  assert.equal((await sync()).status, 200);
  const { key } = (await sessions()).body.choices[0];
  for (const change of [{ status: "deleted" }, { operational: false }, { ixlan_id: 8 }, { ix_id: 9 },
    { net_id: 9 }, { asn: 22 }, { ipaddr6: "1.1.1.1" }, { ipaddr6: "2001:7f8:d0::a%eth0" },
    { ipaddr6: lan.ipaddr6 }, { ipaddr6: "2001:7f8:d0::b" }, { ipaddr6: "2001:7f8:e0::2" }]) {
    state.theirs = [{ ...peer, ...change }];
    assert.deepEqual((await sessions()).body.choices, []);
  }
  state.theirs = [{ ...peer, ipaddr6: "2001:7f8:d0::c" }];
  assert.equal((await sessions("POST", { key })).status, 409);
  state.theirs = [peer];
  state.ours = [{ ...lan, operational: false }];
  assert.equal((await sessions("POST", { key })).status, 409);
  state.ours = [lan];
  state.profile.networks[0].manage_peering_sessions = 1;
  assert.equal((await sessions("POST", { key })).status, 403);
  state.profile.networks[0].manage_peering_sessions = 15;
  state.now += 91000;
  assert.equal((await sessions("POST", { key })).status, 409);
  assert.deepEqual((await sync()).body.sessions, []);
});

test("durable deduplicated requests, router isolation, membership revalidation and removal", async (t) => {
  const { state, restart, login, sync, sessions } = setup(t);
  await login();
  await sync();
  const { key } = (await sessions()).body.choices[0];
  const results = await Promise.all([1, 2].map(() => sessions("POST", { key, remote: "::1", asn: 1 })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  restart();
  const expected = [{ asn: 13335, lan: 2447, source: lan.ipaddr6, remote: peer.ipaddr6 }];
  assert.deepEqual((await sync()).body.sessions, expected);
  assert.deepEqual((await sync({ ...edge, edge: "amsterdam" }, "x".repeat(32))).body.sessions, []);
  state.now += 7 * 3600000;
  state.offline = true;
  await assert.rejects(state.service.recheck());
  assert.deepEqual((await sync()).body.sessions, expected);
  state.offline = false;
  state.now += 15 * 60000;
  state.theirs = [];
  await state.service.recheck();
  assert.deepEqual((await sync()).body.sessions, []);
  await login();
  const [row] = (await sessions()).body.sessions;
  assert.equal(row.suspended, 1);
  state.profile.networks[0].manage_peering_sessions = 4;
  assert.equal((await sessions("DELETE", row)).status, 403);
  state.profile.networks[0].manage_peering_sessions = 15;
  assert.equal((await sessions("DELETE", row)).status, 200);
  assert.deepEqual((await sessions()).body.sessions, []);
});
