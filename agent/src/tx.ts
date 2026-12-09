import { BaseError, ContractFunctionRevertedError, type Abi, type Address, type Hex } from "viem";
import { publicClient, txLink, wallet } from "./config.js";

export interface Call {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

/** Pull the custom error / revert reason out of a viem error, in plain language. */
export function reason(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      return revert.data?.errorName ?? revert.reason ?? revert.shortMessage;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

const TRANSIENT = /timeout|ECONNRESET|ETIMEDOUT|nonce too low|replacement transaction underpriced|rate limit|503|502/i;

/**
 * Simulate → send → wait for confirmation. Simulation catches reverts before paying gas;
 * transient RPC failures are retried with backoff. Reverts are never retried.
 */
export async function send(pk: Hex, call: Call, label: string, attempts = 3): Promise<Hex> {
  const w = wallet(pk);
  for (let i = 1; ; i++) {
    try {
      const { request } = await publicClient.simulateContract({ ...call, account: w.account } as never);
      const hash = await w.writeContract(request as never);
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status !== "success") throw new Error(`${label}: reverted on-chain (${hash})`);
      console.log(`  ✔ ${label}  ${txLink(hash)}`);
      return hash;
    } catch (err) {
      const msg = reason(err);
      if (i >= attempts || !TRANSIENT.test(msg)) throw new Error(`${label} failed: ${msg}`);
      console.warn(`  … ${label}: ${msg} — retry ${i}/${attempts - 1}`);
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

/** Read the return value of a state-changing call without sending it. */
export async function simulate<T>(pk: Hex, call: Call): Promise<T> {
  const w = wallet(pk);
  const { result } = await publicClient.simulateContract({ ...call, account: w.account } as never);
  return result as T;
}

export async function sendValue(pk: Hex, to: Address, value: bigint, label: string): Promise<Hex> {
  const w = wallet(pk);
  const hash = await w.sendTransaction({ to, value, account: w.account, chain: w.chain });
  await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  console.log(`  ✔ ${label}  ${txLink(hash)}`);
  return hash;
}
