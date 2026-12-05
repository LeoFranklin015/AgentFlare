// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ENSProxyChecker} from "../src/ENSProxyChecker.sol";

/// @dev Runs on a Sepolia fork against live ENSv2 proxies.
contract ENSProxyCheckerTest is Test {
    ENSProxyChecker checker;
    address constant PROXY_IMPL = 0xC41576B4B809B99CF0fF2e5B41b4F147cd9b6BDd;
    address constant RESOLVER = 0x068eb1bBf37E65e373C342e0082E2edFB2fe8F63;
    address constant USER_REGISTRY = 0x4bc6e60Eb135bE8A29009c7990136916fd3cc931;
    address constant REGISTRAR = 0x0a6f329DE4221195b1f640E9b6C006e93FC5FaB6;
    address constant PERMISSION_MANAGER = 0xf1b40E3D5701C04d86F7828f0EB367B9C90901D8;

    function setUp() public {
        vm.createSelectFork(vm.envString("SEPOLIA_RPC_URL"));
        checker = new ENSProxyChecker(PROXY_IMPL);
    }

    function _can(address target, uint256 value) internal view returns (bool) {
        return checker.canExecute(bytes32(0), address(1), address(2), target, value, "");
    }

    function test_allowsResolverAndRegistryProxies() public view {
        assertTrue(_can(RESOLVER, 0));
        assertTrue(_can(USER_REGISTRY, 0));
    }

    function test_rejectsValue() public view {
        assertFalse(_can(RESOLVER, 1));
    }

    function test_rejectsOtherContractsAndEOAs() public view {
        assertFalse(_can(REGISTRAR, 0));
        assertFalse(_can(PERMISSION_MANAGER, 0));
        assertFalse(_can(PROXY_IMPL, 0));
        assertFalse(_can(address(0xBEEF), 0));
    }

    function test_rejectsCloneOfAnotherImplementation() public {
        address fake = address(0xFA4E);
        vm.etch(fake, abi.encodePacked(hex"363d3d373d3d3d363d73", address(0xDEAD), hex"5af43d82803e903d91602b57fd5bf3", bytes32(0)));
        assertFalse(_can(fake, 0));
        vm.etch(fake, abi.encodePacked(hex"363d3d373d3d3d363d73", PROXY_IMPL, hex"5af43d82803e903d91602b57fd5bf3", bytes32(0)));
        assertTrue(_can(fake, 0));
    }
}
