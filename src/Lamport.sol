// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Lamport one-time signatures over keccak256
/// @notice Post-quantum signature check that needs nothing but a hash function.
///         Security rests on keccak256 preimage resistance, which Grover's
///         algorithm only weakens to ~128 bits — still safe against quantum attackers.
///
/// Key layout (off-chain):
///   sk[i][b]  = 32 random bytes, for i in 0..255, b in {0,1}
///   pk[i][b]  = keccak256(sk[i][b])
///   commitment = keccak256(pk[0][0] ‖ pk[0][1] ‖ pk[1][0] ‖ ... ‖ pk[255][1])   (16 KiB preimage)
///
/// Signature over a 256-bit digest d:
///   reveals[i] = sk[i][bit_i(d)]          (the secret for the bit that was signed)
///   others[i]  = pk[i][1 - bit_i(d)]      (the public half that stays hidden)
///
/// Only the 32-byte commitment ever lives on-chain, so the full public key is
/// exposed exactly once — at the moment it is used — and is then rotated away.
library Lamport {
    /// @dev bit i is read MSB-first: bit 0 is the most significant bit of the digest.
    function verify(
        bytes32 commitment,
        bytes32 digest,
        bytes32[256] calldata reveals,
        bytes32[256] calldata others
    ) internal pure returns (bool) {
        bytes32[512] memory pk;
        uint256 d = uint256(digest);
        for (uint256 i = 0; i < 256; ++i) {
            bytes32 h = keccak256(abi.encodePacked(reveals[i]));
            if ((d >> (255 - i)) & 1 == 0) {
                pk[2 * i] = h;
                pk[2 * i + 1] = others[i];
            } else {
                pk[2 * i] = others[i];
                pk[2 * i + 1] = h;
            }
        }
        return keccak256(abi.encodePacked(pk)) == commitment;
    }
}
