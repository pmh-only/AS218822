import { useEffect, useState } from "react";
import { Button, InlineLoading, InlineNotification, Select, SelectItem, Tag } from "@carbon/react";
import { Login, Logout, Renew } from "@carbon/icons-react";

async function request(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(20000), ...options });
  if (response.status === 204) return;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Peering service unavailable.");
  return body;
}

function Addresses({ asn, session }) {
  return <dl className="peering-addresses">
    <div><dt>Your source · AS{asn}</dt><dd><code>{session.remote}</code></dd></div>
    <div><dt>Your neighbor · AS218822</dt><dd><code>{session.source}</code></dd></div>
  </dl>;
}

function SessionState({ asn, session, protocols }) {
  if (session.suspended) return <Tag type="red">Membership no longer verified</Tag>;
  const protocol = protocols.find((p) => p.name === `ix_${session.lan}_as${asn}_v6`);
  if (protocol?.up == null) return <Tag type="gray">Requested · awaiting telemetry</Tag>;
  return protocol.up ? <Tag type="green">Established</Tag> : <Tag type="yellow">Configured · BGP down</Tag>;
}

export default function Peering({ protocols }) {
  const [auth, setAuth] = useState(null);
  const [asn, setAsn] = useState("");
  const [data, setData] = useState(null);
  const [selection, setSelection] = useState("");
  const [error, setError] = useState(location.search.includes("login=failed") ? "PeeringDB sign-in failed. Please try again." : "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const user = auth?.user;
  const network = user?.networks.find((item) => String(item.asn) === asn);
  const choice = data?.choices.find((item) => item.key === selection);

  useEffect(() => {
    request("/api/peering").then((value) => {
      setAuth(value);
      if (value.user?.networks.length) setAsn(String(value.user.networks[0].asn));
    }).catch((reason) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (!asn) return;
    let disposed = false;
    setData(null);
    setSelection("");
    setError("");
    request(`/api/peering/${asn}`).then((value) => {
      if (!disposed) setData(value);
    }).catch((reason) => { if (!disposed) setError(reason.message); });
    return () => { disposed = true; };
  }, [asn, revision]);

  async function change(method, session) {
    if (session && !window.confirm(`Remove the AS${asn} session at ${session.name}? This will stop BGP on our side.`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const logout = method === "logout";
      await request(logout ? "/auth/peeringdb/logout" : `/api/peering/${asn}`, {
        method: logout ? "POST" : method,
        headers: { "content-type": "application/json", "x-csrf-token": user.csrf },
        body: JSON.stringify(session ? { id: session.id } : { key: selection }),
      });
      if (logout) return location.replace("/peering");
      setMessage(session ? "Removal queued for the router." : "Request saved. Configure your router with the addresses below. BGP status updates automatically.");
      setRevision((n) => n + 1);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  return <div className="peering-layout">
    <section className="peering-form" aria-label="Peering request">
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Peering" subtitle={error} />}
      {message && <InlineNotification kind="success" lowContrast hideCloseButton title="Peering" subtitle={message} />}
      {!auth && !error && <InlineLoading description="Checking sign-in" />}
      {!auth && error && <Button href="/peering">Try again</Button>}
      {auth && !user && <>
        <h2>Connect your network</h2>
        {auth.enabled ? <>
          <p>Use a verified PeeringDB account with permission to create peering sessions. We’ll show the networks you manage and check where both networks have an active IPv6 port.</p>
          <Button href="/auth/peeringdb/login" renderIcon={Login}>Sign in with PeeringDB</Button>
        </> : <InlineNotification kind="warning" lowContrast hideCloseButton title="PeeringDB sign-in unavailable" />}
      </>}
      {!user && (auth || error) && <p>For manual requests, email <a href="mailto:pmh_only@pmh.codes">pmh_only@pmh.codes</a> with your ASN and preferred exchange.</p>}
      {user && <>
        <div className="section-heading"><strong>PeeringDB · {user.name}</strong>
          <Button kind="ghost" size="sm" disabled={busy} renderIcon={Logout} onClick={() => change("logout")}>Sign out</Button>
        </div>
        {!user.networks.length ? <p>No eligible networks. Check your verification status and peering session permissions in PeeringDB.</p> : <>
          <Select id="network" labelText="Your network" value={asn} disabled={busy}
            onChange={(event) => { setAsn(event.target.value); setData(null); setMessage(""); }}>
            {user.networks.map((n) => <SelectItem key={n.asn} value={String(n.asn)} text={`AS${n.asn} · ${n.name}`} />)}
          </Select>
          {!data && !error && <InlineLoading description="Checking shared exchanges" />}
          {data && (data.choices.length ? <>
            <Select id="exchange" labelText="Shared exchange and IPv6 port" value={selection} disabled={busy} onChange={(event) => setSelection(event.target.value)}>
              <SelectItem value="" text="Choose an exchange" />
              {data.choices.map((c) => <SelectItem key={c.key} value={c.key} text={`${c.name} · ${c.remote}`} />)}
            </Select>
            {choice && <Addresses asn={asn} session={choice} />}
            <Button disabled={busy || !choice} onClick={() => change("POST")}>{busy ? "Saving…" : "Request BGP session"}</Button>
          </> : <p>No additional shared exchanges are available. Check your IPv6 port and operational status in PeeringDB. Existing neighbors and offline routers are excluded.</p>)}
          <Button kind="ghost" size="sm" renderIcon={Renew} disabled={busy} onClick={() => setRevision((n) => n + 1)}>Recheck exchanges</Button>
          {error && <a href="/auth/peeringdb/login">Sign in again</a>}
        </>}
      </>}
    </section>
    <aside className="tunnel-help">
      <h2>Session details</h2>
      <ol>
        <li><span>1</span><div><strong>Choose a shared LAN</strong><p>Both IPv6 addresses come from PeeringDB. We check them again when you submit.</p></div></li>
        <li><span>2</span><div><strong>Configure your router</strong><p>We provision our side automatically. Use direct IPv6 unicast eBGP with remote AS218822.</p></div></li>
        <li><span>3</span><div><strong>Announce your own routes</strong><p>Send up to 1,000 RPKI Valid IPv6 prefixes, /12 through /48. The AS path may contain only your ASN. We announce 2a06:9801:ff0::/44.</p></div></li>
      </ol>
      <p className="tunnel-note"><a href="https://as218822.net/peering/">Read the peering policy</a></p>
    </aside>
    {data?.sessions.length > 0 && <section className="peering-sessions" aria-label="Requested sessions">
      <h2>Sessions for AS{asn}</h2>
      {data.sessions.map((session) => <article key={session.id}>
        <div><strong>{session.name}</strong> <SessionState asn={asn} session={session} protocols={protocols} /></div>
        <Addresses asn={asn} session={session} />
        {network?.canRemove && <Button kind="danger--ghost" size="sm" disabled={busy} onClick={() => change("DELETE", session)}>Remove session</Button>}
      </article>)}
    </section>}
  </div>;
}
