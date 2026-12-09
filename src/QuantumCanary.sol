// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Balance {
    function balanceOf(address) external view returns (uint256);
}

/// @title Quantum Canary
/// @notice An on-chain tripwire for "Q-Day" — the moment ECDSA becomes forgeable.
///
/// Setup: generate an ECDSA key, send one tx from it (so its public key is on-chain),
/// fund it with `bait` tUSD8, then DESTROY the private key and call `arm()`.
/// Nobody can move that bait without solving the discrete log for a public key that
/// is sitting in plain sight. If the bait ever leaves, ECDSA is broken: anyone may
/// call `trip()`, and every protocol that reads this canary flips into Q-Day mode.
///
/// (Demo note: for the live demo we keep the key and sweep it on stage to simulate Q-Day.)
contract QuantumCanary {
    IERC20Balance public immutable token;
    address public immutable canary;
    uint256 public immutable bait;

    bool public armed;
    bool public tripped;
    uint64 public trippedAt;

    event Armed(address indexed canary, uint256 bait);
    event Tripped(address indexed by, uint256 remainingBalance, uint64 at);

    constructor(IERC20Balance token_, address canary_, uint256 bait_) {
        require(bait_ > 0, "QuantumCanary: zero bait");
        token = token_;
        canary = canary_;
        bait = bait_;
    }

    function arm() external {
        require(!armed, "QuantumCanary: already armed");
        require(token.balanceOf(canary) >= bait, "QuantumCanary: bait not funded");
        armed = true;
        emit Armed(canary, bait);
    }

    /// @notice Anyone can trip the canary once the bait has been moved.
    function trip() external {
        require(armed, "QuantumCanary: not armed");
        require(!tripped, "QuantumCanary: already tripped");
        uint256 bal = token.balanceOf(canary);
        require(bal < bait, "QuantumCanary: canary alive");
        tripped = true;
        trippedAt = uint64(block.timestamp);
        emit Tripped(msg.sender, bal, trippedAt);
    }

    function alive() external view returns (bool) {
        return armed && !tripped && token.balanceOf(canary) >= bait;
    }
}
