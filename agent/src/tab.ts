// npm run repay   -- B        owner repays agent B's whole tab with the merchant
// npm run default -- B        anyone marks agent B's overdue tab as defaulted
import { formatUnits, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deployment as D, hashlineAbi, loadState, publicClient, tokenAbi } from "./config.js";
import { send } from "./tx.js";

const [action, name = "B"] = process.argv.slice(2);
const state = loadState();
const st = state.agents[name];
if (!st) throw new Error(`unknown agent ${name}`);
const merchant = privateKeyToAccount(state.merchant.key).address;
const agentId = BigInt(st.agentId);
const decimals = Number(await publicClient.readContract({ address: D.token, abi: tokenAbi, functionName: "decimals" }));

const [, owed, dueAt, defaulted] = (await publicClient.readContract({
  address: D.hashline,
  abi: hashlineAbi,
  functionName: "tabs",
  args: [agentId, merchant],
})) as [bigint, bigint, bigint, boolean];
console.log(`Agent ${name} owes ${formatUnits(owed, decimals)} tUSD8, due ${dueAt ? new Date(Number(dueAt) * 1000).toISOString() : "—"}${defaulted ? "  [DEFAULTED]" : ""}`);

const call = (functionName: string, args: unknown[]) => ({ address: D.hashline, abi: hashlineAbi, functionName, args });

if (action === "repay") {
  if (owed === 0n) process.exit(0);
  await send(st.ownerKey, call("repay", [agentId, merchant, owed]), `agent ${name} repaid ${formatUnits(owed, decimals)} tUSD8 → ERC-8004 feedback posted`);
} else if (action === "default") {
  // any funded key may call it; the deployer is a convenient keeper
  await send(process.env.PRIVATE_KEY as Hex, call("markDefault", [agentId, merchant]), `agent ${name} marked in default → frozen + 0-score feedback`);
} else {
  console.log("usage: tab.ts repay|default <agent>");
}
