// npm run canary -- status
// npm run canary -- sweep     SIMULATED Q-Day: move the bait out of the canary wallet, then trip()
//
// In production the canary's private key is destroyed after setup, so the only way the bait can
// move is if someone derives the key from its on-chain public key — i.e. ECDSA is broken.
import { formatUnits, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { canaryAbi, deployment as D, loadState, publicClient, tokenAbi } from "./config.js";
import { send } from "./tx.js";

const action = process.argv[2] ?? "status";
const state = loadState();
const r = <T>(address: Hex, abi: never, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address, abi, functionName, args }) as Promise<T>;

const canaryAddr = await r<Hex>(D.canary, canaryAbi as never, "canary");
const bait = await r<bigint>(D.canary, canaryAbi as never, "bait");
const decimals = Number(await r<number>(D.token, tokenAbi as never, "decimals"));
const bal = await r<bigint>(D.token, tokenAbi as never, "balanceOf", [canaryAddr]);
const tripped = await r<boolean>(D.canary, canaryAbi as never, "tripped");

console.log(`Canary ${canaryAddr}: ${formatUnits(bal, decimals)} / ${formatUnits(bait, decimals)} tUSD8 bait — ${tripped ? "🔴 TRIPPED (Q-Day mode)" : "🟢 alive"}`);

if (action === "sweep" && !tripped) {
  console.log("\n⚛  Simulating a quantum attacker who derived the canary key from its public key…");
  const attacker = privateKeyToAccount(process.env.PRIVATE_KEY as Hex).address;
  if (bal > 0n) {
    await send(state.canaryKey, { address: D.token, abi: tokenAbi, functionName: "transfer", args: [attacker, bal] }, "bait swept");
  }
  await send(process.env.PRIVATE_KEY as Hex, { address: D.canary, abi: canaryAbi, functionName: "trip" }, "canary tripped — Hashline is now in Q-Day mode");
}
