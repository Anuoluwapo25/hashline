// One-shot demo setup: creates merchant + three agents (one per quantum posture), funds them,
// registers ERC-8004 identities, scopes session keys, enrols PQ keys and arms the canary.
import { parseEther, parseUnits, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  canaryAbi,
  deployment as D,
  hashlineAbi,
  identityAbi,
  publicClient,
  saveState,
  tokenAbi,
  type AgentState,
  type State,
} from "./config.js";
import { commitment } from "./lamport.js";
import { send, sendValue, simulate } from "./tx.js";

const deployer = process.env.PRIVATE_KEY as Hex;
const canaryKey = process.env.CANARY_PRIVATE_KEY as Hex;
if (!deployer || !canaryKey) throw new Error("Set PRIVATE_KEY and CANARY_PRIVATE_KEY in .env");

const GAS_DRIP = parseEther(process.env.GAS_DRIP ?? "0.05");
const decimals = Number(await publicClient.readContract({ address: D.token, abi: tokenAbi, functionName: "decimals" }));
const units = (n: string) => parseUnits(n, decimals);
const addr = (pk: Hex) => privateKeyToAccount(pk).address;

async function fundToken(to: Address, amount: bigint, label: string) {
  if (D.mockToken) {
    await send(deployer, { address: D.token, abi: tokenAbi, functionName: "mint", args: [to, amount] }, label);
  } else {
    await send(deployer, { address: D.token, abi: tokenAbi, functionName: "transfer", args: [to, amount] }, label);
  }
}

async function registerIdentity(pk: Hex, card: object, label: string): Promise<bigint> {
  const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(card)).toString("base64")}`;
  const call = { address: D.identityRegistry, abi: identityAbi, functionName: "register", args: [uri] };
  const id = await simulate<bigint>(pk, call);
  await send(pk, call, `${label}: ERC-8004 identity #${id}`);
  return id;
}

console.log("Hashline demo setup\n");

// ── canary: expose its public key on-chain, fund the bait, arm ──
const bait = (await publicClient.readContract({ address: D.canary, abi: canaryAbi, functionName: "bait" })) as bigint;
const canaryAddr = addr(canaryKey);
console.log("Quantum Canary", canaryAddr);
await sendValue(deployer, canaryAddr, GAS_DRIP, "canary: gas");
await sendValue(canaryKey, canaryAddr, 0n, "canary: self-tx (public key now on-chain)");
await fundToken(canaryAddr, bait, "canary: bait");
await send(deployer, { address: D.canary, abi: canaryAbi, functionName: "arm" }, "canary: armed");

// ── merchant ──
const merchantKey = generatePrivateKey();
console.log("\nMerchant", addr(merchantKey));
await sendValue(deployer, addr(merchantKey), GAS_DRIP * 4n, "merchant: gas"); // merchant relays draws
const merchantId = await registerIdentity(
  merchantKey,
  { type: "merchant", name: "Oracle Research API", pricing: "per-call, hashline-tab/v1" },
  "merchant",
);
await send(
  merchantKey,
  { address: D.hashline, abi: hashlineAbi, functionName: "registerMerchant", args: [merchantId] },
  "merchant: registered on Hashline",
);

// ── agents ──
const plan: { name: string; posture: AgentState["posture"] }[] = [
  { name: "A", posture: "PQ_ONLY" },
  { name: "B", posture: "ECDSA" },
  { name: "C", posture: "HYBRID" },
];
const agents: Record<string, AgentState> = {};

for (const { name, posture } of plan) {
  const ownerKey = generatePrivateKey();
  const owner = addr(ownerKey);
  console.log(`\nAgent ${name} (${posture}) owner ${owner}`);
  await sendValue(deployer, owner, GAS_DRIP, `agent ${name}: gas`);
  await fundToken(owner, units("50"), `agent ${name}: 50 tUSD8 for repayments`);

  const agentId = await registerIdentity(
    ownerKey,
    { type: "agent", name: `Research Agent ${name}`, posture, protocol: "hashline" },
    `agent ${name}`,
  );
  await send(ownerKey, { address: D.hashline, abi: hashlineAbi, functionName: "registerAgent", args: [agentId] }, `agent ${name}: registered`);
  await send(
    ownerKey,
    { address: D.token, abi: tokenAbi, functionName: "approve", args: [D.hashline, 2n ** 256n - 1n] },
    `agent ${name}: approve repayments`,
  );

  const st: AgentState = { agentId: agentId.toString(), ownerKey, posture, signed: {} };

  if (posture !== "PQ_ONLY") {
    st.sessionKey = generatePrivateKey();
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 24 * 3600);
    await send(
      ownerKey,
      {
        address: D.hashline,
        abi: hashlineAbi,
        functionName: "setSessionKey",
        args: [agentId, addr(st.sessionKey), expiry, units("5")],
      },
      `agent ${name}: session key (24h, ≤5 tUSD8/draw)`,
    );
  }
  if (posture !== "ECDSA") {
    st.pqSeed = toHex(crypto.getRandomValues(new Uint8Array(32)));
    await send(
      ownerKey,
      {
        address: D.hashline,
        abi: hashlineAbi,
        functionName: "enrollPQ",
        args: [agentId, commitment(st.pqSeed, 0n), posture === "PQ_ONLY"],
      },
      `agent ${name}: Lamport key #0 enrolled`,
    );
  }
  agents[name] = st;
}

const state: State = { merchant: { key: merchantKey, agentId: merchantId.toString() }, canaryKey, agents };
saveState(state);
console.log("\nSetup complete. Next: `npm run merchant`, then `npm run agent -- A`.");
