// Buyer agent: calls the merchant API, answers 402 with a Hashline voucher.
//
//   npm run agent -- A                   one paid call as agent A
//   npm run agent -- B --calls 4 "query" several calls
//
// Signs with the agent's posture:
//   ECDSA / HYBRID → cumulative voucher signed by the scoped session key
//   PQ_ONLY (or HYBRID in Q-Day mode) → Lamport one-time signature, key index = on-chain pqNonce
import { type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deployment as D, hashlineAbi, loadState, MERCHANT_URL, publicClient, saveState, type AgentState } from "./config.js";
import { commitment, sign } from "./lamport.js";

const read = <T>(functionName: string, args: readonly unknown[]) =>
  publicClient.readContract({ address: D.hashline, abi: hashlineAbi, functionName, args }) as Promise<T>;

interface Terms {
  error: string;
  price: string;
  priceDisplay: string;
  merchant: Hex;
  hashline: Hex;
  chainId: number;
  expectedCumulative: string;
  creditAvailable: string;
  creditAvailableDisplay: string;
  qDay: boolean;
}

async function post(body: unknown) {
  const res = await fetch(`${MERCHANT_URL}/api/research`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

/** Builds the payment for one call. Enforces the agent's own guardrails before signing anything. */
async function buildPayment(name: string, st: AgentState, terms: Terms, maxPrice: bigint) {
  if (terms.hashline.toLowerCase() !== D.hashline.toLowerCase() || terms.chainId !== D.chainId) {
    throw new Error("merchant quoted a different Hashline deployment — refusing to sign");
  }
  const price = BigInt(terms.price);
  if (price > maxPrice) throw new Error(`price ${terms.priceDisplay} exceeds this agent's max of ${maxPrice} per call`);

  // Never trust the merchant's view of what we owe: the new cumulative must be exactly
  // (highest amount we've ever signed for this merchant) + quoted price.
  const merchant = terms.merchant;
  const [onChain] = await read<[bigint]>("tabs", [BigInt(st.agentId), merchant]);
  const signed = BigInt(st.signed[merchant] ?? "0");
  const base = signed > onChain ? signed : onChain;
  const cumulative = base + price;
  if (BigInt(terms.expectedCumulative) !== cumulative) {
    throw new Error(`merchant expects cumulative ${terms.expectedCumulative}, our books say ${cumulative} — refusing`);
  }

  const usePQ = st.posture === "PQ_ONLY" || (st.posture === "HYBRID" && terms.qDay);
  if (usePQ) {
    if (!st.pqSeed) throw new Error("agent has no PQ key");
    const agent = await read<readonly unknown[]>("agents", [BigInt(st.agentId)]);
    const nonce = agent[7] as bigint;
    const next = commitment(st.pqSeed, nonce + 1n);
    const digest = await read<Hex>("pqDrawDigest", [BigInt(st.agentId), merchant, cumulative, nonce, next]);
    // A Lamport key may sign ONE message. If we already signed something else with this key
    // index and it never landed, signing again would leak secrets — refuse.
    const guard = `${merchant}:pq:${nonce}`;
    const prior = st.pqSigned?.[guard];
    if (prior && prior !== digest) throw new Error(`Lamport key #${nonce} already signed a different message — refusing reuse`);
    st.pqSigned = { ...st.pqSigned, [guard]: digest };
    console.log(`  ✍  Agent ${name}: Lamport one-time key #${nonce} signs; commits to key #${nonce + 1n}`);
    return { cumulative, payment: { kind: "pq", cumulative: cumulative.toString(), nextCommitment: next, ...sign(st.pqSeed, nonce, digest) } };
  }

  if (terms.qDay) throw new Error("Q-Day mode: ECDSA signatures are forgeable now — this agent has no PQ key, refusing to sign");
  if (!st.sessionKey) throw new Error("agent has no session key");
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const digest = await read<Hex>("sessionDrawDigest", [BigInt(st.agentId), merchant, cumulative, deadline]);
  const sig = await privateKeyToAccount(st.sessionKey).signMessage({ message: { raw: digest } });
  console.log(`  ✍  Agent ${name}: ECDSA session voucher, cumulative ${cumulative}`);
  return { cumulative, payment: { kind: "session", cumulative: cumulative.toString(), deadline: deadline.toString(), sig } };
}

/** One paid API call. Returns the merchant's response body (data + receipt). */
export async function paidCall(name: string, query: string, maxPrice = 10n ** 18n) {
  const state = loadState();
  const st = state.agents[name];
  if (!st) throw new Error(`unknown agent ${name} (have: ${Object.keys(state.agents).join(", ")})`);

  const first = await post({ agentId: st.agentId, query });
  if (first.status !== 402) return first;
  const terms = first.json as unknown as Terms;
  console.log(`  ← 402 Payment Required: ${terms.priceDisplay}, credit available ${terms.creditAvailableDisplay}${terms.qDay ? "  [Q-DAY MODE]" : ""}`);

  const { cumulative, payment } = await buildPayment(name, st, terms, maxPrice);
  const previous = st.signed[terms.merchant];
  st.signed[terms.merchant] = cumulative.toString(); // persist BEFORE sending (crash-safe)
  saveState(state);

  const res = await post({ agentId: st.agentId, query, payment });
  if (res.status !== 200) {
    // Merchant refused the voucher, so roll our books back. Re-signing the same cumulative later
    // is idempotent (and for Lamport produces the identical digest, so the one-time key is not reused).
    if (previous === undefined) delete st.signed[terms.merchant];
    else st.signed[terms.merchant] = previous;
    saveState(state);
  }
  return res;
}

// ── CLI ──
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const name = args.shift() ?? "A";
  let calls = 1;
  const ci = args.indexOf("--calls");
  if (ci >= 0) calls = Number(args.splice(ci, 2)[1]);
  const query = args.join(" ") || "stablecoin flows on QDay";

  for (let i = 1; i <= calls; i++) {
    console.log(`\nAgent ${name} → call ${i}/${calls}: "${query}"`);
    try {
      const { status, json } = await paidCall(name, query);
      if (status === 200) {
        const r = json.receipt as Record<string, string>;
        console.log(`  → 200 OK  [${r.kind}] cumulative=${r.cumulative}  settlement: ${r.settled}`);
        console.log(`  data: ${String(json.data).slice(0, 140)}…`);
      } else {
        console.log(`  ✖ ${status}: ${json.error}`);
      }
    } catch (e) {
      console.log(`  ✖ ${(e as Error).message}`);
    }
  }
}
