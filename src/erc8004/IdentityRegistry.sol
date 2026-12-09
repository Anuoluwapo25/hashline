// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Minimal ERC-8004 Identity Registry
/// @notice Subset of the ERC-8004 identity surface Hashline depends on
///         (register / ownerOf / tokenURI). If QDay ships a canonical ERC-8004
///         registry, point Hashline at it instead — only `ownerOf` is required.
contract IdentityRegistry {
    uint256 public nextAgentId = 1;
    mapping(uint256 => address) private _owners;
    mapping(uint256 => string) private _uris;

    event Registered(uint256 indexed agentId, string tokenURI, address indexed owner);
    event Transfer(address indexed from, address indexed to, uint256 indexed agentId);

    function register(string calldata tokenURI_) external returns (uint256 agentId) {
        agentId = nextAgentId++;
        _owners[agentId] = msg.sender;
        _uris[agentId] = tokenURI_;
        emit Transfer(address(0), msg.sender, agentId);
        emit Registered(agentId, tokenURI_, msg.sender);
    }

    function ownerOf(uint256 agentId) external view returns (address owner) {
        owner = _owners[agentId];
        require(owner != address(0), "IdentityRegistry: unknown agent");
    }

    function tokenURI(uint256 agentId) external view returns (string memory) {
        require(_owners[agentId] != address(0), "IdentityRegistry: unknown agent");
        return _uris[agentId];
    }

    function transferFrom(address from, address to, uint256 agentId) external {
        require(_owners[agentId] == from && msg.sender == from, "IdentityRegistry: not owner");
        require(to != address(0), "IdentityRegistry: zero address");
        _owners[agentId] = to;
        emit Transfer(from, to, agentId);
    }
}
