// npm run status — one-screen view of every agent's posture, limit, debt and PQ key index.
import { formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deployment as D, hashlineAbi, loadState, publicClient, tokenAbi } from "./config.js";

const state = loadState();
const merchant = privateKeyToAccount(state.merchant.key).address;
const read = <T>(functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: D.hashline, abi: hashlineAbi, functionName, args }) as Promise<T>;
const decimals = Number(await publicClient.readContract({ address: D.token, abi: tokenAbi, functionName: "decimals" }));
const f = (v: bigint) => formatUnits(v, decimals);
const POSTURE = ["ECDSA", "HYBRID", "PQ_ONLY"];

console.log(`Hashline ${D.hashline}   Q-Day mode: ${(await read<boolean>("qDay")) ? "🔴 ON" : "🟢 off"}\n`);
const rows = [];
for (const [name, st] of Object.entries(state.agents)) {
  const id = BigInt(st.agentId);
  const a = await read<readonly unknown[]>("agents", [id]);
  const [, owed] = await read<[bigint, bigint]>("tabs", [id, merchant]);
  rows.push({
    agent: `${name} (#${st.agentId})`,
    posture: POSTURE[Number(a[2])],
    multiplier: `${Number(await read<bigint>("multiplier", [id])) / 100}x`,
    limit: f(await read<bigint>("creditLimit", [id])),
    debt: f(a[8] as bigint),
    available: f(await read<bigint>("available", [id])),
    owedToMerchant: f(owed),
    pqKeyIndex: Number(a[2]) === 0 ? "—" : String(a[7]),
    status: a[1] ? "DEFAULTED" : "ok",
  });
}
console.table(rows);
