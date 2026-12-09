import { useState } from "react";

const AGENTS = [
  { name: "Research Agent A", posture: "Post-quantum", cls: "pq", mult: 2, keys: "Lamport, one-time" },
  { name: "Research Agent C", posture: "Hybrid", cls: "hy", mult: 1, keys: "Session key + Lamport" },
  { name: "Research Agent B", posture: "ECDSA only", cls: "ec", mult: 0.25, keys: "Session key" },
];
const BASE = 100;
const MAX = 200;

export function QDaySim() {
  const [tripped, setTripped] = useState(false);

  return (
    <div className={`sim card ${tripped ? "is-tripped" : ""}`}>
      <div className="sim-head">
        <div>
          <span className="sim-title">Q-Day simulator</span>
          <span className="sim-sub">Same reputation, different keys</span>
        </div>
        <span className={`canary-chip ${tripped ? "bad" : "ok"}`}>
          <span className="dot" />
          {tripped ? "Canary tripped" : "Canary intact"}
        </span>
      </div>

      <ul className="sim-rows">
        {AGENTS.map((a) => {
          const frozen = tripped && a.cls === "ec";
          const limit = frozen ? 0 : BASE * a.mult;
          return (
            <li key={a.name} className={frozen ? "frozen" : ""}>
              <div className="sim-row-top">
                <span className="sim-name">{a.name}</span>
                <span className="sim-limit mono">{limit.toFixed(2)}</span>
              </div>
              <div className="sim-bar">
                <span className={`fill ${a.cls}`} style={{ width: `${(limit / MAX) * 100}%` }} />
              </div>
              <div className="sim-row-bot">
                <span className={`tag ${a.cls}`}>
                  {a.posture} · {frozen ? "0" : a.mult}×
                </span>
                <span className="sim-note">
                  {frozen ? "Frozen: its signatures can be forged" : tripped && a.cls === "hy" ? "Switched to Lamport only" : a.keys}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="sim-foot">
        <span className="sim-bait mono">
          bait {tripped ? "0.00" : "10.00"} / 10.00 tUSD8
        </span>
        <button className={tripped ? "btn-ghost" : "btn-danger"} onClick={() => setTripped((t) => !t)}>
          {tripped ? "Reset" : "Simulate Q-Day"}
        </button>
      </div>
    </div>
  );
}
