import { useState } from "react";
import { BaseError, ContractFunctionRevertedError, maxUint256, type Address, type Hex, type WalletClient } from "viem";
import { addrUrl, client, config, connectWallet, erc20Abi, fmt, hashlineAbi, short, txUrl } from "./chain";
import { useHashline, type AgentView, type Snapshot } from "./useHashline";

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
type Step = { fn: string; address: Address; abi: typeof hashlineAbi | typeof erc20Abi; args: unknown[] };

export function Ledger() {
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

  async function run(label: string, steps: Step[]) {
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
    const steps: Step[] = [];
    if (allowance < owed) steps.push({ fn: "approve", address: snap.token, abi: erc20Abi, args: [config.hashline!, maxUint256] });
    steps.push({ fn: "repay", address: config.hashline!, abi: hashlineAbi, args: [agent.id, merchant, owed] });
    await run(`Repay ${fmt(owed, snap.decimals)} tUSD8`, steps);
  }

  return (
    <div className="ledger">
      <div className="ledger-bar">
        <span className="pill">
          <span className={`dot ${error ? "bad" : "ok"}`} /> Aevum testnet · block {snap?.block.toString() ?? "…"}
        </span>
        <span className="ledger-contract">
          contract <AddrLink a={config.hashline!} />
        </span>
        {wallet ? <span className="pill mono">{short(wallet.account)}</span> : <button className="btn-primary" onClick={connect}>Connect wallet</button>}
      </div>

      {error && <div className="notice warn">We can't reach the network right now ({error}). Retrying automatically…</div>}
      {!snap && !error && (
        <div className="stats">
          {[0, 1, 2, 3].map((i) => <div key={i} className="card stat skeleton" />)}
        </div>
      )}

      {snap && (
        <>
          <CanaryStatus snap={snap} />
          <Stats snap={snap} />
          <div className="ledger-grid">
            <div>
              <h3 className="ledger-h">Agents</h3>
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
            </div>
            <Feed snap={snap} />
          </div>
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
  return snap.qDay ? (
    <div className="canary-banner bad">
      <strong>Q-Day mode is on.</strong> The canary's bait has moved, which means ECDSA can be forged. ECDSA-only agents are frozen and only
      Lamport-signed draws are accepted.
    </div>
  ) : (
    <div className="canary-banner">
      <strong>Quantum Canary {canary.armed ? "is intact" : "is not armed yet"}.</strong> {fmt(canary.balance, decimals)} of{" "}
      {fmt(canary.bait, decimals)} tUSD8 bait is still in <AddrLink a={canary.address} />.
    </div>
  );
}

function Stats({ snap }: { snap: Snapshot }) {
  const d = snap.decimals;
  const outstanding = snap.agents.reduce((s, a) => s + a.debt, 0n);
  const cells: [string, string, string, boolean?][] = [
    ["Credit drawn", fmt(snap.totalDrawn, d), "tUSD8"],
    ["Repaid", fmt(snap.totalRepaid, d), "tUSD8"],
    ["Outstanding", fmt(outstanding, d), "tUSD8", true],
    ["Post-quantum draws", snap.pqDraws.toString(), "Lamport-signed"],
  ];
  return (
    <div className="stats">
      {cells.map(([l, v, u, accent]) => (
        <div key={l} className="card stat">
          <span className="stat-l">{l}</span>
          <span className={`stat-v ${accent ? "honey" : ""}`}>{v}</span>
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
    <article className={`card agent ${frozen ? "frozen" : ""}`}>
      <header className="agent-head">
        <div>
          <h4>{a.name}</h4>
          <span className="muted small">
            ERC-8004 #{a.id.toString()} · owner <AddrLink a={a.owner} />
          </span>
        </div>
        <span className={`tag ${p.cls}`}>
          {p.label} · {a.multiplier}×
        </span>
      </header>

      {a.defaulted && <p className="flag ec">In default: frozen at every merchant</p>}
      {!a.defaulted && snap.qDay && a.posture === "ECDSA" && <p className="flag ec">Frozen by Q-Day mode</p>}
      {!a.defaulted && snap.qDay && a.posture === "HYBRID" && <p className="flag hy">Now signing with Lamport keys only</p>}

      <div>
        <div className="meter-row">
          <span className="mono">{fmt(a.debt, d)} used</span>
          <span className="mono muted">{fmt(a.limit, d)} limit</span>
        </div>
        <div className="sim-bar">
          <span className={`fill ${p.cls}`} style={{ width: `${Math.min(used, 100)}%` }} />
        </div>
        <span className="muted small">{fmt(a.available, d)} tUSD8 available</span>
      </div>

      <dl className="facts">
        {a.posture !== "PQ_ONLY" && (
          <>
            <dt>Session key</dt>
            <dd>{sessionLive ? `${short(a.sessionKey)} · up to ${fmt(a.perDrawCap, d)} per draw` : <span className="muted">None or revoked</span>}</dd>
          </>
        )}
        {a.posture !== "ECDSA" && (
          <>
            <dt>Lamport key</dt>
            <dd>
              No. {a.pqKeyIndex.toString()} active · {a.pqKeyIndex.toString()} burned
            </dd>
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
              {isOwner && <button className="btn-primary sm" onClick={() => props.onRepay(t.merchant, t.owed)}>Repay</button>}
              {canAct && overdue && !t.defaulted && <button className="btn-ghost sm" onClick={() => props.onDefault(t.merchant)}>Mark default</button>}
            </div>
          </div>
        );
      })}

      {isOwner && sessionLive && <button className="btn-danger sm" onClick={props.onRevoke}>Revoke session key</button>}
    </article>
  );
}

function Feed({ snap }: { snap: Snapshot }) {
  return (
    <div>
      <h3 className="ledger-h">Activity</h3>
      <div className="card feed">
        {snap.feed.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>No activity yet.</p>
        ) : (
          <ul>
            {snap.feed.slice(0, 30).map((f) => (
              <li key={f.key} className={`k-${f.kind}`}>
                <span className="feed-mark" />
                <div>
                  <div>{f.text}</div>
                  <div className="feed-meta">
                    block {f.block.toString()} · <TxLink hash={f.tx} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function TxLink({ hash }: { hash: Hex }) {
  const url = txUrl(hash);
  return url ? (
    <a className="txlink" href={url} target="_blank" rel="noreferrer">
      <span className="mono">{short(hash)}</span> ↗
    </a>
  ) : (
    <span className="mono">{short(hash)}</span>
  );
}

function AddrLink({ a }: { a: Address }) {
  const url = addrUrl(a);
  return url ? (
    <a className="txlink" href={url} target="_blank" rel="noreferrer">
      <span className="mono">{short(a)}</span>
    </a>
  ) : (
    <span className="mono">{short(a)}</span>
  );
}
