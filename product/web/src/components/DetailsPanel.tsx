import { Fragment } from "react";
import type { Production } from "@syra-flow/shared";

/** Progressive disclosure: everything a curious or debugging person might want, closed by default. */
export function DetailsPanel({ p }: { p: Production }) {
  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const assetCosts = p.assets.filter((a) => a.costUsd);
  return (
    <section className="panel details" aria-labelledby="details-h">
      <div className="panel-h">
        <h2 id="details-h">Production details</h2>
        <span className="aside">{p.id}</span>
      </div>
      <div className="panel-b details-grid">
        <div>
          <h3>What the Director did</h3>
          <ol className="log">
            {[...p.activity].reverse().map((a, i) => (
              <li key={i}>
                <time>{time(a.at)}</time>
                {a.text}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Expertise used</h3>
          <div className="chips">
            {p.skillsLoaded.length ? p.skillsLoaded.map((s) => <span className="chip" key={s.id}>{s.title} {s.version}</span>) : <span className="chip">None yet</span>}
          </div>
          <h3 style={{ marginTop: 18 }}>Decisions</h3>
          <ul className="log">
            {p.decisions.map((d) => (
              <li key={d.id}>
                <b style={{ fontWeight: 500 }}>{d.topic}:</b> {d.choice}. {d.reason}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Cost so far</h3>
          <div className="costs">
            <span>Spent</span>
            <span className="n">${p.cost.spentUsd.toFixed(2)}</span>
            {p.cost.limitUsd != null && (
              <>
                <span>Limit for this production</span>
                <span className="n">${p.cost.limitUsd.toFixed(2)}</span>
              </>
            )}
            {assetCosts.map((a) => (
              <Fragment key={a.id}>
                <span style={{ color: "var(--mute)" }}>{a.title}</span>
                <span className="n" style={{ color: "var(--mute)" }}>${a.costUsd!.toFixed(2)}</span>
              </Fragment>
            ))}
          </div>
          <h3 style={{ marginTop: 18 }}>SYRA Studio</h3>
          <div style={{ fontSize: 13.5, overflowWrap: "anywhere" }}>
            {p.studio.projectDir ?? "No project yet"}
            <div style={{ color: "var(--mute)" }}>Connection: {p.studio.connection.replace("_", " ")}</div>
          </div>
        </div>
      </div>
    </section>
  );
}
