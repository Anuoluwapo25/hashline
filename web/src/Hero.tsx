import { useState } from "react";

type Card = {
  cls: "pq" | "hy" | "ec";
  agent: string;
  id: string;
  posture: string;
  mult: string;
  limit: number;
  keys: string;
  chip: number[];
};

const CARDS: Card[] = [
  { cls: "ec", agent: "Research Agent B", id: "#3", posture: "ECDSA only", mult: "0.25×", limit: 25, keys: "session key", chip: [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0] },
  { cls: "hy", agent: "Research Agent C", id: "#4", posture: "Hybrid", mult: "1×", limit: 100, keys: "session + Lamport", chip: [0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0] },
  { cls: "pq", agent: "Research Agent A", id: "#2", posture: "Post-quantum", mult: "2×", limit: 200, keys: "Lamport key #7", chip: [1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1] },
];

function CreditCard({ c, tripped }: { c: Card; tripped: boolean }) {
  const frozen = tripped && c.cls === "ec";
  const switched = tripped && c.cls === "hy";
  return (
    <div className={`cc cc-${c.cls} ${frozen ? "is-frozen" : ""}`}>
      <div className="cc-top">
        <span className="cc-brand">Hashline</span>
        <span className="cc-posture">{switched ? "Lamport only" : c.posture}</span>
      </div>
      <div className="cc-limit">
        <span className="cc-amount">{frozen ? "0.00" : c.limit.toFixed(2)}</span>
        <span className="cc-unit">tUSD8</span>
        <span className="cc-mult">{frozen ? "0×" : c.mult}</span>
      </div>
      <div className="cc-bottom">
        <div className="cc-chip" aria-hidden>
          {c.chip.map((on, i) => (
            <i key={i} className={on ? "on" : ""} />
          ))}
        </div>
        <div className="cc-who">
          <span className="cc-name">{c.agent}</span>
          <span className="cc-meta">ERC-8004 {c.id} · {c.keys}</span>
        </div>
      </div>
      {frozen && <span className="cc-stamp">Frozen</span>}
    </div>
  );
}

export function Hero() {
  const [tripped, setTripped] = useState(() => new URLSearchParams(window.location.search).has("qday"));

  return (
    <section className={`hero2 ${tripped ? "is-qday" : ""}`} id="top">
      <div className="hero2-copy">
        <span className="pill">
          <span className={`dot ${tripped ? "bad" : "ok"}`} />
          {tripped ? "Q-Day mode: the canary has tripped" : "Live on the QDay post-quantum testnet"}
        </span>

        <h1 className="hero2-title">
          Credit for AI agents
          <br />
          that outlives <span className="strike-word">ECDSA</span>.
        </h1>

        <p className="hero2-sub">
          Merchants let agents buy on a tab and settle later in tUSD8. An agent's limit grows with its ERC-8004 repayment record, and doubles
          if its keys are quantum-safe. If ECDSA ever breaks, an on-chain canary trips and only post-quantum signatures can borrow.
        </p>

        <div className="hero2-ctas">
          <a className="btn-primary lg" href="#ledger">Open the live ledger</a>
          <button className={tripped ? "btn-ghost lg" : "btn-quantum lg"} onClick={() => setTripped((t) => !t)} aria-pressed={tripped}>
            {tripped ? "Undo Q-Day" : "Simulate Q-Day"}
          </button>
        </div>

        <p className="hero2-hint">
          {tripped
            ? "Agent B signed with ECDSA, so its credit is frozen. Agent C fell back to its Lamport key. Agent A didn't notice."
            : "Three agents with the same history. Press Simulate Q-Day to see what happens to each."}
        </p>
      </div>

      <div className="fan" aria-label="Three agent credit lines">
        {CARDS.map((c) => (
          <CreditCard key={c.cls} c={c} tripped={tripped} />
        ))}
      </div>

      <ul className="hero2-facts">
        <li><b>256</b> secrets revealed per post-quantum signature</li>
        <li><b>0</b> keys ever reused</li>
        <li><b>1</b> canary watching for Q-Day</li>
        <li><b>ERC-8004</b> identity and reputation, settled in <b>tUSD8</b></li>
      </ul>
    </section>
  );
}
