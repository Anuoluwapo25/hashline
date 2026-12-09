// Lamport one-time signatures, byte-compatible with src/Lamport.sol and test/LamportSigner.sol.
//
// Keys are derived from one master seed so an agent only stores 32 bytes:
//   sk[i][b] = keccak256(abi.encode(seed, keyIndex, i, b))
// keyIndex == the agent's on-chain pqNonce, so the agent never has to persist which key is next.
import { concat, encodeAbiParameters, keccak256, type Hex } from "viem";

const SK_PARAMS = [
  { type: "bytes32" },
  { type: "uint256" },
  { type: "uint256" },
  { type: "uint256" },
] as const;

function sk(seed: Hex, keyIndex: bigint, i: number, b: number): Hex {
  return keccak256(encodeAbiParameters(SK_PARAMS, [seed, keyIndex, BigInt(i), BigInt(b)]));
}

export function publicKey(seed: Hex, keyIndex: bigint): Hex[] {
  const pk: Hex[] = new Array(512);
  for (let i = 0; i < 256; i++) {
    pk[2 * i] = keccak256(sk(seed, keyIndex, i, 0));
    pk[2 * i + 1] = keccak256(sk(seed, keyIndex, i, 1));
  }
  return pk;
}

/** 32-byte on-chain commitment to the one-time public key. */
export function commitment(seed: Hex, keyIndex: bigint): Hex {
  return keccak256(concat(publicKey(seed, keyIndex)));
}

export interface LamportSignature {
  reveals: Hex[]; // 256 × bytes32
  others: Hex[]; // 256 × bytes32
}

export function sign(seed: Hex, keyIndex: bigint, digest: Hex): LamportSignature {
  const d = BigInt(digest);
  const reveals: Hex[] = new Array(256);
  const others: Hex[] = new Array(256);
  for (let i = 0; i < 256; i++) {
    const bit = Number((d >> BigInt(255 - i)) & 1n);
    reveals[i] = sk(seed, keyIndex, i, bit);
    others[i] = keccak256(sk(seed, keyIndex, i, 1 - bit));
  }
  return { reveals, others };
}

/** Off-chain mirror of Lamport.verify — used by the merchant before relaying. */
export function verify(commit: Hex, digest: Hex, sig: LamportSignature): boolean {
  const d = BigInt(digest);
  const pk: Hex[] = new Array(512);
  for (let i = 0; i < 256; i++) {
    const h = keccak256(sig.reveals[i]);
    if (((d >> BigInt(255 - i)) & 1n) === 0n) {
      pk[2 * i] = h;
      pk[2 * i + 1] = sig.others[i];
    } else {
      pk[2 * i] = sig.others[i];
      pk[2 * i + 1] = h;
    }
  }
  return keccak256(concat(pk)) === commit;
}
