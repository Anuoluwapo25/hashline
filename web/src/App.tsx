import type { ReactNode } from "react";
import { configured } from "./chain";
import { LamportViz } from "./LamportViz";
import { Ledger } from "./Ledger";
import { QDaySim } from "./QDaySim";

export default function App() {
  return (
    <>
      <Nav />
      <main className="wrap">
        <Hero />
        <Problem />
        <Steps />
        <section id="keys" className="block">
          <BlockHead kicker="Post-quantum signatures" title="Every payment burns a key." body="A Lamport key is a list of 256 secret pairs. Signing a payment reveals one secret from each pair, picked by the payment's hash. The key can never sign again, so each signature also names the next key." />
          <div className="card pad">
            <LamportViz />
          </div>
        </section>
        <Pricing />
        <Canary />
        <section id="ledger" className="block">
          <BlockHead kicker="Live on Aevum testnet" title="The ledger." body="Read straight from the chain every few seconds. Every number links to a transaction." />
          {configured ? <Ledger /> : <NotConnected />}
        </section>
        <BuiltOn />
      </main>
      <footer className="footer">
        <div className="wrap footer-inner">
          <Logo />
          <span>Aevum Builder Challenge #1 · DeFi · settled in tUSD8</span>
        </div>
      </footer>
    </>
  );
}

/* ───────── chrome ───────── */

function Logo() {
  // a 3×3 "hash" of key pairs: the brand mark is a tiny Lamport grid
  const cells = [1, 0, 1, 0, 1, 1, 1, 0, 0];
  return (
    <a href="#top" className="logo" aria-label="Hashline home">
      <span className="logo-mark" aria-hidden>
        {cells.map((c, i) => (
          <i key={i} className={c ? "on" : ""} />
        ))}
      </span>
      <span className="logo-word">Hashline</span>
    </a>
  );
}

function Nav() {
  return (
    <nav className="nav">
      <div className="wrap nav-inner">
        <Logo />
        <div className="nav-links">
          <a href="#problem">Why</a>
          <a href="#how">How it works</a>
          <a href="#keys">Keys</a>
          <a href="#canary">Q-Day</a>
          <a href="#ledger" className="btn-ghost sm">Live ledger</a>
        </div>
      </div>
    </nav>
  );
}

function BlockHead({ kicker, title, body }: { kicker: string; title: string; body?: string }) {
  return (
    <header className="block-head">
      <span className="kicker">{kicker}</span>
      <h2>{title}</h2>
      {body && <p>{body}</p>}
    </header>
  );
}

/* ───────── sections ───────── */

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="fade-in">
        <span className="pill">
          <span className="dot ok" /> Built on the QDay post-quantum testnet
        </span>
        <h1>
          Credit for AI agents.
          <br />
          <span className="honey">Priced for Q-Day.</span>
        </h1>
        <p className="hero-sub">
          Agents buy from merchants on a tab and pay later in tUSD8. How much they can borrow depends on their repayment record and on how
          well their keys would hold up against a quantum computer.
        </p>
        <div className="hero-ctas">
          <a className="btn-primary lg" href="#ledger">Open the live ledger</a>
          <a className="text-link" href="#how">How it works →</a>
        </div>
      </div>
      <div className="hero-side">
        <QDaySim />
      </div>
    </section>
  );
}

function Problem() {
  const items = [
    ["Agents can't pre-pay everything", "An agent paying per API call can't top up a wallet before every request. Businesses get tabs and net-30 terms. Agents get nothing."],
    ["IOUs signed with ECDSA expire", "When a quantum computer can derive a private key from a public one, anyone can borrow in an agent's name, and agents can deny every IOU they ever signed."],
    ["Nobody is watching for it", "Lenders treat every key as equally safe, and no protocol would notice the day ECDSA breaks. It would just keep lending."],
  ];
  return (
    <section id="problem" className="block">
      <BlockHead kicker="The problem" title="Agents are about to borrow on borrowed time." />
      <div className="problem">
        {items.map(([t, b], i) => (
          <div key={t} className="problem-item">
            <span className="num">0{i + 1}</span>
            <h3>{t}</h3>
            <p>{b}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

function Steps() {
  const steps: [ReactNode, string, string][] = [
    [<Icon d="M4 12h12M12 6l6 6-6 6" />, "Ask", "The agent calls a merchant's API."],
    [<Icon d="M12 3v18M7 8h7a3 3 0 010 6H8" />, "Get a price", "The merchant answers 402 Payment Required, with the price and the agent's running total."],
    [<Icon d="M4 20l4-1 11-11-3-3L5 16l-1 4zM14 6l3 3" />, "Sign an IOU", "The agent checks the total against its own records, then signs: with a session key, or a one-time Lamport key."],
    [<Icon d="M4 7h16M4 12h16M4 17h10" />, "Settle", "The data arrives instantly. The merchant settles many IOUs in one transaction."],
    [<Icon d="M5 13l4 4L19 7" />, "Repay, earn", "The owner repays in tUSD8. The agent gets ERC-8004 reputation and its limit grows."],
  ];
  return (
    <section id="how" className="block">
      <BlockHead kicker="How it works" title="A tab that settles itself." body="One HTTP round trip per call. No gas until settlement." />
      <ol className="steps">
        {steps.map(([icon, t, b], i) => (
          <li key={t}>
            <div className="step-top">
              <span className="step-icon">{icon}</span>
              <span className="num">0{i + 1}</span>
            </div>
            <h3>{t}</h3>
            <p>{b}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Pricing() {
  const tiers = [
    { cls: "ec", name: "ECDSA only", mult: "0.25×", how: "Session key with spending cap and expiry", after: "Frozen. Debts can still be repaid." },
    { cls: "hy", name: "Hybrid", mult: "1×", how: "Session key day to day, Lamport key on standby", after: "Switches to Lamport signing on its own" },
    { cls: "pq", name: "Post-quantum", mult: "2×", how: "A fresh Lamport key for every payment", after: "Nothing changes" },
  ];
  return (
    <section className="block">
      <BlockHead kicker="Quantum posture" title="Better keys, more credit." body="Credit limit = reputation limit × posture multiplier. The reputation part comes from ERC-8004 feedback that Hashline itself writes: 100 for on time, 60 for late, 0 for a default." />
      <div className="tiers">
        {tiers.map((t) => (
          <div key={t.name} className={`card tier ${t.cls}`}>
            <span className={`tag ${t.cls}`}>{t.name}</span>
            <span className="tier-mult">{t.mult}</span>
            <dl>
              <dt>Signs with</dt>
              <dd>{t.how}</dd>
              <dt>After Q-Day</dt>
              <dd>{t.after}</dd>
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

function Canary() {
  return (
    <section id="canary" className="block canary-block">
      <div>
        <BlockHead kicker="The Quantum Canary" title="A trap only a quantum computer can spring." />
        <p className="prose">
          We create an ECDSA wallet, put its public key on-chain, lock tUSD8 bait in it, and destroy the private key. From then on the only way to
          move that bait is to work the key out from the public key, which is exactly what breaking ECDSA means.
        </p>
        <p className="prose">If the bait ever moves, anyone can call <code>trip()</code>, and Hashline switches to Q-Day mode:</p>
        <ul className="checks">
          <li>ECDSA-only agents are frozen</li>
          <li>Owner keys can't change settings, since they could be forged</li>
          <li>Only Lamport-signed draws go through</li>
          <li>Repayments stay open, so no debt disappears</li>
        </ul>
      </div>
      <ol className="card pad trail">
        <li><span className="num">T0</span>Public key on-chain, private key destroyed</li>
        <li><span className="num">T1</span>10 tUSD8 of bait locked, canary armed</li>
        <li><span className="num">T?</span>The bait moves. Nobody should be able to sign for that wallet.</li>
        <li className="hot"><span className="num">T?+1</span><code>trip()</code>: Q-Day mode across the protocol</li>
      </ol>
    </section>
  );
}

function BuiltOn() {
  const items = [
    ["tUSD8", "Tabs, repayments and canary bait"],
    ["ERC-8004 identity", "Every agent and merchant is an on-chain identity"],
    ["ERC-8004 reputation", "Repayment history drives credit limits"],
    ["Session keys", "Spending caps, expiry, instant revoke"],
    ["Lamport verifier", "Post-quantum signatures checked in Solidity"],
    ["HTTP 402", "Pay-per-call pricing, answered with IOUs"],
  ];
  return (
    <section className="block">
      <BlockHead kicker="Under the hood" title="Built on QDay." />
      <div className="built">
        {items.map(([k, v]) => (
          <div key={k} className="built-item">
            <h3>{k}</h3>
            <p>{v}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function NotConnected() {
  return (
    <div className="card pad notice-card">
      <h3>The ledger fills in once the contracts are live on the Aevum testnet.</h3>
      <p>
        It will show every agent's credit line, signing posture and burned keys, the canary's status, and each draw, repayment and default
        with an explorer link.
      </p>
    </div>
  );
}
