import { useCallback, useEffect, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { canaryAbi, client, config, erc20Abi, getAllLogs, hashlineAbi, identityAbi, parseCard, POSTURES, type Posture } from "./chain";

export interface Tab {
  merchant: Address;
  merchantName: string;
  owed: bigint;
  dueAt: number;
  defaulted: boolean;
}

export interface AgentView {
  id: bigint;
  name: string;
  owner: Address;
  posture: Posture;
  multiplier: number;
  limit: bigint;
  debt: bigint;
  available: bigint;
  defaulted: boolean;
  sessionKey: Address;
  sessionExpiry: number;
  perDrawCap: bigint;
  pqKeyIndex: bigint;
  tabs: Tab[];
}

export interface FeedItem {
  key: string;
  block: bigint;
  tx: Hex;
  kind: "draw" | "pq" | "repay" | "close" | "default" | "session" | "revoke" | "enroll" | "register" | "cure";
  agentId?: bigint;
  text: string;
}

export interface Snapshot {
  decimals: number;
  token: Address;
  qDay: boolean;
  canary: { address: Address; bait: bigint; balance: bigint; armed: boolean; tripped: boolean };
  agents: AgentView[];
  merchants: { address: Address; id: bigint; name: string }[];
  feed: FeedItem[];
  block: bigint;
  pqDraws: number;
  totalDrawn: bigint;
  totalRepaid: bigint;
}

const names = new Map<string, string>();
async function nameOf(identity: Address, id: bigint, fallback: string) {
  const k = id.toString();
  if (!names.has(k)) {
    try {
      const uri = await client.readContract({ address: identity, abi: identityAbi, functionName: "tokenURI", args: [id] });
      names.set(k, parseCard(uri).name ?? fallback);
    } catch {
      names.set(k, fallback);
    }
  }
  return names.get(k)!;
}

export function useHashline(pollMs = 5000) {
  const [snap, setSnap] = useState<Snapshot>();
  const [error, setError] = useState<string>();
  const statics = useRef<{ token: Address; identity: Address; canary: Address; decimals: number; canaryEOA: Address; bait: bigint } | undefined>(undefined);

  const load = useCallback(async () => {
    const H = config.hashline!;
    if (!statics.current) {
      const [token, identity, canary] = await Promise.all([
        client.readContract({ address: H, abi: hashlineAbi, functionName: "token" }),
        client.readContract({ address: H, abi: hashlineAbi, functionName: "identity" }),
        client.readContract({ address: H, abi: hashlineAbi, functionName: "canary" }),
      ]);
      const [decimals, canaryEOA, bait] = await Promise.all([
        client.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
        client.readContract({ address: canary, abi: canaryAbi, functionName: "canary" }),
        client.readContract({ address: canary, abi: canaryAbi, functionName: "bait" }),
      ]);
      statics.current = { token, identity, canary, decimals, canaryEOA, bait };
    }
    const S = statics.current;
    const block = await client.getBlockNumber();
    const [qDay, armed, tripped, balance, logs] = await Promise.all([
      client.readContract({ address: H, abi: hashlineAbi, functionName: "qDay" }),
      client.readContract({ address: S.canary, abi: canaryAbi, functionName: "armed" }),
      client.readContract({ address: S.canary, abi: canaryAbi, functionName: "tripped" }),
      client.readContract({ address: S.token, abi: erc20Abi, functionName: "balanceOf", args: [S.canaryEOA] }),
      getAllLogs(config.startBlock, block),
    ]);

    const merchants: Snapshot["merchants"] = [];
    const agentIds: bigint[] = [];
    let pqDraws = 0;
    let totalDrawn = 0n;
    let totalRepaid = 0n;
    for (const l of logs) {
      if (l.eventName === "MerchantRegistered") merchants.push({ address: l.args.merchant!, id: l.args.merchantAgentId!, name: "" });
      if (l.eventName === "AgentRegistered") agentIds.push(l.args.agentId!);
      if (l.eventName === "Drawn") {
        totalDrawn += l.args.amount!;
        if (l.args.pq) pqDraws++;
      }
      if (l.eventName === "Repaid") totalRepaid += l.args.amount!;
    }
    for (const m of merchants) m.name = await nameOf(S.identity, m.id, `Merchant #${m.id}`);
    const mName = (a?: Address) => merchants.find((m) => m.address.toLowerCase() === a?.toLowerCase())?.name ?? "merchant";

    const agents: AgentView[] = await Promise.all(
      agentIds.map(async (id) => {
        const [a, limit, available, mult, owner, name] = await Promise.all([
          client.readContract({ address: H, abi: hashlineAbi, functionName: "agents", args: [id] }),
          client.readContract({ address: H, abi: hashlineAbi, functionName: "creditLimit", args: [id] }),
          client.readContract({ address: H, abi: hashlineAbi, functionName: "available", args: [id] }),
          client.readContract({ address: H, abi: hashlineAbi, functionName: "multiplier", args: [id] }),
          client.readContract({ address: S.identity, abi: identityAbi, functionName: "ownerOf", args: [id] }),
          nameOf(S.identity, id, `Agent #${id}`),
        ]);
        const tabs = await Promise.all(
          merchants.map(async (m) => {
            const [, owed, dueAt, defaulted] = await client.readContract({ address: H, abi: hashlineAbi, functionName: "tabs", args: [id, m.address] });
            return { merchant: m.address, merchantName: m.name, owed, dueAt: Number(dueAt), defaulted };
          }),
        );
        return {
          id,
          name,
          owner,
          posture: POSTURES[a[2]] ?? "ECDSA",
          multiplier: Number(mult) / 100,
          limit,
          debt: a[8],
          available,
          defaulted: a[1],
          sessionKey: a[3],
          sessionExpiry: Number(a[4]),
          perDrawCap: a[5],
          pqKeyIndex: a[7],
          tabs: tabs.filter((t) => t.owed > 0n || t.defaulted),
        };
      }),
    );

    const agentName = (id?: bigint) => agents.find((a) => a.id === id)?.name ?? `Agent #${id}`;
    const amt = (v?: bigint) => `${Number(v ?? 0n) / 10 ** S.decimals} tUSD8`;
    const feed: FeedItem[] = [];
    for (const l of logs) {
      const base = { key: `${l.transactionHash}-${l.logIndex}`, block: l.blockNumber, tx: l.transactionHash };
      const id = (l.args as { agentId?: bigint }).agentId;
      switch (l.eventName) {
        case "Drawn":
          feed.push({ ...base, agentId: id, kind: l.args.pq ? "pq" : "draw", text: `${agentName(id)} bought ${amt(l.args.amount)} on credit from ${mName(l.args.merchant)} — ${l.args.pq ? "Lamport (post-quantum) signature" : "ECDSA session voucher"}` });
          break;
        case "PQKeyRotated":
          feed.push({ ...base, agentId: id, kind: "enroll", text: `${agentName(id)} burned its one-time key and rotated to key #${l.args.nonce}` });
          break;
        case "Repaid":
          feed.push({ ...base, agentId: id, kind: "repay", text: `${agentName(id)} repaid ${amt(l.args.amount)} to ${mName(l.args.merchant)} (${amt(l.args.owed)} left)` });
          break;
        case "TabClosed":
          feed.push({ ...base, agentId: id, kind: "close", text: `${agentName(id)} closed its tab ${l.args.onTime ? "on time — ERC-8004 reputation +100" : "late — ERC-8004 reputation +60"}` });
          break;
        case "Defaulted":
          feed.push({ ...base, agentId: id, kind: "default", text: `${agentName(id)} DEFAULTED on ${amt(l.args.owed)} — frozen at every merchant, reputation 0` });
          break;
        case "Cured":
          feed.push({ ...base, agentId: id, kind: "cure", text: `${agentName(id)} paid off all debt — unfrozen (the default stays on its record)` });
          break;
        case "SessionKeySet":
          feed.push({ ...base, agentId: id, kind: "session", text: `${agentName(id)} got a session key: ≤${amt(l.args.perDrawCap)} per draw, expires ${new Date(Number(l.args.expiry) * 1000).toLocaleString()}` });
          break;
        case "SessionRevoked":
          feed.push({ ...base, agentId: id, kind: "revoke", text: `${agentName(id)}'s session key was revoked` });
          break;
        case "PQEnrolled":
          feed.push({ ...base, agentId: id, kind: "enroll", text: `${agentName(id)} enrolled a post-quantum Lamport key (${POSTURES[l.args.posture!]})` });
          break;
        case "AgentRegistered":
          feed.push({ ...base, agentId: id, kind: "register", text: `${agentName(id)} joined Hashline with ERC-8004 identity #${id}` });
          break;
        case "MerchantRegistered":
          feed.push({ ...base, kind: "register", text: `${mName(l.args.merchant)} started selling on Hashline` });
          break;
      }
    }
    feed.reverse();

    setSnap({
      decimals: S.decimals,
      token: S.token,
      qDay,
      canary: { address: S.canaryEOA, bait: S.bait, balance, armed, tripped },
      agents,
      merchants,
      feed,
      block,
      pqDraws,
      totalDrawn,
      totalRepaid,
    });
    setError(undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      load().catch((e: Error) => alive && setError(e.message.split("\n")[0]));
    tick();
    const t = setInterval(tick, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [load, pollMs]);

  return { snap, error, refresh: load };
}
