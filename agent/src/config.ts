import { config as loadEnv } from "dotenv";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "../..");
loadEnv({ path: resolve(ROOT, ".env") });

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing env var ${name} (see .env.example)`);
  return v;
}

export const RPC_URL = env("AEVUM_RPC_URL", "http://127.0.0.1:8545");
export const CHAIN_ID = Number(env("CHAIN_ID", "31337"));
export const EXPLORER_URL = process.env.EXPLORER_URL ?? "";

export const chain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_ID === 31337 ? "anvil" : "Aevum testnet",
  nativeCurrency: { name: "QDay", symbol: "Q", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

export function wallet(pk: Hex) {
  return createWalletClient({ account: privateKeyToAccount(pk), chain, transport: http(RPC_URL) });
}

export function txLink(hash: Hex): string {
  return EXPLORER_URL ? `${EXPLORER_URL.replace(/\/$/, "")}/tx/${hash}` : hash;
}

// ───────── deployment + ABIs (from forge build output) ─────────

export interface Deployment {
  chainId: number;
  startBlock: number;
  mockToken: boolean;
  token: Address;
  identityRegistry: Address;
  reputationRegistry: Address;
  canary: Address;
  hashline: Address;
}

export const deployment: Deployment = JSON.parse(
  readFileSync(resolve(ROOT, `deployments/${CHAIN_ID}.json`), "utf8"),
);

function abi(file: string, name: string): Abi {
  return JSON.parse(readFileSync(resolve(ROOT, `out/${file}/${name}.json`), "utf8")).abi;
}

export const hashlineAbi = abi("Hashline.sol", "Hashline");
export const canaryAbi = abi("QuantumCanary.sol", "QuantumCanary");
export const identityAbi = abi("IdentityRegistry.sol", "IdentityRegistry");
export const reputationAbi = abi("ReputationRegistry.sol", "ReputationRegistry");
export const tokenAbi = abi("MockUSD8.sol", "MockUSD8"); // ERC-20 surface (+ mint on mock only)

// ───────── local demo state (keys + ids created by setup.ts) ─────────

export interface AgentState {
  agentId: string;
  ownerKey: Hex;
  posture: "ECDSA" | "HYBRID" | "PQ_ONLY";
  sessionKey?: Hex;
  pqSeed?: Hex;
  /** highest cumulative voucher this agent has signed, per merchant — never sign below it */
  signed: Record<string, string>;
  /** "merchant:pq:keyIndex" → digest signed with that one-time key (Lamport reuse guard) */
  pqSigned?: Record<string, Hex>;
}

export interface State {
  merchant: { key: Hex; agentId: string };
  canaryKey: Hex;
  agents: Record<string, AgentState>;
}

const STATE_FILE = resolve(ROOT, `deployments/state.${CHAIN_ID}.json`);

export function loadState(): State {
  if (!existsSync(STATE_FILE)) throw new Error("No demo state — run `npm run setup` first");
  return JSON.parse(readFileSync(STATE_FILE, "utf8"));
}

export function saveState(s: State) {
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

export const MERCHANT_URL = process.env.MERCHANT_URL ?? "http://127.0.0.1:8402";
