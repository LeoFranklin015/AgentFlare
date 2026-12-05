// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentflareRegistrar} from "../src/AgentflareRegistrar.sol";
import {IPermissionedRegistry, IPermissionedResolver, IVerifiableFactory} from "../src/IENSv2.sol";

interface IExtendedResolver { function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory); }
interface ITextResolver { function text(bytes32 node, string calldata key) external view returns (string memory); }

interface IEAC { function grantRootRoles(uint256 roleBitmap, address account) external returns (bool); function hasRootRoles(uint256, address) external view returns (bool); }

/// @dev Runs on a Sepolia fork against the live ENSv2 deployment and the real agentflare.eth UserRegistry.
contract AgentflareRegistrarTest is Test {
    AgentflareRegistrar reg;
    IPermissionedRegistry registry;
    address owner;
    uint256 keyPk = 0xA11CE;
    address agentKey;
    address guardian = address(0x9A4D);
    address sponsor = address(0x5905);

    function setUp() public {
        vm.createSelectFork(vm.envString("SEPOLIA_RPC_URL"));
        registry = IPermissionedRegistry(vm.envAddress("PARENT_REGISTRY"));
        owner = vm.envAddress("PARENT_OWNER");
        agentKey = vm.addr(keyPk);
        reg = new AgentflareRegistrar(registry, IVerifiableFactory(vm.envAddress("FACTORY")), vm.envAddress("RESOLVER_IMPL"), hex"0a6167656e74666c6172650365746800", 90 days, 3, sponsor);
        vm.prank(owner);
        IEAC(address(registry)).grantRootRoles((1 << 0) | (1 << 16), address(reg));
    }

    function _params(string memory label, uint64 lease) internal view returns (AgentflareRegistrar.CreateParams memory p) {
        bytes32 node = reg.namehash(reg.dnsName(label));
        uint256 exp = block.timestamp + 30 days;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keyPk, reg.consentDigest(node, agentKey, exp));
        string[] memory k = new string[](2);
        string[] memory val = new string[](2);
        (k[0], val[0], k[1], val[1]) = ("agent-context", "test agent", "email", "t@x.y");
        p = AgentflareRegistrar.CreateParams(label, agentKey, k, val, lease, exp, abi.encodePacked(r, s, v));
    }

    function test_createAgent_oneTx() public {
        string memory label = string.concat("t", vm.toString(block.timestamp));
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        vm.expectEmit(true, true, false, false, address(reg));
        emit AgentflareRegistrar.AgentCreated(label, owner, agentKey, address(0), 0);
        vm.prank(owner);
        address resolver = reg.createAgent(p);
        assertEq(registry.getResolver(label), resolver);
        assertEq(registry.findOwner(label), owner);
        (,,, uint64 expiry, bool live) = reg.status(label);
        assertTrue(live);
        assertEq(expiry, block.timestamp + 7 days);
        assertEq(_text(resolver, label, "agent-status"), "active");
        assertEq(_text(resolver, label, "email"), "t@x.y");
        assertTrue(IEAC(resolver).hasRootRoles(1 << 4, owner));
        assertFalse(IEAC(resolver).hasRootRoles(1 << 4, address(reg)));
    }

    function _text(address resolver, string memory label, string memory key) internal view returns (string memory) {
        bytes memory dns = reg.dnsName(label);
        bytes memory v = IExtendedResolver(resolver).resolve(dns, abi.encodeCall(ITextResolver.text, (reg.namehash(dns), key)));
        return abi.decode(v, (string));
    }

    function test_guardianBrakeOnly() public {
        string memory label = "gtest";
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        vm.startPrank(owner);
        reg.createAgent(p);
        reg.setGuardian(label, guardian, true);
        vm.stopPrank();
        vm.expectEmit(true, false, false, true, address(reg));
        emit AgentflareRegistrar.AgentSwitched(label, false, guardian);
        vm.prank(guardian);
        reg.switchOff(label);
        (,,,, bool live) = reg.status(label);
        assertFalse(live);
        vm.prank(guardian);
        vm.expectRevert(AgentflareRegistrar.NotOwner.selector);
        reg.switchOn(label);
        vm.prank(owner);
        reg.switchOn(label);
        (,,,, live) = reg.status(label);
        assertTrue(live);
        vm.expectRevert(AgentflareRegistrar.NotGuardian.selector);
        vm.prank(address(0xBAD));
        reg.switchOff(label);
    }

    function test_leaseLapses_andRenewCapped() public {
        string memory label = "ltest";
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        vm.prank(owner);
        reg.createAgent(p);
        vm.expectRevert(AgentflareRegistrar.BadLease.selector);
        vm.prank(owner);
        reg.renew(label, 90 days);
        vm.prank(owner);
        reg.renew(label, 30 days);
        (,,, uint64 expiry,) = reg.status(label);
        assertEq(expiry, block.timestamp + 37 days);
        vm.warp(block.timestamp + 38 days);
        (,,,, bool live) = reg.status(label);
        assertFalse(live);
        assertEq(registry.getResolver(label), address(0));
    }

    function test_rejectsBadConsent() public {
        AgentflareRegistrar.CreateParams memory p = _params("ctest", 7 days);
        p.agentKey = address(0xD00D);
        vm.expectRevert(AgentflareRegistrar.BadConsent.selector);
        vm.prank(owner);
        reg.createAgent(p);
    }

    function test_rejectsLongLease() public {
        AgentflareRegistrar.CreateParams memory p = _params("xtest", 91 days);
        vm.expectRevert(AgentflareRegistrar.BadLease.selector);
        vm.prank(owner);
        reg.createAgent(p);
    }

    function test_createAgentFor_sponsorOnly() public {
        string memory label = string.concat("s", vm.toString(block.timestamp));
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        vm.expectRevert(AgentflareRegistrar.NotSponsor.selector);
        vm.prank(owner);
        reg.createAgentFor(owner, p);
        address user = address(0xBEEF);
        vm.prank(sponsor);
        address resolver = reg.createAgentFor(user, p);
        (address o, address r,,, bool live) = reg.status(label);
        assertEq(o, user);
        assertEq(r, resolver);
        assertTrue(live);
        assertEq(reg.agentCount(user), 1);
        assertEq(reg.agentCount(sponsor), 0);
        assertEq(registry.findOwner(label), user);
        assertTrue(IEAC(resolver).hasRootRoles(1 << 4, user));
        assertFalse(IEAC(resolver).hasRootRoles(1 << 4, sponsor));
        vm.expectRevert(AgentflareRegistrar.NotOwner.selector);
        vm.prank(sponsor);
        reg.switchOn(label);
        vm.prank(user);
        reg.switchOff(label);
        (,,,, live) = reg.status(label);
        assertFalse(live);
    }
}
