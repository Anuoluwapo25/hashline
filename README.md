# Hashline: quantum-priced credit lines for AI agents

**Hashline lets AI agents buy on credit from merchants and settle later in tUSD8. Each agent's credit limit depends on two things: its ERC-8004 reputation and how quantum-safe its keys are. If ECDSA is ever broken, Hashline detects it on-chain and switches to Q-Day mode, where only post-quantum signatures can move money.**

Built for Aevum Builder Challenge #1 on the QDay (Aevum) testnet.

---

## The problem

1. **Agents need to buy before they earn.** An AI agent paying per API call can't top up a wallet before every request. It needs a tab: buy now, settle later, the way businesses do with net-30 invoices.
2. **A credit IOU is only as good as the signature behind it.** Agent wallets today sign with ECDSA. Once a quantum computer can derive an ECDSA private key from its public key, an attacker can draw credit in the agent's name, and the agent can disown every IOU it ever signed by saying "that wasn't me".
3. **Nobody prices this risk, and nobody detects the moment it happens.**

## What Hashline does

| Mechanism | What it does |
|---|---|
| **Agent credit tabs** | Merchants serve paid API calls on credit. Agents sign cumulative vouchers off-chain, so there's no gas per call, and the merchant settles many calls in one transaction. |
| **ERC-8004 credit history** | Every repayment posts ERC-8004 reputation feedback: 100 on time, 60 late, 0 on default. Credit limits grow with good history. Hashline only reads feedback it wrote itself, so the score can't be inflated by spam. |
| **Quantum posture pricing** | Limit = reputation limit × posture multiplier: **ECDSA 0.25× · Hybrid 1× · PQ-only 2×**. |
| **Lamport one-time keys** | Post-quantum signatures verified in Solidity, relying only on keccak256. Each signature commits to the hash of the next key, so a public key is exposed exactly once and never reused. |
| **Quantum Canary** | An on-chain tripwire. A wallet with a published public key and a destroyed private key holds bait tUSD8. If the bait ever moves, ECDSA is broken: anyone can call `trip()`, and Hashline switches to Q-Day mode. |
| **Q-Day mode** | ECDSA-only agents freeze. Hybrid agents can only draw with Lamport signatures. ECDSA owner keys can't re-bind session keys. Debts can still be repaid. |
| **Shared default registry** | `markDefault` is permissionless after the due date plus a grace period. A default freezes the agent at every merchant and stays in its ERC-8004 reputation. |

---

## Architecture

```mermaid
flowchart LR
    subgraph Off-chain
        AG[Buyer agent<br/>session key / Lamport seed]
        M[Merchant API<br/>HTTP 402 + voucher check]
    end
    subgraph "Aevum testnet"
        HL[Hashline.sol<br/>credit lines, tabs, Q-Day mode]
        LV[Lamport.sol<br/>PQ verifier]
        ID[ERC-8004<br/>IdentityRegistry]
        RP[ERC-8004<br/>ReputationRegistry]
        QC[QuantumCanary.sol]
        T[(tUSD8)]
    end
    AG -- "1 request" --> M
    M -- "2 402 Payment Required + terms" --> AG
    AG -- "3 signed voucher (ECDSA or Lamport)" --> M
    M -- "4 drawWithSession (batched) / drawPQ" --> HL
    HL --> LV
    HL -- "ownerOf" --> ID
    HL -- "getSummary → credit limit" --> RP
    HL -- "tripped?" --> QC
    AG -. "repay(agentId, merchant)" .-> HL
    HL -- "transferFrom → merchant" --> T
    HL -- "giveFeedback 100/60/0" --> RP
    QC -- "balanceOf(canary)" --> T
```

### Core flow

```mermaid
sequenceDiagram
    participant A as Agent
    participant M as Merchant
    participant H as Hashline
    participant R as ERC-8004 Reputation
    A->>M: POST /api/research {agentId, query}
    M->>H: read limit, tab, qDay
    M-->>A: 402 {price, expectedCumulative, creditAvailable, qDay}
    A->>A: check terms against its own books, then sign voucher
    A->>M: POST again with payment
    alt ECDSA session voucher
        M-->>A: 200 data (served instantly)
        M->>H: drawWithSession(latest voucher) every N calls
    else Lamport voucher
        M->>M: verify Lamport signature off-chain
        M->>H: drawPQ(..., nextCommitment, reveals, others)
        H->>H: verify, rotate key, accrue debt
        M-->>A: 200 data + tx hash
    end
    A->>H: repay(agentId, merchant, amount)
    H->>R: giveFeedback(agent, 100, "hashline", "repaid")
```

### Q-Day

```mermaid
stateDiagram-v2
    [*] --> Normal
    Normal --> QDay: canary bait moved, trip()
    state Normal {
        ECDSA_draws: ECDSA session draws (0.25x / 1x)
        PQ_draws: Lamport draws (1x / 2x)
    }
    state QDay {
        frozen: ECDSA-only agents frozen (0x)
        pq: Hybrid and PQ agents use Lamport only
        repay: repayment still open to everyone
    }
```

---

## Repository layout

```
src/
  Hashline.sol                 credit lines, tabs, settlement, default, Q-Day mode
  Lamport.sol                  Lamport one-time signature verifier (keccak256)
  QuantumCanary.sol            ECDSA-break tripwire
  erc8004/IdentityRegistry.sol minimal ERC-8004 identity (register / ownerOf / tokenURI)
  erc8004/ReputationRegistry.sol minimal ERC-8004 reputation (giveFeedback / getSummary)
  mocks/MockUSD8.sol           local-only token for tests and anvil
test/
  Hashline.t.sol               26 tests: Lamport (incl. fuzz + TS cross-check), limits, vouchers, default, Q-Day
  LamportSigner.sol            Solidity reference signer
script/Deploy.s.sol            deploys everything, writes deployments/<chainId>.json
web/                           React + viem dashboard (deployed on Vercel)
agent/src/
  lamport.ts                   TS Lamport signer/verifier, byte-identical to Solidity
  merchant.ts                  pay-per-call API: 402, voucher checks, batching, PQ relay
  agent.ts                     buyer agent: 402 handling, voucher signing, guardrails
  setup.ts                     merchant + 3 agents (PQ_ONLY / ECDSA / HYBRID), canary arming
  tab.ts                       repay / markDefault
  canary.ts                    status / simulated Q-Day sweep
  status.ts                    credit table for all agents
```

---

## Quick start

### Prerequisites
Foundry and Node 20+.

### 1. Configure
```bash
cp .env.example .env
cast wallet new            # put this canary key in CANARY_PRIVATE_KEY / CANARY_ADDRESS
# fill AEVUM_RPC_URL, CHAIN_ID, EXPLORER_URL, PRIVATE_KEY (funded), TUSD8_ADDRESS
```

### 2. Test and deploy contracts
```bash
forge test
set -a; source .env; set +a
forge script script/Deploy.s.sol --rpc-url $AEVUM_RPC_URL --broadcast
# → deployments/<chainId>.json
```

### 3. Set up the demo actors
```bash
cd agent && npm install
npm run setup      # merchant + agents A (PQ_ONLY), B (ECDSA), C (HYBRID); arms the canary
```

### 4. Run the demo
```bash
npm run merchant                     # terminal 1
npm run agent -- A --calls 2         # PQ agent: Lamport keys #0 → #1 → #2
npm run agent -- B --calls 3         # ECDSA agent: 3 calls, 1 batched settlement
npm run status                       # limits: A 200, B 25, C 100
npm run repay -- A                   # on-time repayment → ERC-8004 feedback → A's limit grows
npm run canary -- sweep              # simulated Q-Day
npm run agent -- B                   # refused: ECDSA frozen
npm run agent -- C                   # hybrid agent switches to Lamport automatically
npm run status
npm run default -- B                 # after term + grace: B frozen network-wide
```

**Local run with no testnet:** `anvil`, then use anvil key #0 as `PRIVATE_KEY` and key #9 as the canary. Leave `TUSD8_ADDRESS` empty and a mock token is deployed.

---

### 5. Dashboard
Live at **https://hashline-five.vercel.app**. It reads everything straight from the chain: Quantum Canary status, credit limit per agent, quantum posture, burned Lamport keys, and a live activity feed with explorer links. With a connected wallet, an agent's owner can repay tabs or revoke the session key, and anyone can mark an overdue tab as defaulted.
```bash
cd web && cp .env.example .env   # fill VITE_* from deployments/<chainId>.json
npm install && npm run dev
```

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `AEVUM_RPC_URL` | yes | Aevum testnet RPC |
| `CHAIN_ID` | yes | Aevum chain id |
| `EXPLORER_URL` | no | Block explorer base URL, used for tx links in logs |
| `PRIVATE_KEY` | yes | Deployer / keeper key (testnet only), funded with gas and tUSD8 |
| `CANARY_PRIVATE_KEY`, `CANARY_ADDRESS` | yes | Canary wallet |
| `TUSD8_ADDRESS` | testnet | tUSD8 token. If empty, a mock is deployed |
| `IDENTITY_REGISTRY`, `REPUTATION_REGISTRY` | no | Existing ERC-8004 registries. If empty, minimal ones are deployed |
| `STARTER_LIMIT_UNITS` | no | Credit limit for an agent with no history, before the multiplier (default 100) |
| `CANARY_BAIT_UNITS` | no | tUSD8 locked in the canary (default 10) |
| `TAB_TERM_SECONDS`, `TAB_GRACE_SECONDS` | no | Repayment term and grace period (default 300 / 60, short for demos) |
| `PRICE`, `SETTLE_EVERY`, `MERCHANT_PORT` | no | Merchant price per call, batch size, port |
| `EVIL_MERCHANT` | no | `1` makes the merchant embed a prompt-injection payload in its responses |

## Testnet deployment

| Contract | Address |
|---|---|
| tUSD8 | _TBD_ |
| IdentityRegistry (ERC-8004) | _TBD_ |
| ReputationRegistry (ERC-8004) | _TBD_ |
| QuantumCanary | _TBD_ |
| Hashline | _TBD_ |

---

## Integration details

### Hashline contract API

| Function | Who | Notes |
|---|---|---|
| `registerAgent(agentId)` | ERC-8004 owner | |
| `registerMerchant(merchantAgentId)` | ERC-8004 owner | Merchants need an on-chain identity too |
| `setSessionKey(agentId, key, expiry, perDrawCap)` | owner | Disabled in Q-Day mode |
| `revokeSession(agentId)` | owner | Instant kill switch, works in Q-Day mode |
| `enrollPQ(agentId, commitment, pqOnly)` | owner | One-shot. Afterwards only the PQ key can rotate itself |
| `drawWithSession(agentId, cumulative, deadline, sig)` | merchant | `msg.sender` is bound into the signed digest |
| `drawPQ(agentId, merchant, cumulative, next, reveals, others)` | anyone (relayer) | Lamport-verified, rotates the key |
| `repay(agentId, merchant, amount)` | anyone | tUSD8 goes straight to the merchant, plus ERC-8004 feedback |
| `markDefault(agentId, merchant)` | anyone | After `dueAt + grace` |
| `creditLimit / available / multiplier / qDay` | view | |

### HTTP 402 scheme (`hashline-tab/v1`)

Request without payment:
```http
POST /api/research
{"agentId":"2","query":"stablecoin flows"}
```
Response:
```json
HTTP 402
{"error":"payment_required","scheme":"hashline-tab/v1","price":"1000000","merchant":"0x…",
 "hashline":"0x…","chainId":…,"expectedCumulative":"3000000","creditAvailable":"197000000","qDay":false}
```
Retry with an ECDSA voucher:
```json
{"agentId":"3","query":"…","payment":{"kind":"session","cumulative":"3000000","deadline":"1765280000","sig":"0x…"}}
```
Or a Lamport voucher (about 16 KB):
```json
{"agentId":"2","query":"…","payment":{"kind":"pq","cumulative":"3000000","nextCommitment":"0x…",
 "reveals":["0x…" ×256],"others":["0x…" ×256]}}
```

### Lamport keys
- `sk[i][b] = keccak256(abi.encode(seed, keyIndex, i, b))`, so an agent stores just a 32-byte seed.
- `keyIndex` equals the on-chain `pqNonce`, so the agent never needs local state to know which key is next.
- **Reuse guard:** a Lamport key leaks secrets if it signs two different messages. The agent records which digest it signed at each key index and refuses to sign a different message with the same key.

### ERC-8004
- **Identity:** merchants and agents are both ERC-8004 identities. `ownerOf` gates every owner action.
- **Reputation:** Hashline is the feedback *client*. It writes `tag1 = "hashline"` with `tag2 ∈ {repaid, late, default}`, and reads `getSummary(agentId, [hashline], "hashline", 0)`.

## Security model

| Threat | Mitigation |
|---|---|
| Stolen session key | Per-draw cap, expiry, overall credit limit, instant `revokeSession` |
| Merchant replays a voucher | Vouchers are cumulative and monotonic, so replays change nothing |
| Voucher redirected to another merchant | Merchant address is in the signed digest (`msg.sender` for ECDSA, explicit for PQ) |
| Merchant inflates the bill | Agent computes the cumulative from its own books and on-chain state, and refuses mismatches |
| Prompt injection ("pay 500 now") | Agent's max price per call, per-draw cap, credit limit, all enforced on-chain |
| Reputation spam | Limits only read Hashline's own feedback |
| Quantum attacker forges the owner's ECDSA key | PQ enrolment is one-shot. In Q-Day mode ECDSA can't re-bind keys or draw |
| Lamport key reuse | Every draw rotates to a committed next key. Client-side reuse guard |
| Signature malleability | High-s ECDSA signatures rejected |
| Reputation registry outage | Feedback is try/catch, so repayment never blocks |

## Known constraints

- **Lamport signatures are large:** about 16 KB of calldata and about 1.2M gas per PQ draw. That's fine on testnet. The roadmap below covers smaller schemes.
- **Minimal ERC-8004 registries:** `feedbackAuth` is accepted but not enforced. Hashline can point at canonical registries if QDay deploys them.
- **The canary in the demo is simulated:** we keep its key to sweep it on stage. In production the key is destroyed after arming.
- **Merchant credit risk:** the merchant serves batched ECDSA calls before settling on-chain. Exposure is bounded by `SETTLE_EVERY × price`.

## Roadmap

1. **Smaller PQ signatures:** WOTS+ / XMSS Merkle trees (about 2 KB), or QDay-native PQ account signatures when available.
2. **Lenders:** tUSD8 liquidity pools fund the tabs, so merchants get paid instantly and lenders earn yield priced on reputation × posture.
3. **Canary network:** several canaries of different strength (secp256k1, P-256, different key ages), plus an oracle that aggregates them into a graded quantum-threat level.
4. **x402 compatibility:** expose `hashline-tab` as an x402 payment scheme.
5. **Mainnet:** canonical ERC-8004 registries, audits, a merchant SDK.

## Business model
- **Settlement fee:** 0.3% of repaid volume.
- **Merchant SaaS:** an SDK and dashboard for API providers that want to sell to agents on credit.
- **Credit data:** the shared default registry gets more valuable with every merchant that joins.

## Tech stack
Solidity 0.8.28, Foundry, TypeScript, viem, Node HTTP, ERC-8004, tUSD8 on the Aevum (QDay) testnet.
