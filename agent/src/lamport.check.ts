// Quick self-check: sign/verify round trip and tamper detection.
import { keccak256, toHex } from "viem";
import { commitment, sign, verify } from "./lamport.js";

const seed = keccak256(toHex("seed"));
const c = commitment(seed, 0n);
const d = keccak256(toHex("hello quantum world"));
const sig = sign(seed, 0n, d);

const ok = verify(c, d, sig);
const wrongMsg = verify(c, keccak256(toHex("other")), sig);
const tampered = verify(c, d, { ...sig, reveals: [keccak256("0x01"), ...sig.reveals.slice(1)] });

console.log({ commitment: c, ok, wrongMsg, tampered });
if (!ok || wrongMsg || tampered) process.exit(1);
console.log("lamport: OK");
