// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Hashline, IIdentityRegistry, IReputationRegistry, IQuantumCanary} from "../src/Hashline.sol";
import {Lamport} from "../src/Lamport.sol";
import {QuantumCanary, IERC20Balance} from "../src/QuantumCanary.sol";
import {IdentityRegistry} from "../src/erc8004/IdentityRegistry.sol";
import {ReputationRegistry, IIdentityOwner} from "../src/erc8004/ReputationRegistry.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {LamportSigner} from "./LamportSigner.sol";

contract LamportHarness {
    function verify(bytes32 c, bytes32 d, bytes32[256] calldata r, bytes32[256] calldata o)
        external
        pure
        returns (bool)
    {
        return Lamport.verify(c, d, r, o);
    }
}

contract LamportTest is Test {
    LamportHarness h = new LamportHarness();
    bytes32 seed = keccak256("seed");

    function test_validSignature() public view {
        bytes32 c = LamportSigner.commitment(seed, 0);
        bytes32 d = keccak256("hello quantum world");
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seed, 0, d);
        assertTrue(h.verify(c, d, r, o));
    }

    /// Pinned against agent/src/lamport.check.ts — proves TS and Solidity derive identical keys.
    function test_matchesTypeScriptSigner() public pure {
        assertEq(
            LamportSigner.commitment(keccak256("seed"), 0),
            0x817a132ef9d35c8b4984fb2a4e94c0404caab2ecb8df4d99105a1e27827ff84f
        );
    }

    function test_wrongMessageFails() public view {
        bytes32 c = LamportSigner.commitment(seed, 0);
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seed, 0, keccak256("a"));
        assertFalse(h.verify(c, keccak256("b"), r, o));
    }

    function test_wrongKeyFails() public view {
        bytes32 c = LamportSigner.commitment(seed, 1);
        bytes32 d = keccak256("a");
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seed, 0, d);
        assertFalse(h.verify(c, d, r, o));
    }

    function testFuzz_tamperedRevealFails(uint8 idx, bytes32 junk) public view {
        bytes32 c = LamportSigner.commitment(seed, 0);
        bytes32 d = keccak256("a");
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seed, 0, d);
        vm.assume(junk != r[idx]);
        r[idx] = junk;
        assertFalse(h.verify(c, d, r, o));
    }
}

contract HashlineTest is Test {
    MockUSD8 usd;
    IdentityRegistry idReg;
    ReputationRegistry repReg;
    QuantumCanary canary;
    Hashline hl;

    uint256 constant U = 1e6; // tUSD8 unit (6 decimals in mock)
    uint256 constant STARTER = 100 * U;
    uint64 constant TERM = 1 days;
    uint64 constant GRACE = 1 hours;

    address ownerA = makeAddr("ownerA"); // PQ_ONLY agent owner
    address ownerB = makeAddr("ownerB"); // ECDSA agent owner
    address ownerC = makeAddr("ownerC"); // HYBRID agent owner
    address merchant = makeAddr("merchant");
    address canaryEOA;
    uint256 canaryPk;
    uint256 sessionPkB = 0xB0B;
    uint256 sessionPkC = 0xC0C;

    uint256 agentA;
    uint256 agentB;
    uint256 agentC;
    bytes32 seedA = keccak256("agent-A-master-seed");
    bytes32 seedC = keccak256("agent-C-master-seed");
    uint256 keyIdxA;
    uint256 keyIdxC;

    function setUp() public {
        usd = new MockUSD8();
        idReg = new IdentityRegistry();
        repReg = new ReputationRegistry(IIdentityOwner(address(idReg)));
        (canaryEOA, canaryPk) = makeAddrAndKey("canary");
        canary = new QuantumCanary(IERC20Balance(address(usd)), canaryEOA, 10 * U);
        usd.mint(canaryEOA, 10 * U);
        canary.arm();

        hl = new Hashline(
            address(usd),
            IIdentityRegistry(address(idReg)),
            IReputationRegistry(address(repReg)),
            IQuantumCanary(address(canary)),
            STARTER,
            TERM,
            GRACE
        );

        vm.prank(merchant);
        uint256 mId = idReg.register("ipfs://merchant");
        vm.prank(merchant);
        hl.registerMerchant(mId);

        agentA = _newAgent(ownerA, "ipfs://agentA");
        agentB = _newAgent(ownerB, "ipfs://agentB");
        agentC = _newAgent(ownerC, "ipfs://agentC");

        vm.prank(ownerA);
        hl.enrollPQ(agentA, LamportSigner.commitment(seedA, 0), true);

        vm.prank(ownerB);
        hl.setSessionKey(agentB, vm.addr(sessionPkB), uint64(block.timestamp + 7 days), uint128(20 * U));

        vm.startPrank(ownerC);
        hl.setSessionKey(agentC, vm.addr(sessionPkC), uint64(block.timestamp + 7 days), uint128(20 * U));
        hl.enrollPQ(agentC, LamportSigner.commitment(seedC, 0), false);
        vm.stopPrank();
    }

    // ───────── helpers ─────────

    function _newAgent(address owner, string memory uri) internal returns (uint256 id) {
        vm.startPrank(owner);
        id = idReg.register(uri);
        hl.registerAgent(id);
        vm.stopPrank();
        usd.mint(owner, 1_000 * U);
        vm.prank(owner);
        usd.approve(address(hl), type(uint256).max);
    }

    function _sessionSig(uint256 pk, uint256 agentId, uint256 cumulative, uint64 deadline)
        internal
        view
        returns (bytes memory)
    {
        bytes32 d = hl.sessionDrawDigest(agentId, merchant, cumulative, deadline);
        bytes32 eth = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", d));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, eth);
        return abi.encodePacked(r, s, v);
    }

    function _sessionDraw(uint256 pk, uint256 agentId, uint256 cumulative) internal {
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(pk, agentId, cumulative, deadline);
        vm.prank(merchant);
        hl.drawWithSession(agentId, cumulative, deadline, sig);
    }

    function _pqDraw(uint256 agentId, bytes32 seed, uint256 keyIdx, uint256 cumulative) internal {
        (,,,,,,, uint64 nonce,) = hl.agents(agentId);
        bytes32 next = LamportSigner.commitment(seed, keyIdx + 1);
        bytes32 d = hl.pqDrawDigest(agentId, merchant, cumulative, nonce, next);
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seed, keyIdx, d);
        hl.drawPQ(agentId, merchant, cumulative, next, r, o);
    }

    function _tripCanary() internal {
        vm.prank(canaryEOA);
        usd.transfer(address(0xdead), 10 * U); // "quantum attacker" sweeps the bait
        canary.trip();
    }

    // ───────── credit limits & posture ─────────

    function test_limitsByPosture() public view {
        assertEq(hl.creditLimit(agentA), 200 * U); // PQ_ONLY 2x
        assertEq(hl.creditLimit(agentB), 25 * U); // ECDSA 0.25x
        assertEq(hl.creditLimit(agentC), 100 * U); // HYBRID 1x
    }

    function test_reputationGrowsLimit() public {
        _sessionDraw(sessionPkB, agentB, 10 * U);
        vm.prank(ownerB);
        hl.repay(agentB, merchant, 10 * U);
        // 1 on-time repayment, score 100 → base = 100 * 120% = 120 → ECDSA 0.25x = 30
        assertEq(hl.creditLimit(agentB), 30 * U);
    }

    function test_spamFeedbackIgnored() public {
        // anyone can post feedback to the registry, but Hashline only reads its own
        vm.prank(makeAddr("spammer"));
        repReg.giveFeedback(agentB, 100, hl.TAG(), "repaid", "", 0, "");
        assertEq(hl.creditLimit(agentB), 25 * U);
    }

    // ───────── session draws ─────────

    function test_sessionDrawAndRepay() public {
        _sessionDraw(sessionPkB, agentB, 5 * U);
        _sessionDraw(sessionPkB, agentB, 12 * U); // cumulative voucher → +7
        (, uint256 owed,,) = hl.tabs(agentB, merchant);
        assertEq(owed, 12 * U);

        uint256 before = usd.balanceOf(merchant);
        vm.prank(ownerB);
        hl.repay(agentB, merchant, 12 * U);
        assertEq(usd.balanceOf(merchant) - before, 12 * U);
        (uint64 count, uint8 avg) = repReg.getSummary(agentB, _hl(), hl.TAG(), bytes32(0));
        assertEq(count, 1);
        assertEq(avg, 100);
    }

    function test_voucherReplayRejected() public {
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 5 * U, deadline);
        vm.startPrank(merchant);
        hl.drawWithSession(agentB, 5 * U, deadline, sig);
        vm.expectRevert(Hashline.NothingToDraw.selector);
        hl.drawWithSession(agentB, 5 * U, deadline, sig);
        vm.stopPrank();
    }

    function test_voucherForOtherMerchantRejected() public {
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 5 * U, deadline);
        address thief = makeAddr("thief");
        vm.prank(thief);
        uint256 tid = idReg.register("x");
        vm.startPrank(thief);
        hl.registerMerchant(tid);
        vm.expectRevert(Hashline.BadSignature.selector); // digest binds msg.sender as merchant
        hl.drawWithSession(agentB, 5 * U, deadline, sig);
        vm.stopPrank();
    }

    function test_perDrawCap() public {
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        // raise B's credit so only the per-draw cap binds
        bytes memory sig = _sessionSig(sessionPkC, agentC, 21 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.OverPerDrawCap.selector);
        hl.drawWithSession(agentC, 21 * U, deadline, sig);
    }

    function test_creditLimitEnforced() public {
        _sessionDraw(sessionPkB, agentB, 20 * U);
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 26 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.OverCreditLimit.selector);
        hl.drawWithSession(agentB, 26 * U, deadline, sig);
    }

    function test_revokeKillsSession() public {
        vm.prank(ownerB);
        hl.revokeSession(agentB);
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 1 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.SessionInvalid.selector);
        hl.drawWithSession(agentB, 1 * U, deadline, sig);
    }

    function test_sessionExpiry() public {
        vm.warp(block.timestamp + 8 days);
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 1 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.SessionInvalid.selector);
        hl.drawWithSession(agentB, 1 * U, deadline, sig);
    }

    function test_pqOnlyCannotUseSession() public {
        vm.prank(ownerA);
        hl.setSessionKey(agentA, vm.addr(0xA11), uint64(block.timestamp + 1 days), uint128(10 * U));
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(0xA11, agentA, 1 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.WrongPosture.selector);
        hl.drawWithSession(agentA, 1 * U, deadline, sig);
    }

    // ───────── PQ draws & key rotation ─────────

    function test_pqDrawRotatesKey() public {
        _pqDraw(agentA, seedA, 0, 50 * U);
        (,,,,, , bytes32 c, uint64 nonce,) = hl.agents(agentA);
        assertEq(c, LamportSigner.commitment(seedA, 1));
        assertEq(nonce, 1);
        _pqDraw(agentA, seedA, 1, 80 * U);
        (, uint256 owed,,) = hl.tabs(agentA, merchant);
        assertEq(owed, 80 * U);
    }

    function test_pqKeyReuseRejected() public {
        _pqDraw(agentA, seedA, 0, 50 * U);
        // try to sign again with the spent key 0
        bytes32 next = LamportSigner.commitment(seedA, 5);
        bytes32 d = hl.pqDrawDigest(agentA, merchant, 60 * U, 1, next);
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seedA, 0, d);
        vm.expectRevert(Hashline.BadSignature.selector);
        hl.drawPQ(agentA, merchant, 60 * U, next, r, o);
    }

    function test_pqSigCannotBeRedirected() public {
        bytes32 next = LamportSigner.commitment(seedA, 1);
        bytes32 d = hl.pqDrawDigest(agentA, merchant, 50 * U, 0, next);
        (bytes32[256] memory r, bytes32[256] memory o) = LamportSigner.sign(seedA, 0, d);
        address thief = makeAddr("thief");
        vm.prank(thief);
        uint256 tid = idReg.register("x");
        vm.prank(thief);
        hl.registerMerchant(tid);
        vm.expectRevert(Hashline.BadSignature.selector);
        hl.drawPQ(agentA, thief, 50 * U, next, r, o);
    }

    function test_ecdsaAgentCannotDrawPQ() public {
        bytes32[256] memory r;
        bytes32[256] memory o;
        vm.expectRevert(Hashline.WrongPosture.selector);
        hl.drawPQ(agentB, merchant, 1, keccak256("n"), r, o);
    }

    function test_enrollPQIsOneShot() public {
        vm.prank(ownerA);
        vm.expectRevert(Hashline.AlreadyEnrolled.selector);
        hl.enrollPQ(agentA, keccak256("attacker key"), true);
    }

    // ───────── default ─────────

    function test_defaultFreezesAndSlashes() public {
        _sessionDraw(sessionPkB, agentB, 10 * U);
        vm.expectRevert(Hashline.NotOverdue.selector);
        hl.markDefault(agentB, merchant);

        vm.warp(block.timestamp + TERM + GRACE + 1);
        hl.markDefault(agentB, merchant);
        assertEq(hl.creditLimit(agentB), 0);

        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 11 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.AgentDefaulted.selector);
        hl.drawWithSession(agentB, 11 * U, deadline, sig);

        // cure: repay everything → unfrozen, but reputation remembers the 0
        vm.prank(ownerB);
        hl.repay(agentB, merchant, 10 * U);
        (uint64 count, uint8 avg) = repReg.getSummary(agentB, _hl(), hl.TAG(), bytes32(0));
        assertEq(count, 1);
        assertEq(avg, 0);
        assertEq(hl.creditLimit(agentB), 0); // avg 0 → base 0
    }

    function test_lateRepayScores60() public {
        _sessionDraw(sessionPkB, agentB, 10 * U);
        vm.warp(block.timestamp + TERM + 1); // late, but within grace
        vm.prank(ownerB);
        hl.repay(agentB, merchant, 10 * U);
        (, uint8 avg) = repReg.getSummary(agentB, _hl(), hl.TAG(), bytes32(0));
        assertEq(avg, 60);
    }

    // ───────── Q-Day ─────────

    function test_canaryCannotTripWhileAlive() public {
        vm.expectRevert(bytes("QuantumCanary: canary alive"));
        canary.trip();
    }

    function test_qDayMode() public {
        _tripCanary();
        assertTrue(hl.qDay());

        // ECDSA agent: frozen, limit 0
        assertEq(hl.creditLimit(agentB), 0);
        uint64 deadline = uint64(block.timestamp + 5 minutes);
        bytes memory sig = _sessionSig(sessionPkB, agentB, 1 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.QDayMode.selector);
        hl.drawWithSession(agentB, 1 * U, deadline, sig);

        // Hybrid agent: session path closed, PQ path still works
        sig = _sessionSig(sessionPkC, agentC, 1 * U, deadline);
        vm.prank(merchant);
        vm.expectRevert(Hashline.QDayMode.selector);
        hl.drawWithSession(agentC, 1 * U, deadline, sig);
        _pqDraw(agentC, seedC, 0, 5 * U);

        // PQ-only agent: business as usual
        _pqDraw(agentA, seedA, 0, 50 * U);

        // ECDSA owner keys can no longer rebind keys
        vm.prank(ownerB);
        vm.expectRevert(Hashline.QDayMode.selector);
        hl.setSessionKey(agentB, address(1), uint64(block.timestamp + 1 days), 1);
    }

    function test_ecdsaDebtStillRepayableInQDay() public {
        _sessionDraw(sessionPkB, agentB, 10 * U);
        _tripCanary();
        vm.prank(ownerB);
        hl.repay(agentB, merchant, 10 * U);
        (, uint256 owed,,) = hl.tabs(agentB, merchant);
        assertEq(owed, 0);
    }

    function _hl() internal view returns (address[] memory a) {
        a = new address[](1);
        a[0] = address(hl);
    }
}
