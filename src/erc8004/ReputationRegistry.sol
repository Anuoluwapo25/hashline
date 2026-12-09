// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IIdentityOwner {
    function ownerOf(uint256 agentId) external view returns (address);
}

/// @title Minimal ERC-8004 Reputation Registry
/// @notice Implements giveFeedback / getSummary with ERC-8004 v1 signatures.
///         Known gap: `feedbackAuth` (agent pre-authorisation of feedback) is accepted but not enforced.
contract ReputationRegistry {
    struct Feedback {
        uint8 score;
        bytes32 tag1;
        bytes32 tag2;
    }

    IIdentityOwner public immutable identity;
    mapping(uint256 => mapping(address => Feedback[])) private _feedback;

    event NewFeedback(
        uint256 indexed agentId,
        address indexed clientAddress,
        uint8 score,
        bytes32 indexed tag1,
        bytes32 tag2,
        string fileuri,
        bytes32 filehash
    );

    constructor(IIdentityOwner identity_) {
        identity = identity_;
    }

    function giveFeedback(
        uint256 agentId,
        uint8 score,
        bytes32 tag1,
        bytes32 tag2,
        string calldata fileuri,
        bytes32 filehash,
        bytes calldata /* feedbackAuth */
    ) external {
        require(score <= 100, "ReputationRegistry: score > 100");
        require(identity.ownerOf(agentId) != msg.sender, "ReputationRegistry: self-feedback");
        _feedback[agentId][msg.sender].push(Feedback(score, tag1, tag2));
        emit NewFeedback(agentId, msg.sender, score, tag1, tag2, fileuri, filehash);
    }

    /// @notice Aggregates feedback from the given clients. bytes32(0) tags match anything.
    function getSummary(uint256 agentId, address[] calldata clientAddresses, bytes32 tag1, bytes32 tag2)
        external
        view
        returns (uint64 count, uint8 averageScore)
    {
        uint256 total;
        for (uint256 c = 0; c < clientAddresses.length; ++c) {
            Feedback[] storage list = _feedback[agentId][clientAddresses[c]];
            for (uint256 i = 0; i < list.length; ++i) {
                Feedback storage f = list[i];
                if (tag1 != bytes32(0) && f.tag1 != tag1) continue;
                if (tag2 != bytes32(0) && f.tag2 != tag2) continue;
                total += f.score;
                ++count;
            }
        }
        averageScore = count == 0 ? 0 : uint8(total / count);
    }
}
