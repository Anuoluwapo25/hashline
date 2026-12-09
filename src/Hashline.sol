// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Lamport} from "./Lamport.sol";

interface IIdentityRegistry {
    function ownerOf(uint256 agentId) external view returns (address);
}

interface IReputationRegistry {
    function giveFeedback(
        uint256 agentId,
        uint8 score,
        bytes32 tag1,
        bytes32 tag2,
        string calldata fileuri,
        bytes32 filehash,
        bytes calldata feedbackAuth
    ) external;

    function getSummary(uint256 agentId, address[] calldata clientAddresses, bytes32 tag1, bytes32 tag2)
        external
        view
        returns (uint64 count, uint8 averageScore);
}

interface IQuantumCanary {
    function tripped() external view returns (bool);
}

/// @title Hashline — quantum-priced credit lines for AI agents
/// @notice Merchants let ERC-8004 agents buy on a tab, settled later in tUSD8.
///         An agent's credit limit = reputation-based limit × quantum-posture multiplier.
///         When the Quantum Canary trips (ECDSA is broken), Hashline enters Q-Day mode:
///         ECDSA-only agents freeze and only post-quantum (Lamport) signed draws are accepted.
contract Hashline {
    // ───────────────────────────── types ─────────────────────────────

    enum Posture {
        ECDSA, // session key only — quantum-exposed
        HYBRID, // session key for draws + PQ key for recovery / Q-Day
        PQ_ONLY // every draw is Lamport-signed with a fresh one-time key
    }

    struct Agent {
        bool registered;
        bool defaulted;
        Posture posture;
        address sessionKey;
        uint64 sessionExpiry;
        uint128 perDrawCap;
        bytes32 pqCommitment; // hash of the *next* one-time Lamport public key
        uint64 pqNonce;
        uint256 debt; // total owed across all merchants
    }

    struct Tab {
        uint256 cumulative; // highest cumulative voucher amount accepted
        uint256 owed;
        uint64 dueAt;
        bool defaulted;
    }

    // ───────────────────────────── config ─────────────────────────────

    bytes32 public constant TAG = "hashline";
    bytes32 public constant TAG_REPAID = "repaid";
    bytes32 public constant TAG_LATE = "late";
    bytes32 public constant TAG_DEFAULT = "default";

    bytes32 public constant SESSION_DRAW_TYPEHASH = keccak256("Hashline.SessionDraw");
    bytes32 public constant PQ_DRAW_TYPEHASH = keccak256("Hashline.PQDraw");

    uint256 public constant MULT_ECDSA = 25; // percent
    uint256 public constant MULT_HYBRID = 100;
    uint256 public constant MULT_PQ_ONLY = 200;

    address public immutable token;
    IIdentityRegistry public immutable identity;
    IReputationRegistry public immutable reputation;
    IQuantumCanary public immutable canary;
    uint256 public immutable starterLimit; // limit for an agent with no history (before multiplier)
    uint64 public immutable term; // seconds a tab may stay open
    uint64 public immutable grace; // extra seconds before default

    // ───────────────────────────── state ─────────────────────────────

    mapping(uint256 => Agent) public agents;
    mapping(uint256 => mapping(address => Tab)) public tabs;
    mapping(address => uint256) public merchantAgentId; // 0 = not a merchant

    // ───────────────────────────── events ─────────────────────────────

    event AgentRegistered(uint256 indexed agentId, address indexed owner);
    event MerchantRegistered(address indexed merchant, uint256 indexed merchantAgentId);
    event SessionKeySet(uint256 indexed agentId, address indexed key, uint64 expiry, uint128 perDrawCap);
    event SessionRevoked(uint256 indexed agentId);
    event PQEnrolled(uint256 indexed agentId, bytes32 commitment, Posture posture);
    event PQKeyRotated(uint256 indexed agentId, uint64 nonce, bytes32 nextCommitment);
    event Drawn(
        uint256 indexed agentId, address indexed merchant, uint256 amount, uint256 owed, uint64 dueAt, bool pq
    );
    event Repaid(uint256 indexed agentId, address indexed merchant, address payer, uint256 amount, uint256 owed);
    event TabClosed(uint256 indexed agentId, address indexed merchant, bool onTime);
    event Defaulted(uint256 indexed agentId, address indexed merchant, uint256 owed);
    event Cured(uint256 indexed agentId);
    event FeedbackFailed(uint256 indexed agentId, bytes reason);

    // ───────────────────────────── errors ─────────────────────────────

    error NotAgentOwner();
    error NotRegistered();
    error AlreadyRegistered();
    error AgentDefaulted();
    error QDayMode();
    error WrongPosture();
    error UnknownMerchant();
    error SessionInvalid();
    error BadSignature();
    error Expired();
    error NothingToDraw();
    error OverPerDrawCap();
    error OverCreditLimit();
    error AlreadyEnrolled();
    error BadCommitment();
    error AmountTooHigh();
    error NotOverdue();
    error TransferFailed();

    constructor(
        address token_,
        IIdentityRegistry identity_,
        IReputationRegistry reputation_,
        IQuantumCanary canary_,
        uint256 starterLimit_,
        uint64 term_,
        uint64 grace_
    ) {
        token = token_;
        identity = identity_;
        reputation = reputation_;
        canary = canary_;
        starterLimit = starterLimit_;
        term = term_;
        grace = grace_;
    }

    modifier onlyAgentOwner(uint256 agentId) {
        if (identity.ownerOf(agentId) != msg.sender) revert NotAgentOwner();
        _;
    }

    // ───────────────────────────── onboarding ─────────────────────────────

    function registerAgent(uint256 agentId) external onlyAgentOwner(agentId) {
        Agent storage a = agents[agentId];
        if (a.registered) revert AlreadyRegistered();
        a.registered = true;
        emit AgentRegistered(agentId, msg.sender);
    }

    /// @notice A merchant proves its own ERC-8004 identity before it can open tabs.
    function registerMerchant(uint256 merchantId) external onlyAgentOwner(merchantId) {
        merchantAgentId[msg.sender] = merchantId;
        emit MerchantRegistered(msg.sender, merchantId);
    }

    /// @notice Owner scopes an ECDSA session key: expiry + per-draw cap. Disabled in Q-Day mode,
    ///         because the owner's own ECDSA key can no longer be trusted then.
    function setSessionKey(uint256 agentId, address key, uint64 expiry, uint128 perDrawCap)
        external
        onlyAgentOwner(agentId)
    {
        if (qDay()) revert QDayMode();
        Agent storage a = _registered(agentId);
        a.sessionKey = key;
        a.sessionExpiry = expiry;
        a.perDrawCap = perDrawCap;
        emit SessionKeySet(agentId, key, expiry, perDrawCap);
    }

    /// @notice Instant kill switch. Allowed even in Q-Day mode (revoking can only reduce risk).
    function revokeSession(uint256 agentId) external onlyAgentOwner(agentId) {
        Agent storage a = _registered(agentId);
        a.sessionKey = address(0);
        a.sessionExpiry = 0;
        emit SessionRevoked(agentId);
    }

    /// @notice Bind a post-quantum key to the agent. One-shot: after enrolment the PQ key
    ///         can only be rotated by itself, so a future quantum attacker who forges the
    ///         owner's ECDSA key cannot replace it.
    function enrollPQ(uint256 agentId, bytes32 commitment, bool pqOnly) external onlyAgentOwner(agentId) {
        if (qDay()) revert QDayMode();
        Agent storage a = _registered(agentId);
        if (a.pqCommitment != bytes32(0)) revert AlreadyEnrolled();
        if (commitment == bytes32(0)) revert BadCommitment();
        a.pqCommitment = commitment;
        a.posture = pqOnly ? Posture.PQ_ONLY : Posture.HYBRID;
        emit PQEnrolled(agentId, commitment, a.posture);
    }

    // ───────────────────────────── drawing credit ─────────────────────────────

    /// @notice Merchant redeems a cumulative voucher signed by the agent's ECDSA session key.
    ///         Cumulative amounts make vouchers replay-safe and let merchants batch many
    ///         off-chain API calls into one settlement.
    function drawWithSession(uint256 agentId, uint256 cumulative, uint64 deadline, bytes calldata sig) external {
        if (qDay()) revert QDayMode();
        Agent storage a = _active(agentId);
        if (a.posture == Posture.PQ_ONLY) revert WrongPosture();
        if (a.sessionKey == address(0) || block.timestamp > a.sessionExpiry) revert SessionInvalid();
        if (block.timestamp > deadline) revert Expired();

        bytes32 digest = sessionDrawDigest(agentId, msg.sender, cumulative, deadline);
        if (_recover(digest, sig) != a.sessionKey) revert BadSignature();

        uint256 delta = _delta(agentId, msg.sender, cumulative);
        if (delta > a.perDrawCap) revert OverPerDrawCap();
        _accrue(agentId, a, msg.sender, cumulative, delta, false);
    }

    /// @notice Draw authorised by a one-time Lamport signature. The signed message commits to the
    ///         next key, so every draw rotates the PQ key and no public key is ever reused.
    ///         Anyone may relay it (the merchant usually does); funds can only accrue to `merchant`.
    function drawPQ(
        uint256 agentId,
        address merchant,
        uint256 cumulative,
        bytes32 nextCommitment,
        bytes32[256] calldata reveals,
        bytes32[256] calldata others
    ) external {
        Agent storage a = _active(agentId);
        if (a.posture == Posture.ECDSA) revert WrongPosture();
        if (nextCommitment == bytes32(0) || nextCommitment == a.pqCommitment) revert BadCommitment();

        bytes32 digest = pqDrawDigest(agentId, merchant, cumulative, a.pqNonce, nextCommitment);
        if (!Lamport.verify(a.pqCommitment, digest, reveals, others)) revert BadSignature();

        a.pqCommitment = nextCommitment;
        emit PQKeyRotated(agentId, ++a.pqNonce, nextCommitment);

        uint256 delta = _delta(agentId, merchant, cumulative);
        _accrue(agentId, a, merchant, cumulative, delta, true);
    }

    // ───────────────────────────── settlement ─────────────────────────────

    /// @notice Anyone (agent, owner, sponsor) can pay down a tab; tUSD8 goes straight to the merchant.
    function repay(uint256 agentId, address merchant, uint256 amount) external {
        Tab storage t = tabs[agentId][merchant];
        if (amount == 0 || amount > t.owed) revert AmountTooHigh();
        Agent storage a = agents[agentId];

        t.owed -= amount;
        a.debt -= amount;
        _safeTransferFrom(msg.sender, merchant, amount);
        emit Repaid(agentId, merchant, msg.sender, amount, t.owed);

        if (t.owed == 0) {
            bool wasDefaulted = t.defaulted;
            bool onTime = !wasDefaulted && block.timestamp <= t.dueAt;
            t.dueAt = 0;
            t.defaulted = false;
            emit TabClosed(agentId, merchant, onTime);
            // A defaulted tab already received its 0-score; don't add a second review for the cure.
            if (!wasDefaulted) _feedback(agentId, onTime ? 100 : 60, onTime ? TAG_REPAID : TAG_LATE);
        }
        if (a.defaulted && a.debt == 0) {
            a.defaulted = false; // cured — but the default stays in their ERC-8004 reputation
            emit Cured(agentId);
        }
    }

    /// @notice Permissionless: once a tab is past due + grace, anyone can mark the agent defaulted.
    ///         The agent is frozen at every merchant and gets a 0 score in ERC-8004 reputation.
    function markDefault(uint256 agentId, address merchant) external {
        Tab storage t = tabs[agentId][merchant];
        if (t.owed == 0 || t.defaulted || block.timestamp <= uint256(t.dueAt) + grace) revert NotOverdue();
        t.defaulted = true;
        agents[agentId].defaulted = true;
        emit Defaulted(agentId, merchant, t.owed);
        _feedback(agentId, 0, TAG_DEFAULT);
    }

    // ───────────────────────────── views ─────────────────────────────

    function qDay() public view returns (bool) {
        return address(canary) != address(0) && canary.tripped();
    }

    /// @notice Reputation limit before the quantum multiplier. Uses only Hashline's own feedback,
    ///         so nobody can inflate an agent's credit by spamming the reputation registry.
    function baseLimit(uint256 agentId) public view returns (uint256) {
        address[] memory clients = new address[](1);
        clients[0] = address(this);
        (uint64 count, uint8 avg) = reputation.getSummary(agentId, clients, TAG, bytes32(0));
        if (count == 0) return starterLimit;
        uint256 c = count > 20 ? 20 : count;
        // each good settlement adds 20% headroom (max 5x), scaled by average score
        return starterLimit * (100 + 20 * c) * avg / 10_000;
    }

    function multiplier(uint256 agentId) public view returns (uint256) {
        Posture p = agents[agentId].posture;
        if (p == Posture.PQ_ONLY) return MULT_PQ_ONLY;
        if (p == Posture.HYBRID) return MULT_HYBRID;
        return qDay() ? 0 : MULT_ECDSA;
    }

    function creditLimit(uint256 agentId) public view returns (uint256) {
        Agent storage a = agents[agentId];
        if (!a.registered || a.defaulted) return 0;
        return baseLimit(agentId) * multiplier(agentId) / 100;
    }

    function available(uint256 agentId) external view returns (uint256) {
        uint256 limit = creditLimit(agentId);
        uint256 debt = agents[agentId].debt;
        return limit > debt ? limit - debt : 0;
    }

    function sessionDrawDigest(uint256 agentId, address merchant, uint256 cumulative, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(SESSION_DRAW_TYPEHASH, block.chainid, address(this), agentId, merchant, cumulative, deadline)
        );
    }

    function pqDrawDigest(uint256 agentId, address merchant, uint256 cumulative, uint64 nonce, bytes32 nextCommitment)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(
                PQ_DRAW_TYPEHASH, block.chainid, address(this), agentId, merchant, cumulative, nonce, nextCommitment
            )
        );
    }

    // ───────────────────────────── internals ─────────────────────────────

    function _registered(uint256 agentId) internal view returns (Agent storage a) {
        a = agents[agentId];
        if (!a.registered) revert NotRegistered();
    }

    function _active(uint256 agentId) internal view returns (Agent storage a) {
        a = _registered(agentId);
        if (a.defaulted) revert AgentDefaulted();
    }

    function _delta(uint256 agentId, address merchant, uint256 cumulative) internal view returns (uint256) {
        if (merchantAgentId[merchant] == 0) revert UnknownMerchant();
        uint256 prev = tabs[agentId][merchant].cumulative;
        if (cumulative <= prev) revert NothingToDraw();
        return cumulative - prev;
    }

    function _accrue(uint256 agentId, Agent storage a, address merchant, uint256 cumulative, uint256 delta, bool pq)
        internal
    {
        if (a.debt + delta > creditLimit(agentId)) revert OverCreditLimit();
        Tab storage t = tabs[agentId][merchant];
        t.cumulative = cumulative;
        t.owed += delta;
        if (t.dueAt == 0) t.dueAt = uint64(block.timestamp) + term;
        a.debt += delta;
        emit Drawn(agentId, merchant, delta, t.owed, t.dueAt, pq);
    }

    function _feedback(uint256 agentId, uint8 score, bytes32 tag2) internal {
        // Reputation is best-effort: a registry failure must never block repayment.
        try reputation.giveFeedback(agentId, score, TAG, tag2, "", bytes32(0), "") {}
        catch (bytes memory reason) {
            emit FeedbackFailed(agentId, reason);
        }
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) revert BadSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        // reject malleable high-s signatures
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) revert BadSignature();
        bytes32 ethHash = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
        address signer = ecrecover(ethHash, v, r, s);
        if (signer == address(0)) revert BadSignature();
        return signer;
    }

    function _safeTransferFrom(address from, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
