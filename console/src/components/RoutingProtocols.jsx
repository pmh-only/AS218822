import { Empty, Panel, State, TelemetryTable, number, percent, reading, samples, time } from "./MonitoringWidgets.jsx";

export default function RoutingProtocols({ data, loading, stale, clock, range }) {
  const protocols = data?.protocols ?? [];
  const routerSamples = samples(data, "routers");
  const edgeCollectors = samples(data, "edgeCollectors");
  const locations = [...new Set([
    ...protocols.map((protocol) => protocol.location),
    ...[...routerSamples, ...edgeCollectors].map((sample) => sample.labels.location),
  ])].sort();
  const columns = [
    ["name", "Protocol"],
    ["type", "Type"],
    ["up", "State", (value, row) => <State value={value} up={row.type === "BGP" ? "Established" : "Up"} stale={row.stale} />],
    ["availability", `Availability / ${range}`, percent],
    ["changes", "State changes", number],
    ["observed", "Last sample", time],
  ];

  return <Panel title="Routing protocols by router" description="BGP, RPKI, and supporting protocols on each router. Availability and changes use 30-second logical session samples across pod replacements; transitions are not outage counts.">
    {locations.map((location) => {
      const collectorDown = reading(data, "edgeCollectors", { location }) === 0;
      const rows = protocols.filter((protocol) => protocol.location === location).map((protocol) => ({
        id: `${protocol.type}-${protocol.name}`, name: protocol.name, type: protocol.type,
        up: protocol.up, observed: protocol.observedAt,
        stale: stale || collectorDown || Boolean(protocol.observedAt && clock - new Date(protocol.observedAt).getTime() > 180000),
        availability: reading(data, "sessionAvailability", { protocol: protocol.name, location }),
        changes: reading(data, "sessionChanges", { protocol: protocol.name, location }),
      }));
      return <div className="routing-protocols" key={location}>
        <h4>{location}</h4>
        {rows.length
          ? <TelemetryTable title={`${location} protocols`} searchable pageSize={25} rows={rows} columns={columns} />
          : <Empty error={data.metrics.protocols?.state === "error"}>{collectorDown ? "The edge collector is unreachable. Session state is unavailable." : "No protocols reported by this router."}</Empty>}
      </div>;
    })}
    {!locations.length && <Empty loading={loading} error={data?.metrics.protocols?.state === "error"}>No protocols reported. Check collector health in Data sources.</Empty>}
  </Panel>;
}
