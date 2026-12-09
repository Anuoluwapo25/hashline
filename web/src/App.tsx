import { useState } from "react";
import { BaseError, ContractFunctionRevertedError, maxUint256, type Address, type Hex, type WalletClient } from "viem";
import { addrUrl, client, config, configured, connectWallet, erc20Abi, fmt, hashlineAbi, short, txUrl } from "./chain";
import { useHashline, type AgentView, type Snapshot } from "./useHashline";

const PLAIN: Record<string, string> = {
  NotOverdue: "This tab is still within its term or grace period.",
  NotAgentOwner: "Only the agent's ERC-8004 owner can do this.",
  AmountTooHigh: "That's more than is owed.",
  TransferFailed: "tUSD8 transfer failed — check your balance.",
  QDayMode: "Q-Day mode is active: ECDSA keys can no longer change settings.",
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

export default function App() {
  if (!configured) return <NotConfigured />;
  return <Dashboard />;
}

function Dashboard() {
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
        if (r.status !== "success") throw new Error("Transaction reverted on-chain.");
      }
      setToast({ kind: "ok", text: `${label}: confirmed`, tx: last });
      refresh();
    } catch (e) {
      setToast({ kind: "err", text: `${label} failed — ${plainError(e)}` });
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
    <div className={snap?.qDay ? "app qday" : "app"}>
      <header>
        <div className="brand">
          <span className="logo">#</span>
          <div>
            <h1>Hashline</h1>
            <p>Quantum-priced credit lines for AI agents</p>
          </div>
        </div>
        <div className="header-right">
          <span className="net">
            <i className={error ? "dot bad" : "dot ok"} /> Aevum testnet · block {snap?.block.toString() ?? "…"}
          </span>
          {wallet ? (
            <span className="pill">{short(wallet.account)}</span>
          ) : (
            <button onClick={connect}>Connect wallet</button>
          )}
        </div>
      </header>

      {error && <div className="banner warn">Can't reach the network right now ({error}). Retrying automatically…</div>}
      {!snap && !error && <div className="loading">Reading Hashline from chain…</div>}

      {snap && (
        <>
          <CanaryPanel snap={snap} />
          <Stats snap={snap} />
          <h2>Agents</h2>
          {snap.agents.length === 0 && <p className="muted">No agents yet. Run <code>npm run setup</code> in <code>agent/</code>.</p>}
          <div className="grid">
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
          <div className="two-col">
            <Feed snap={snap} />
            <HowItWorks />
          </div>
        </>
      )}

      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => toast.kind !== "pending" && setToast(undefined)}>
          {toast.kind === "pending" && <span className="spinner" />}
          <span>{toast.text}</span>
          {toast.tx && <TxLink hash={toast.tx} />}
        </div>
      )}

      <footer>
        Hashline contract <AddrLink a={config.hashline!} /> · Lamport signatures verified on-chain · ERC-8004 identity & reputation · tUSD8
      </footer>
    </div>
  );
}

function CanaryPanel({ snap }: { snap: Snapshot }) {
  const { canary, decimals } = snap;
  if (snap.qDay) {
    return (
      <section className="canary tripped">
        <div className="canary-icon">⚠</div>
        <div>
          <h3>Q-DAY MODE — the Quantum Canary has been tripped</h3>
          <p>
            The bait in a wallet whose private key was destroyed has moved, which means ECDSA can be forged. ECDSA-only agents are frozen,
            and only post-quantum (Lamport) signatures can draw credit. Repayments still work for everyone.
          </p>
        </div>
      </section>
    );
  }
  return (
    <section className="canary">
      <div className="canary-icon alive">●</div>
      <div>
        <h3>Quantum Canary: {canary.armed ? "alive" : "not armed"}</h3>
        <p>
          {fmt(canary.balance, decimals)} / {fmt(canary.bait, decimals)} tUSD8 bait sits in <AddrLink a={canary.address} />, an ECDSA wallet
          whose public key is on-chain and whose private key was destroyed. If that bait ever moves, ECDSA is broken and Hashline switches to Q-Day mode.
        </p>
      </div>
    </section>
  );
}

function Stats({ snap }: { snap: Snapshot }) {
  const d = snap.decimals;
  const outstanding = snap.agents.reduce((s, a) => s + a.debt, 0n);
  return (
    <div className="stats">
      <Stat label="Credit drawn" value={`${fmt(snap.totalDrawn, d)}`} unit="tUSD8" />
      <Stat label="Repaid" value={`${fmt(snap.totalRepaid, d)}`} unit="tUSD8" />
      <Stat label="Outstanding" value={`${fmt(outstanding, d)}`} unit="tUSD8" />
      <Stat label="Post-quantum draws" value={snap.pqDraws.toString()} unit="Lamport-signed" />
      <Stat label="Agents / merchants" value={`${snap.agents.length} / ${snap.merchants.length}`} unit="ERC-8004 identities" />
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      <span className="unit">{unit}</span>
    </div>
  );
}

const POSTURE_COPY = {
  PQ_ONLY: { label: "Post-quantum", cls: "pq", hint: "Every draw signed with a fresh Lamport one-time key" },
  HYBRID: { label: "Hybrid", cls: "hy", hint: "ECDSA session key now, Lamport key ready for Q-Day" },
  ECDSA: { label: "ECDSA only", cls: "ec", hint: "Quantum-exposed: frozen if the canary trips" },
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
  const p = POSTURE_COPY[a.posture];
  const frozen = a.defaulted || (snap.qDay && a.posture === "ECDSA");
  const used = a.limit > 0n ? Number((a.debt * 1000n) / a.limit) / 10 : a.debt > 0n ? 100 : 0;
  const now = Date.now() / 1000;
  const sessionLive = a.sessionKey !== "0x0000000000000000000000000000000000000000" && a.sessionExpiry > now;

  return (
    <article className={`card ${frozen ? "frozen" : ""}`}>
      <div className="card-head">
        <div>
          <h3>{a.name}</h3>
          <span className="muted small">ERC-8004 #{a.id.toString()} · owner <AddrLink a={a.owner} /></span>
        </div>
        <span className={`badge ${p.cls}`} title={p.hint}>
          {p.label} · {a.multiplier}×
        </span>
      </div>

      {a.defaulted && <div className="flag bad">In default: frozen at every merchant</div>}
      {!a.defaulted && snap.qDay && a.posture === "ECDSA" && <div className="flag bad">Frozen by Q-Day mode</div>}
      {!a.defaulted && snap.qDay && a.posture === "HYBRID" && <div className="flag warn">Q-Day: switched to Lamport-only signing</div>}

      <div className="limit">
        <div className="limit-row">
          <span>
            <b>{fmt(a.debt, d)}</b> used of {fmt(a.limit, d)} tUSD8
          </span>
          <span className="muted">{fmt(a.available, d)} available</span>
        </div>
        <div className="bar">
          <div style={{ width: `${Math.min(used, 100)}%` }} />
        </div>
      </div>

      <dl>
        {a.posture !== "PQ_ONLY" && (
          <>
            <dt>Session key</dt>
            <dd>
              {sessionLive ? (
                <>
                  {short(a.sessionKey)} · ≤{fmt(a.perDrawCap, d)}/draw · expires {new Date(a.sessionExpiry * 1000).toLocaleTimeString()}
                </>
              ) : (
                <span className="muted">none / revoked</span>
              )}
            </dd>
          </>
        )}
        {a.posture !== "ECDSA" && (
          <>
            <dt>Lamport key</dt>
            <dd>
              #{a.pqKeyIndex.toString()} active · {a.pqKeyIndex.toString()} one-time key{a.pqKeyIndex === 1n ? "" : "s"} burned
            </dd>
          </>
        )}
      </dl>

      {a.tabs.length > 0 && (
        <div className="tabs">
          {a.tabs.map((t) => {
            const overdue = t.dueAt > 0 && now > t.dueAt;
            return (
              <div key={t.merchant} className="tab">
                <div>
                  <b>{fmt(t.owed, d)} tUSD8</b> owed to {t.merchantName}
                  <div className={`small ${overdue ? "bad-text" : "muted"}`}>
                    {t.defaulted ? "defaulted" : overdue ? "overdue" : `due ${new Date(t.dueAt * 1000).toLocaleTimeString()}`}
                  </div>
                </div>
                <div className="actions">
                  {isOwner && <button onClick={() => props.onRepay(t.merchant, t.owed)}>Repay</button>}
                  {canAct && overdue && !t.defaulted && (
                    <button className="ghost" onClick={() => props.onDefault(t.merchant)}>
                      Mark default
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isOwner && sessionLive && (
        <button className="danger full" onClick={props.onRevoke}>
          Revoke session key now
        </button>
      )}
    </article>
  );
}

function Feed({ snap }: { snap: Snapshot }) {
  return (
    <section className="feed">
      <h2>Live on-chain activity</h2>
      {snap.feed.length === 0 && <p className="muted">No activity yet.</p>}
      <ul>
        {snap.feed.slice(0, 40).map((f) => (
          <li key={f.key} className={`k-${f.kind}`}>
            <span className="bullet" />
            <div>
              <div>{f.text}</div>
              <div className="small muted">
                block {f.block.toString()} · <TxLink hash={f.tx} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="how">
      <h2>How Hashline works</h2>
      <ol>
        <li>
          <b>Buy now, settle later.</b> An agent calls a merchant API, gets <code>402 Payment Required</code>, and answers with a signed voucher. No gas per call.
        </li>
        <li>
          <b>Credit is earned.</b> Every repayment writes ERC-8004 reputation feedback (100 on time, 60 late, 0 on default), and the credit limit grows with it.
        </li>
        <li>
          <b>Quantum risk is priced.</b> The limit is multiplied by how the agent signs:
          <table>
            <tbody>
              <tr><td><span className="badge ec">ECDSA only</span></td><td>0.25×</td></tr>
              <tr><td><span className="badge hy">Hybrid</span></td><td>1×</td></tr>
              <tr><td><span className="badge pq">Post-quantum</span></td><td>2×</td></tr>
            </tbody>
          </table>
        </li>
        <li>
          <b>Keys are never reused.</b> Lamport one-time signatures are verified on-chain, and each one commits to the hash of the next key.
        </li>
        <li>
          <b>Q-Day is detected on-chain.</b> If the canary's bait moves, ECDSA is broken. ECDSA agents freeze and only post-quantum signatures can move credit.
        </li>
      </ol>
    </section>
  );
}

function TxLink({ hash }: { hash: Hex }) {
  const url = txUrl(hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {short(hash)} ↗
    </a>
  ) : (
    <code>{short(hash)}</code>
  );
}

function AddrLink({ a }: { a: Address }) {
  const url = addrUrl(a);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {short(a)}
    </a>
  ) : (
    <code>{short(a)}</code>
  );
}

function NotConfigured() {
  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">#</span>
          <div>
            <h1>Hashline</h1>
            <p>Quantum-priced credit lines for AI agents</p>
          </div>
        </div>
      </header>
      <section className="canary">
        <div>
          <h3>Dashboard not connected to a deployment yet</h3>
          <p>
            Set <code>VITE_RPC_URL</code>, <code>VITE_CHAIN_ID</code>, <code>VITE_HASHLINE_ADDRESS</code>, <code>VITE_START_BLOCK</code> and{" "}
            <code>VITE_EXPLORER_URL</code> (in Vercel project settings, or <code>web/.env</code> locally), then redeploy.
          </p>
        </div>
      </section>
      <HowItWorks />
    </div>
  );
}
