// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test helper mirroring the TypeScript signer in agent/src/lamport.ts:
///         sk[i][b] = keccak256(abi.encode(seed, keyIndex, i, b)).
library LamportSigner {
    function sk(bytes32 seed, uint256 keyIndex, uint256 i, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encode(seed, keyIndex, i, b));
    }

    function commitment(bytes32 seed, uint256 keyIndex) internal pure returns (bytes32) {
        bytes32[512] memory pk;
        for (uint256 i = 0; i < 256; ++i) {
            pk[2 * i] = keccak256(abi.encodePacked(sk(seed, keyIndex, i, 0)));
            pk[2 * i + 1] = keccak256(abi.encodePacked(sk(seed, keyIndex, i, 1)));
        }
        return keccak256(abi.encodePacked(pk));
    }

    function sign(bytes32 seed, uint256 keyIndex, bytes32 digest)
        internal
        pure
        returns (bytes32[256] memory reveals, bytes32[256] memory others)
    {
        uint256 d = uint256(digest);
        for (uint256 i = 0; i < 256; ++i) {
            uint256 bit = (d >> (255 - i)) & 1;
            reveals[i] = sk(seed, keyIndex, i, bit);
            others[i] = keccak256(abi.encodePacked(sk(seed, keyIndex, i, 1 - bit)));
        }
    }
}
