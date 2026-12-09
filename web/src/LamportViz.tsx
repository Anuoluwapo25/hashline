import { useMemo, useState } from "react";
import { concat, encodeAbiParameters, keccak256, toHex, type Hex } from "viem";

// Same key derivation as the contracts and the agent SDK:
//   sk[i][b] = keccak256(abi.encode(seed, keyIndex, i, b)),  pk = keccak256(sk)
const P = [{ type: "bytes32" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }] as const;
const SEED = keccak256(toHex("hashline-demo-seed"));
const sk = (k: bigint, i: number, b: number) => keccak256(encodeAbiParameters(P, [SEED, k, BigInt(i), BigInt(b)]));

function commitment(k: bigint): Hex {
  const pk: Hex[] = [];
  for (let i = 0; i < 256; i++) pk.push(keccak256(sk(k, i, 0)), keccak256(sk(k, i, 1)));
  return keccak256(concat(pk));
}

const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

export function LamportViz() {
  const [key, setKey] = useState(0n);
  const [amount, setAmount] = useState(3);

  const view = useMemo(() => {
    const message = `Agent A owes Oracle API ${amount}.00 tUSD8 · key #${key}`;
    const digest = keccak256(toHex(message));
    const d = BigInt(digest);
    const bits = Array.from({ length: 256 }, (_, i) => Number((d >> BigInt(255 - i)) & 1n));
    return { message, digest, bits, current: commitment(key), next: commitment(key + 1n), revealedSample: sk(key, 0, bits[0]) };
  }, [key, amount]);

  const ones = view.bits.filter(Boolean).length;

  return (
    <div className="lviz">
      <div className="lviz-grid-wrap">
        <div className="lviz-grid" key={key.toString()} aria-label="256 Lamport key pairs; the revealed half of each is filled">
          {view.bits.map((b, i) => (
            <span key={i} className={`pair b${b}`} style={{ animationDelay: `${i * 2.5}ms` }}>
              <i />
              <i />
            </span>
          ))}
        </div>
        <div className="lviz-legend">
          <span><i className="sw sw-top" /> secret 0 revealed</span>
          <span><i className="sw sw-bot" /> secret 1 revealed</span>
        </div>
      </div>

      <div className="lviz-side">
        <div className="kv">
          <span className="kv-k">Signing</span>
          <span className="kv-v">“{view.message}”</span>
        </div>
        <div className="kv">
          <span className="kv-k">Digest</span>
          <span className="kv-v mono">{short(view.digest)}</span>
        </div>
        <div className="kv">
          <span className="kv-k">Revealed</span>
          <span className="kv-v">
            256 of 512 secrets · {256 - ones} zeros, {ones} ones
          </span>
        </div>
        <div className="kv">
          <span className="kv-k">Key #{key.toString()}</span>
          <span className="kv-v mono">{short(view.current)}</span>
        </div>
        <div className="kv">
          <span className="kv-k">Commits to #{(key + 1n).toString()}</span>
          <span className="kv-v mono sage">{short(view.next)}</span>
        </div>

        <div className="lviz-actions">
          <button
            className="btn-primary"
            onClick={() => {
              setKey((k) => k + 1n);
              setAmount((a) => a + 1);
            }}
          >
            Sign the next payment
          </button>
          <span className="burned">
            {key === 0n ? "No keys burned yet" : `${key.toString()} key${key === 1n ? "" : "s"} burned, never reusable`}
          </span>
        </div>
        <p className="fine">
          This is a real Lamport signature, computed in your browser with the same code Hashline's contracts verify. Only hashes are involved,
          so a quantum computer has nothing to break.
        </p>
      </div>
    </div>
  );
}
