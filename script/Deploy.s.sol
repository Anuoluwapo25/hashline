// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {Hashline, IIdentityRegistry, IReputationRegistry, IQuantumCanary} from "../src/Hashline.sol";
import {QuantumCanary, IERC20Balance} from "../src/QuantumCanary.sol";
import {IdentityRegistry} from "../src/erc8004/IdentityRegistry.sol";
import {ReputationRegistry, IIdentityOwner} from "../src/erc8004/ReputationRegistry.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

interface IDecimals {
    function decimals() external view returns (uint8);
}

/// Env:
///   PRIVATE_KEY            deployer
///   CANARY_ADDRESS         EOA holding the canary bait
///   TUSD8_ADDRESS          (optional) real tUSD8; a MockUSD8 is deployed if unset
///   IDENTITY_REGISTRY      (optional) existing ERC-8004 identity registry
///   REPUTATION_REGISTRY    (optional) existing ERC-8004 reputation registry
///   STARTER_LIMIT_UNITS    (optional, default 100) whole tUSD8
///   CANARY_BAIT_UNITS      (optional, default 10) whole tUSD8
///   TAB_TERM_SECONDS       (optional, default 300 — short for demos)
///   TAB_GRACE_SECONDS      (optional, default 60)
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address canaryEOA = vm.envAddress("CANARY_ADDRESS");
        address token = vm.envOr("TUSD8_ADDRESS", address(0));
        address identity = vm.envOr("IDENTITY_REGISTRY", address(0));
        address reputation = vm.envOr("REPUTATION_REGISTRY", address(0));
        uint256 starterUnits = vm.envOr("STARTER_LIMIT_UNITS", uint256(100));
        uint256 baitUnits = vm.envOr("CANARY_BAIT_UNITS", uint256(10));
        uint64 term = uint64(vm.envOr("TAB_TERM_SECONDS", uint256(300)));
        uint64 grace = uint64(vm.envOr("TAB_GRACE_SECONDS", uint256(60)));

        vm.startBroadcast(pk);

        bool mockToken = token == address(0);
        if (mockToken) token = address(new MockUSD8());
        if (identity == address(0)) identity = address(new IdentityRegistry());
        if (reputation == address(0)) reputation = address(new ReputationRegistry(IIdentityOwner(identity)));

        uint256 unit = 10 ** IDecimals(token).decimals();
        QuantumCanary canary = new QuantumCanary(IERC20Balance(token), canaryEOA, baitUnits * unit);
        Hashline hl = new Hashline(
            token,
            IIdentityRegistry(identity),
            IReputationRegistry(reputation),
            IQuantumCanary(address(canary)),
            starterUnits * unit,
            term,
            grace
        );

        vm.stopBroadcast();

        string memory k = "deploy";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "startBlock", block.number);
        vm.serializeBool(k, "mockToken", mockToken);
        vm.serializeAddress(k, "token", token);
        vm.serializeAddress(k, "identityRegistry", identity);
        vm.serializeAddress(k, "reputationRegistry", reputation);
        vm.serializeAddress(k, "canary", address(canary));
        string memory json = vm.serializeAddress(k, "hashline", address(hl));
        vm.writeJson(json, string.concat("./deployments/", vm.toString(block.chainid), ".json"));

        console2.log("tUSD8              ", token);
        console2.log("IdentityRegistry   ", identity);
        console2.log("ReputationRegistry ", reputation);
        console2.log("QuantumCanary      ", address(canary));
        console2.log("Hashline           ", address(hl));
    }
}
