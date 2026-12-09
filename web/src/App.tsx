import { useState } from "react";
import { BaseError, ContractFunctionRevertedError, maxUint256, type Address, type Hex, type WalletClient } from "viem";
import { addrUrl, client, config, configured, connectWallet, erc20Abi, fmt, hashlineAbi, short, txUrl } from "./chain";
import { useHashline, type AgentView, type Snapshot } from "./useHashline";

/* ───────────────────────────── page ───────────────────────────── */

export default function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Problem />
        <Solution />
        <Flow />
        <Pricing />
        <QDay />
        <section id="ledger" className="section">
          <div className="wrap">
            <SectionHead n="06" title="Live ledger" lede="Everything below is read straight from the Aevum testnet. Nothing is cached or mocked." />
            {configured ? <Ledger /> : <NotConnected />}
          </div>
        </section>
        <Stack />
      </main>
      <footer className="footer">
        <div className="wrap footer-inner">
          <span className="wordmark small">Hashline</span>
          <span>Built for Aevum Builder Challenge #1 · DeFi track · QDay testnet · tUSD8</span>
        </div>
      </footer>
    </>
  );
}

function Nav() {
  return (
    <nav className="nav">
      <div className="wrap nav-inner">
        <a href="#top" className="wordmark">Hashline</a>
        <div className="nav-links">
          <a href="#problem">Problem</a>
          <a href="#solution">Solution</a>
          <a href="#flow">How it works</a>
          <a href="#qday">Q-Day</a>
          <a href="#ledger" className="nav-cta">Live ledger</a>
        </div>
      </div>
    </nav>
  );
}

function SectionHead({ n, title, lede }: { n: string; title: string; lede?: string }) {
  return (
    <header className="section-head">
      <span className="section-num">{n}</span>
      <h2>{title}</h2>
      {lede && <p className="lede">{lede}</p>}
    </header>
  );
}

/* ───────────────────────────── story ───────────────────────────── */

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="wrap hero-grid">
        <div>
          <p className="eyebrow">Agent credit on QDay · settled in tUSD8</p>
          <h1>
            Credit for AI agents
            <br />
            that survives Q-Day.
          </h1>
          <p className="hero-sub">
            Hashline lets AI agents buy from merchants on a tab and pay later in tUSD8. Each agent's credit limit depends on two things:
            its repayment history, recorded as ERC-8004 reputation, and how well its keys would hold up against a quantum computer.
          </p>
          <div className="hero-ctas">
            <a className="btn" href="#ledger">See the live ledger</a>
            <a className="btn btn-quiet" href="#flow">How a payment works</a>
          </div>
        </div>
        <Statement />
      </div>
    </section>
  );
}

/** A printed "credit statement": the core idea in one glance. */
function Statement() {
  const rows = [
    { name: "Research Agent A", sig: "Post-quantum", cls: "pq", base: "100.00", mult: "2.00×", limit: "200.00" },
    { name: "Research Agent C", sig: "Hybrid", cls: "hy", base: "100.00", mult: "1.00×", limit: "100.00" },
    { name: "Research Agent B", sig: "ECDSA only", cls: "ec", base: "100.00", mult: "0.25×", limit: "25.00" },
  ];
  return (
    <figure className="statement" aria-label="Example credit statement">
      <div className="statement-head">
        <span>Credit statement</span>
        <span className="mono">tUSD8</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Agent</th>
            <th className="num">Reputation limit</th>
            <th className="num">Quantum ×</th>
            <th className="num">Credit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>
                {r.name}
                <span className={`tag ${r.cls}`}>{r.sig}</span>
              </td>
              <td className="num mono">{r.base}</td>
              <td className="num mono">{r.mult}</td>
              <td className="num mono strong">{r.limit}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption>Same history, different keys, so different credit. Each agent's limit is its reputation limit times its quantum multiplier.</figcaption>
    </figure>
  );
}

function Problem() {
  const items = [
    {
      t: "Agents need to buy before they earn",
      d: "An agent paying per API call can't top up a wallet before every request. Businesses solved this long ago with tabs and net-30 invoices. Agents have nothing like it.",
    },
    {
      t: "An IOU is only as good as its signature",
      d: "Agent wallets sign with ECDSA. Once a quantum computer can derive a private key from a public key, an attacker can borrow in the agent's name, and the agent can disown every IOU it ever signed.",
    },
    {
      t: "No one prices that risk, or notices when it arrives",
      d: "Lenders treat every key as equally safe. And nothing on-chain would tell a protocol that the day ECDSA breaks has already come.",
    },
  ];
  return (
    <section id="problem" className="section">
      <div className="wrap">
        <SectionHead n="01" title="The problem" lede="Agent payments are arriving, and agent credit will follow. Both are being built on signatures with an expiry date." />
        <div className="cols-3">
          {items.map((x, i) => (
            <div key={x.t} className="point">
              <span className="point-n mono">{String(i + 1).padStart(2, "0")}</span>
              <h3>{x.t}</h3>
              <p>{x.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Solution() {
  const rows = [
    ["Tabs, not top-ups", "Merchants serve API calls on credit. The agent signs an off-chain voucher for each call, and the merchant settles many calls in one transaction. No gas per call."],
    ["Credit you earn", "Every repayment writes ERC-8004 reputation feedback: 100 on time, 60 late, 0 on default. Credit limits grow with a good record. Hashline only counts its own feedback, so nobody can inflate a score by spamming the registry."],
    ["Quantum risk, priced", "The limit is multiplied by how the agent signs. ECDSA-only agents get a quarter of the limit, post-quantum agents get double."],
    ["Keys used once", "Post-quantum Lamport signatures are verified on-chain using only keccak256. Each signature commits to the hash of the next key, so a public key is exposed once and then retired."],
    ["A tripwire for Q-Day", "A Quantum Canary holds bait in a wallet whose private key was destroyed. If the bait ever moves, ECDSA has been broken, and Hashline locks down."],
    ["Defaults travel", "Anyone can mark an overdue tab as defaulted. The agent is then frozen at every merchant, and the default stays on its ERC-8004 record."],
  ];
  return (
    <section id="solution" className="section alt">
      <div className="wrap">
        <SectionHead n="02" title="The solution" lede="Hashline is a credit network for agents that treats signature strength as part of creditworthiness." />
        <dl className="ledger-list">
          {rows.map(([k, v]) => (
            <div key={k} className="ledger-row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Flow() {
  const steps = [
    ["Request", "The agent calls a merchant's API."],
    ["402", "The merchant replies Payment Required, with the price and the running total of the tab."],
    ["Voucher", "The agent checks the total against its own books and signs a voucher, either an ECDSA session key or a Lamport one-time key."],
    ["Settle", "The merchant serves the data. ECDSA vouchers are settled in batches, Lamport vouchers are settled straight away and rotate the key."],
    ["Repay", "The agent's owner repays in tUSD8, which goes directly to the merchant. Reputation is updated and the limit grows."],
  ];
  return (
    <section id="flow" className="section">
      <div className="wrap">
        <SectionHead n="03" title="How a payment works" lede="Five steps, one HTTP round trip per call, and no gas until settlement." />
        <ol className="flow">
          {steps.map(([t, d], i) => (
            <li key={t}>
              <span className="flow-n mono">{i + 1}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
        <pre className="code" aria-label="Example 402 response">
{`HTTP/1.1 402 Payment Required
{ "scheme": "hashline-tab/v1", "price": "1.00 tUSD8",
  "expectedCumulative": "3.00", "creditAvailable": "197.00", "qDay": false }`}
        </pre>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section className="section alt">
      <div className="wrap">
        <SectionHead n="04" title="Quantum posture pricing" lede="Credit limit = reputation limit × posture multiplier." />
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Posture</th>
                <th>How the agent signs</th>
                <th className="num">Multiplier</th>
                <th>After Q-Day</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><span className="tag ec">ECDSA only</span></td>
                <td>Scoped session key with per-draw cap and expiry</td>
                <td className="num mono">0.25×</td>
                <td>Frozen. Its debts can still be repaid.</td>
              </tr>
              <tr>
                <td><span className="tag hy">Hybrid</span></td>
                <td>Session key day to day, with a Lamport key enrolled as backup</td>
                <td className="num mono">1.00×</td>
                <td>Switches to Lamport signing automatically</td>
              </tr>
              <tr>
                <td><span className="tag pq">Post-quantum</span></td>
                <td>Every draw signed with a fresh Lamport one-time key</td>
                <td className="num mono">2.00×</td>
                <td>Unaffected</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function QDay() {
  return (
    <section id="qday" className="section">
      <div className="wrap qday-grid">
        <div>
          <SectionHead n="05" title="Q-Day, detected on-chain" />
          <p className="body">
            Nobody will announce the day ECDSA breaks. So Hashline sets a trap. We create an ECDSA wallet, publish its public key on-chain,
            fund it with tUSD8 bait, and destroy the private key. The only way to move that bait is to derive the key from the public key,
            which is exactly what a quantum attacker would do.
          </p>
          <p className="body">
            If the bait moves, anyone can call <code>trip()</code>. Hashline then enters Q-Day mode:
          </p>
          <ul className="ticks">
            <li>ECDSA-only agents are frozen</li>
            <li>Owner keys can no longer re-bind session keys, because they could be forged</li>
            <li>Only Lamport-signed draws are accepted</li>
            <li>Repayments stay open to everyone, so no debt disappears</li>
          </ul>
        </div>
        <ol className="timeline">
          <li><span className="mono">T0</span>The canary wallet's public key goes on-chain and its private key is destroyed</li>
          <li><span className="mono">T1</span>10 tUSD8 of bait is locked and the canary is armed</li>
          <li><span className="mono">T?</span>The bait moves. No one should be able to sign for that wallet</li>
          <li className="hot"><span className="mono">T?+1</span><code>trip()</code>: Q-Day mode turns on across the protocol</li>
        </ol>
      </div>
    </section>
  );
}

function Stack() {
  const items = [
    ["tUSD8", "All tabs, repayments and canary bait"],
    ["ERC-8004 Identity", "Agents and merchants are on-chain identities. Ownership gates every owner action"],
    ["ERC-8004 Reputation", "Hashline writes repayment feedback and reads it back to set credit limits"],
    ["Scoped session keys", "Per-draw caps, expiry, instant revoke"],
    ["Lamport verifier", "Post-quantum signatures verified in Solidity"],
    ["HTTP 402", "Merchants price each API call, and agents answer with vouchers"],
  ];
  return (
    <section className="section alt">
      <div className="wrap">
        <SectionHead n="07" title="Built on QDay" lede="Every part of the flow is on-chain and verifiable on the Aevum testnet." />
        <div className="cols-3 stack">
          {items.map(([k, v]) => (
            <div key={k} className="stack-item">
              <h3>{k}</h3>
              <p>{v}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function NotConnected() {
  return (
    <div className="notice">
      <h3>The ledger connects once the contracts are live on the Aevum testnet.</h3>
      <p>
        Then this section shows each agent's credit line, signing posture and burned keys, the Quantum Canary's status, and a live feed of
        every draw, repayment and default, with explorer links.
      </p>
    </div>
  );
}

/* ───────────────────────────── live ledger ───────────────────────────── */

const PLAIN: Record<string, string> = {
  NotOverdue: "This tab is still within its term or grace period.",
  NotAgentOwner: "Only the agent's ERC-8004 owner can do this.",
  AmountTooHigh: "That's more than is owed.",
  TransferFailed: "The tUSD8 transfer failed. Check your balance.",
  QDayMode: "Q-Day mode is on, so ECDSA keys can no longer change settings.",
};

function plainError(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      const name = r.data?.errorName ?? "";
      return PLAIN[name] ?? (name || r.shortMessage);
    }
    if (/rejected|denied/i.test(e.shortMessage)) return "You cancelled the transaction in your wallet.";
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

type Toast = { kind: "pending" | "ok" | "err"; text: string; tx?: Hex };

function Ledger() {
  const { snap, error, refresh } = useHashline();
  const [wallet, setWallet] = useState<{ wallet: WalletClient; account: Address }>();
  const [toast, setToast] = useState<Toast>();

  async function connect() {
    try {
      setWallet(await connectWallet());
    } catch (e) {
      setToast({ kind: "err", text: plainError(e) });
    }
  }

  async function run(label: string, steps: { fn: string; address: Address; abi: typeof hashlineAbi | typeof erc20Abi; args: unknown[] }[]) {
    if (!wallet) return;
    try {
      let last: Hex | undefined;
      for (const s of steps) {
        setToast({ kind: "pending", text: `${label}: confirm in your wallet…` });
        const { request } = await client.simulateContract({ address: s.address, abi: s.abi, functionName: s.fn, args: s.args, account: wallet.account } as never);
        last = await wallet.wallet.writeContract(request as never);
        setToast({ kind: "pending", text: `${label}: waiting for confirmation…`, tx: last });
        const r = await client.waitForTransactionReceipt({ hash: last });
        if (r.status !== "success") throw new Error("The transaction was reverted on-chain.");
      }
      setToast({ kind: "ok", text: `${label}: confirmed`, tx: last });
      refresh();
    } catch (e) {
      setToast({ kind: "err", text: `${label} failed. ${plainError(e)}` });
    }
  }

  async function repay(agent: AgentView, merchant: Address, owed: bigint) {
    if (!snap || !wallet) return;
    const allowance = await client.readContract({ address: snap.token, abi: erc20Abi, functionName: "allowance", args: [wallet.account, config.hashline!] });
    const steps = [];
    if (allowance < owed) steps.push({ fn: "approve", address: snap.token, abi: erc20Abi, args: [config.hashline!, maxUint256] });
    steps.push({ fn: "repay", address: config.hashline!, abi: hashlineAbi, args: [agent.id, merchant, owed] });
    await run(`Repay ${fmt(owed, snap.decimals)} tUSD8`, steps);
  }

  return (
    <div className="ledger">
      <div className="ledger-bar">
        <span className="net">
          <i className={error ? "dot bad" : "dot ok"} /> Aevum testnet · block {snap?.block.toString() ?? "…"} · contract <AddrLink a={config.hashline!} />
        </span>
        {wallet ? <span className="pill mono">{short(wallet.account)}</span> : <button className="btn btn-small" onClick={connect}>Connect wallet</button>}
      </div>

      {error && <div className="notice warn">We can't reach the network right now ({error}). Retrying automatically…</div>}
      {!snap && !error && <p className="muted">Reading from chain…</p>}

      {snap && (
        <>
          <CanaryStatus snap={snap} />
          <Stats snap={snap} />
          <h3 className="sub">Agents</h3>
          {snap.agents.length === 0 && <p className="muted">No agents have registered yet.</p>}
          <div className="agents">
            {snap.agents.map((a) => (
              <AgentCard
                key={a.id.toString()}
                agent={a}
                snap={snap}
                isOwner={wallet?.account.toLowerCase() === a.owner.toLowerCase()}
                canAct={Boolean(wallet)}
                onRepay={(m, owed) => repay(a, m, owed)}
                onRevoke={() => run("Revoke session key", [{ fn: "revokeSession", address: config.hashline!, abi: hashlineAbi, args: [a.id] }])}
                onDefault={(m) => run("Mark default", [{ fn: "markDefault", address: config.hashline!, abi: hashlineAbi, args: [a.id, m] }])}
              />
            ))}
          </div>
          <Feed snap={snap} />
        </>
      )}

      {toast && (
        <div className={`toast ${toast.kind}`} role="status" onClick={() => toast.kind !== "pending" && setToast(undefined)}>
          {toast.kind === "pending" && <span className="spinner" />}
          <span>{toast.text}</span>
          {toast.tx && <TxLink hash={toast.tx} />}
        </div>
      )}
    </div>
  );
}

function CanaryStatus({ snap }: { snap: Snapshot }) {
  const { canary, decimals } = snap;
  if (snap.qDay) {
    return (
      <div className="canary tripped">
        <strong>Q-Day mode is on.</strong> The canary's bait has moved, which means ECDSA can be forged. ECDSA-only agents are frozen
        and only Lamport-signed draws are accepted.
      </div>
    );
  }
  return (
    <div className="canary">
      <strong>Quantum Canary {canary.armed ? "is intact" : "is not armed yet"}.</strong> {fmt(canary.balance, decimals)} of{" "}
      {fmt(canary.bait, decimals)} tUSD8 bait is still in <AddrLink a={canary.address} />.
    </div>
  );
}

function Stats({ snap }: { snap: Snapshot }) {
  const d = snap.decimals;
  const outstanding = snap.agents.reduce((s, a) => s + a.debt, 0n);
  const cells = [
    ["Credit drawn", fmt(snap.totalDrawn, d), "tUSD8"],
    ["Repaid", fmt(snap.totalRepaid, d), "tUSD8"],
    ["Outstanding", fmt(outstanding, d), "tUSD8"],
    ["Post-quantum draws", snap.pqDraws.toString(), "Lamport-signed"],
    ["Agents · merchants", `${snap.agents.length} · ${snap.merchants.length}`, "ERC-8004"],
  ];
  return (
    <div className="stats">
      {cells.map(([l, v, u]) => (
        <div key={l} className="stat">
          <span className="stat-l">{l}</span>
          <span className="stat-v mono">{v}</span>
          <span className="stat-u">{u}</span>
        </div>
      ))}
    </div>
  );
}

const POSTURE = {
  PQ_ONLY: { label: "Post-quantum", cls: "pq" },
  HYBRID: { label: "Hybrid", cls: "hy" },
  ECDSA: { label: "ECDSA only", cls: "ec" },
} as const;

function AgentCard(props: {
  agent: AgentView;
  snap: Snapshot;
  isOwner: boolean;
  canAct: boolean;
  onRepay: (m: Address, owed: bigint) => void;
  onRevoke: () => void;
  onDefault: (m: Address) => void;
}) {
  const { agent: a, snap, isOwner, canAct } = props;
  const d = snap.decimals;
  const p = POSTURE[a.posture];
  const frozen = a.defaulted || (snap.qDay && a.posture === "ECDSA");
  const used = a.limit > 0n ? Number((a.debt * 1000n) / a.limit) / 10 : a.debt > 0n ? 100 : 0;
  const now = Date.now() / 1000;
  const sessionLive = a.sessionKey !== "0x0000000000000000000000000000000000000000" && a.sessionExpiry > now;

  return (
    <article className={`agent ${frozen ? "frozen" : ""}`}>
      <header className="agent-head">
        <div>
          <h4>{a.name}</h4>
          <span className="muted small">ERC-8004 #{a.id.toString()} · owner <AddrLink a={a.owner} /></span>
        </div>
        <span className={`tag ${p.cls}`}>{p.label} · {a.multiplier}×</span>
      </header>

      {a.defaulted && <p className="flag ec">In default: frozen at every merchant</p>}
      {!a.defaulted && snap.qDay && a.posture === "ECDSA" && <p className="flag ec">Frozen by Q-Day mode</p>}
      {!a.defaulted && snap.qDay && a.posture === "HYBRID" && <p className="flag hy">Now signing with Lamport keys only</p>}

      <div className="meter">
        <div className="meter-row mono">
          <span>{fmt(a.debt, d)} used</span>
          <span>{fmt(a.limit, d)} limit</span>
        </div>
        <div className="meter-track"><div style={{ width: `${Math.min(used, 100)}%` }} /></div>
        <span className="muted small">{fmt(a.available, d)} tUSD8 available</span>
      </div>

      <dl className="facts">
        {a.posture !== "PQ_ONLY" && (
          <>
            <dt>Session key</dt>
            <dd>
              {sessionLive ? `${short(a.sessionKey)} · up to ${fmt(a.perDrawCap, d)} per draw · until ${new Date(a.sessionExpiry * 1000).toLocaleTimeString()}` : <span className="muted">None or revoked</span>}
            </dd>
          </>
        )}
        {a.posture !== "ECDSA" && (
          <>
            <dt>Lamport key</dt>
            <dd>No. {a.pqKeyIndex.toString()} is active · {a.pqKeyIndex.toString()} burned</dd>
          </>
        )}
      </dl>

      {a.tabs.map((t) => {
        const overdue = t.dueAt > 0 && now > t.dueAt;
        return (
          <div key={t.merchant} className="tab">
            <div>
              <span className="mono">{fmt(t.owed, d)} tUSD8</span> owed to {t.merchantName}
              <div className={`small ${overdue || t.defaulted ? "ec-text" : "muted"}`}>
                {t.defaulted ? "Defaulted" : overdue ? "Overdue" : `Due ${new Date(t.dueAt * 1000).toLocaleTimeString()}`}
              </div>
            </div>
            <div className="tab-actions">
              {isOwner && <button className="btn btn-small" onClick={() => props.onRepay(t.merchant, t.owed)}>Repay</button>}
              {canAct && overdue && !t.defaulted && <button className="btn btn-small btn-quiet" onClick={() => props.onDefault(t.merchant)}>Mark default</button>}
            </div>
          </div>
        );
      })}

      {isOwner && sessionLive && <button className="btn btn-small btn-danger" onClick={props.onRevoke}>Revoke session key</button>}
    </article>
  );
}

function Feed({ snap }: { snap: Snapshot }) {
  return (
    <>
      <h3 className="sub">Activity</h3>
      {snap.feed.length === 0 ? (
        <p className="muted">No activity yet.</p>
      ) : (
        <ul className="feed">
          {snap.feed.slice(0, 40).map((f) => (
            <li key={f.key} className={`k-${f.kind}`}>
              <span className="feed-mark" />
              <span className="feed-text">{f.text}</span>
              <span className="feed-meta mono">#{f.block.toString()} · <TxLink hash={f.tx} /></span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TxLink({ hash }: { hash: Hex }) {
  const url = txUrl(hash);
  return url ? <a href={url} target="_blank" rel="noreferrer">{short(hash)}</a> : <span>{short(hash)}</span>;
}

function AddrLink({ a }: { a: Address }) {
  const url = addrUrl(a);
  return url ? <a href={url} target="_blank" rel="noreferrer">{short(a)}</a> : <span className="mono">{short(a)}</span>;
}
