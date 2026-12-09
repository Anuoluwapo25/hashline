import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatUnits,
  http,
  parseAbi,
  type Address,
  type Hex,
} from "viem";

const env = import.meta.env;

export const config = {
  rpcUrl: env.VITE_RPC_URL as string | undefined,
  chainId: Number(env.VITE_CHAIN_ID ?? 0),
  explorer: ((env.VITE_EXPLORER_URL as string | undefined) ?? "").replace(/\/$/, ""),
  hashline: env.VITE_HASHLINE_ADDRESS as Address | undefined,
  startBlock: BigInt(env.VITE_START_BLOCK ?? 0),
};

export const configured = Boolean(config.rpcUrl && config.chainId && config.hashline);

export const chain = defineChain({
  id: config.chainId || 1,
  name: "Aevum testnet",
  nativeCurrency: { name: "QDay", symbol: "Q", decimals: 18 },
  rpcUrls: { default: { http: [config.rpcUrl ?? "http://127.0.0.1:8545"] } },
  blockExplorers: config.explorer ? { default: { name: "Explorer", url: config.explorer } } : undefined,
});

export const client = createPublicClient({ chain, transport: http(config.rpcUrl) });

export const hashlineAbi = parseAbi([
  "function token() view returns (address)",
  "function identity() view returns (address)",
  "function canary() view returns (address)",
  "function qDay() view returns (bool)",
  "function agents(uint256) view returns (bool registered, bool defaulted, uint8 posture, address sessionKey, uint64 sessionExpiry, uint128 perDrawCap, bytes32 pqCommitment, uint64 pqNonce, uint256 debt)",
  "function tabs(uint256, address) view returns (uint256 cumulative, uint256 owed, uint64 dueAt, bool defaulted)",
  "function creditLimit(uint256) view returns (uint256)",
  "function available(uint256) view returns (uint256)",
  "function multiplier(uint256) view returns (uint256)",
  "function repay(uint256 agentId, address merchant, uint256 amount)",
  "function revokeSession(uint256 agentId)",
  "function markDefault(uint256 agentId, address merchant)",
  "event AgentRegistered(uint256 indexed agentId, address indexed owner)",
  "event MerchantRegistered(address indexed merchant, uint256 indexed merchantAgentId)",
  "event SessionKeySet(uint256 indexed agentId, address indexed key, uint64 expiry, uint128 perDrawCap)",
  "event SessionRevoked(uint256 indexed agentId)",
  "event PQEnrolled(uint256 indexed agentId, bytes32 commitment, uint8 posture)",
  "event PQKeyRotated(uint256 indexed agentId, uint64 nonce, bytes32 nextCommitment)",
  "event Drawn(uint256 indexed agentId, address indexed merchant, uint256 amount, uint256 owed, uint64 dueAt, bool pq)",
  "event Repaid(uint256 indexed agentId, address indexed merchant, address payer, uint256 amount, uint256 owed)",
  "event TabClosed(uint256 indexed agentId, address indexed merchant, bool onTime)",
  "event Defaulted(uint256 indexed agentId, address indexed merchant, uint256 owed)",
  "event Cured(uint256 indexed agentId)",
]);

export const canaryAbi = parseAbi([
  "function canary() view returns (address)",
  "function bait() view returns (uint256)",
  "function armed() view returns (bool)",
  "function tripped() view returns (bool)",
  "function trippedAt() view returns (uint64)",
  "event Tripped(address indexed by, uint256 remainingBalance, uint64 at)",
]);

export const erc20Abi = parseAbi([
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
]);

export const identityAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
]);

export const POSTURES = ["ECDSA", "HYBRID", "PQ_ONLY"] as const;
export type Posture = (typeof POSTURES)[number];

export const txUrl = (h: Hex) => (config.explorer ? `${config.explorer}/tx/${h}` : undefined);
export const addrUrl = (a: Address) => (config.explorer ? `${config.explorer}/address/${a}` : undefined);
export const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;
export const fmt = (v: bigint, d: number) => {
  const n = Number(formatUnits(v, d));
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
};

/** Parse an ERC-8004 agent card stored as a data: URI (falls back gracefully for URLs). */
export function parseCard(uri: string): { name?: string; type?: string } {
  try {
    if (uri.startsWith("data:application/json;base64,")) return JSON.parse(atob(uri.split(",")[1]));
    if (uri.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.split(",")[1]));
  } catch {
    /* not a JSON card */
  }
  return {};
}

/** getLogs in chunks — public RPCs cap block ranges. */
export async function getAllLogs(fromBlock: bigint, toBlock: bigint) {
  const STEP = 5_000n;
  const out = [];
  for (let start = fromBlock; start <= toBlock; start += STEP) {
    const end = start + STEP - 1n > toBlock ? toBlock : start + STEP - 1n;
    out.push(...(await client.getLogs({ address: config.hashline!, events: hashlineAbi.filter((x) => x.type === "event"), fromBlock: start, toBlock: end })));
  }
  return out;
}

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };

export function injected(): Eip1193 | undefined {
  return (window as unknown as { ethereum?: Eip1193 }).ethereum;
}

export async function connectWallet() {
  const eth = injected();
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or a compatible wallet.");
  const hexId = `0x${config.chainId.toString(16)}`;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch {
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hexId, chainName: chain.name, rpcUrls: [config.rpcUrl], nativeCurrency: chain.nativeCurrency, blockExplorerUrls: config.explorer ? [config.explorer] : [] }],
    });
  }
  const wallet = createWalletClient({ chain, transport: custom(eth) });
  const [account] = await wallet.requestAddresses();
  return { wallet, account };
}
