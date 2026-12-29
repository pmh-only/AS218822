import { useState } from "react";
import { Button, InlineLoading, InlineNotification, Tag, TextInput } from "@carbon/react";
import { ArrowRight } from "@carbon/icons-react";
import { Panel } from "./MonitoringWidgets.jsx";

const queries = { route: "BGP route", ping: "Ping", traceroute: "Traceroute" };

export default function LookingGlass() {
  const [type, setType] = useState("route");
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (loading || !target.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/query", {
        method: "POST",
        credentials: "omit",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, target: target.trim() }),
        signal: AbortSignal.timeout(55_000),
      });
      const data = response.headers.get("content-type")?.includes("application/json") ? await response.json() : null;
      if (!response.ok || !data?.output) {
        setError(data?.error || `Looking glass unavailable (HTTP ${response.status}). Try again later.`);
      } else {
        setResult(data);
      }
    } catch (reason) {
      setError(reason.name === "TimeoutError" ? "The query timed out." : "Could not reach the looking glass. Try again later.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="monitoring-grid looking-glass">
    <div className="span-4">
      <Panel title="Query">
        <form onSubmit={submit}>
          <fieldset disabled={loading}>
            <legend>Query type</legend>
            {Object.entries(queries).map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="query-type" value={value} checked={type === value} onChange={() => setType(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          <TextInput
            id="query-target"
            labelText="Target"
            helperText={type === "route" ? "IPv6 address, prefix, or hostname" : "Public IPv6 address or hostname"}
            placeholder={type === "route" ? "2a06:9801:ff0::/44" : "one.one.one.one"}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            readOnly={loading}
            required
          />
          <Button type="submit" renderIcon={ArrowRight} disabled={loading || !target.trim()}>Run query</Button>
        </form>
      </Panel>
    </div>
    <div className="span-8">
      <Panel title="Output">
        <div aria-live="polite">
          {loading ? <InlineLoading description={`Running ${queries[type]}…`} />
            : error ? <InlineNotification kind="error" lowContrast hideCloseButton title="Query failed" subtitle={error} />
            : result ? <>
              <div className="query-summary">
                <Tag type={result.exitCode === 0 ? "green" : "red"}>Exit {result.exitCode}</Tag>
                <span>{queries[result.type]} · {result.target}{result.resolvedTarget && ` (${result.resolvedTarget})`}</span>
                <span>{result.location} · {result.elapsedMs} ms</span>
              </div>
              <pre>{result.output}</pre>
            </> : <p>Run a query to see the router’s response here.</p>}
        </div>
      </Panel>
    </div>
  </div>;
}
