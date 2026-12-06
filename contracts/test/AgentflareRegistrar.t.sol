// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentflareRegistrar} from "../src/AgentflareRegistrar.sol";
import {IPermissionedRegistry, IPermissionedResolver, IVerifiableFactory} from "../src/IENSv2.sol";

interface IExtendedResolver { function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory); }
interface ITextResolver { function text(bytes32 node, string calldata key) external view returns (string memory); }

interface IEAC { function grantRootRoles(uint256 roleBitmap, address account) external returns (bool); function hasRootRoles(uint256, address) external view returns (bool); }
interface IReg {
    function roles(uint256 anyId, address account) external view returns (uint256);
    function getSubregistry(string calldata label) external view returns (address);
    function getParent() external view returns (address, string memory);
    function register(string calldata label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) external returns (uint256);
    function unregister(uint256 anyId) external;
    function findOwner(string calldata label) external view returns (address);
    function getResolver(string calldata label) external view returns (address);
}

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
        reg = new AgentflareRegistrar(registry, IVerifiableFactory(vm.envAddress("FACTORY")), vm.envAddress("RESOLVER_IMPL"), vm.envAddress("REGISTRY_IMPL"), hex"0a6167656e74666c6172650365746800", 90 days, 3, sponsor);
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

    function test_rolesAreTight_andAppsAreSubnames() public {
        string memory label = string.concat("r", vm.toString(block.timestamp));
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        vm.prank(owner);
        address resolver = reg.createAgent(p);
        uint256 id = uint256(keccak256(bytes(label)));
        assertEq(IReg(address(registry)).roles(id, owner), 1 << 12, "owner holds only unregister on the agent name");
        assertEq(IReg(address(registry)).roles(id, address(reg)), 0);
        IReg apps = IReg(registry.getSubregistry(label));
        assertTrue(address(apps) != address(0), "agent has its own registry");
        (address parent, string memory childLabel) = apps.getParent();
        assertEq(parent, address(registry));
        assertEq(childLabel, label);
        uint256 appRoles = ((1 << 0) | (1 << 12) | (1 << 16)) * ((1 << 128) + 1);
        assertEq(apps.roles(0, owner), appRoles);
        assertEq(apps.roles(0, address(reg)), 0, "registrar keeps nothing on the app registry");
        assertEq(apps.roles(0, agentKey), 0);
        assertEq(IReg(resolver).roles(0, address(reg)), (1 << 4) << 128, "registrar keeps only set-text admin on the resolver");
        assertEq(IReg(resolver).roles(reg.STATUS_RESOURCE(), agentKey), 1 << 4);

        vm.expectRevert();
        vm.prank(agentKey);
        apps.register("rogue", agentKey, address(0), resolver, 0, uint64(block.timestamp + 1 days));
        vm.prank(owner);
        apps.register("chatgpt", owner, address(0), resolver, 0, uint64(block.timestamp + 7 days));
        assertEq(apps.findOwner("chatgpt"), owner);
        assertEq(apps.getResolver("chatgpt"), resolver);
        vm.prank(owner);
        apps.unregister(uint256(keccak256("chatgpt")));
        assertEq(apps.findOwner("chatgpt"), address(0));

        vm.prank(owner);
        IReg(address(registry)).unregister(id);
        assertEq(registry.findOwner(label), address(0), "owner can delete the agent for good");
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

    uint256 userPk = uint256(keccak256("agentflare-test-user"));
    uint256 dl;

    function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _act(uint256 pk, string memory action, string memory label, address g, bool en, uint64 ext, uint256 nonce)
        internal
        view
        returns (bytes memory)
    {
        return _sign(pk, reg.actionDigest(action, label, g, en, ext, nonce, dl));
    }

    function _live(string memory label) internal view returns (bool live) {
        (,,,, live) = reg.status(label);
    }

    function _createBySig(address user, string memory label) internal {
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        bytes memory sig = _sign(userPk, reg.createDigest(p, reg.nonces(user), dl));
        vm.prank(address(0xF00));
        reg.createAgentBySig(user, p, dl, sig);
    }

    function test_bySig_relayedOwnerActions() public {
        dl = block.timestamp + 600;
        address user = vm.addr(userPk);
        string memory label = string.concat("b", vm.toString(block.timestamp));
        _createBySig(user, label);
        (address o,,,,) = reg.status(label);
        assertEq(o, user);
        assertTrue(_live(label));
        assertEq(reg.nonces(user), 1);
        reg.switchOffBySig(user, label, dl, _act(userPk, "switchOff", label, address(0), false, 0, 1));
        assertFalse(_live(label));
        reg.switchOnBySig(user, label, dl, _act(userPk, "switchOn", label, address(0), false, 0, 2));
        assertTrue(_live(label));
        vm.expectEmit(false, false, false, true, address(reg));
        emit AgentflareRegistrar.LeaseRenewed(label, uint64(block.timestamp + 37 days));
        reg.renewBySig(user, label, 30 days, dl, _act(userPk, "renew", label, address(0), false, 30 days, 3));
        reg.setGuardianBySig(user, label, guardian, true, dl, _act(userPk, "setGuardian", label, guardian, true, 0, 4));
        assertTrue(reg.isGuardian(uint256(keccak256(bytes(label))), guardian));
    }

    function test_bySig_rejectsReplay() public {
        dl = block.timestamp + 600;
        address user = vm.addr(userPk);
        string memory label = string.concat("r", vm.toString(block.timestamp));
        AgentflareRegistrar.CreateParams memory p = _params(label, 7 days);
        bytes memory sig = _sign(userPk, reg.createDigest(p, 0, dl));
        reg.createAgentBySig(user, p, dl, sig);
        vm.expectRevert(AgentflareRegistrar.BadSignature.selector);
        reg.createAgentBySig(user, p, dl, sig);
    }

    function test_bySig_rejectsWrongSignerAndTamperedParams() public {
        dl = block.timestamp + 600;
        address user = vm.addr(userPk);
        AgentflareRegistrar.CreateParams memory p = _params("wtest", 7 days);
        bytes memory bad = _sign(0xBAD, reg.createDigest(p, 0, dl));
        vm.expectRevert(AgentflareRegistrar.BadSignature.selector);
        reg.createAgentBySig(user, p, dl, bad);
        bytes memory sig = _sign(userPk, reg.createDigest(p, 0, dl));
        p.values[0] = "tampered";
        vm.expectRevert(AgentflareRegistrar.BadSignature.selector);
        reg.createAgentBySig(user, p, dl, sig);
    }

    function test_bySig_rejectsSwappedActionAndExpiry() public {
        dl = block.timestamp + 600;
        address user = vm.addr(userPk);
        string memory label = string.concat("x", vm.toString(block.timestamp));
        _createBySig(user, label);
        bytes memory offSig = _act(userPk, "switchOff", label, address(0), false, 0, 1);
        vm.expectRevert(AgentflareRegistrar.BadSignature.selector);
        reg.switchOnBySig(user, label, dl, offSig);
        vm.warp(dl + 1);
        vm.expectRevert(AgentflareRegistrar.SignatureExpired.selector);
        reg.switchOffBySig(user, label, dl, offSig);
    }

    function test_bySig_erc1271Account() public {
        dl = block.timestamp + 600;
        MockAccount acct = new MockAccount(vm.addr(userPk));
        string memory label = string.concat("m", vm.toString(block.timestamp));
        _createBySig(address(acct), label);
        (address o,,,,) = reg.status(label);
        assertEq(o, address(acct));
        bytes memory bad = _act(0xBAD, "switchOff", label, address(0), false, 0, 1);
        vm.expectRevert(AgentflareRegistrar.BadSignature.selector);
        reg.switchOffBySig(address(acct), label, dl, bad);
        reg.switchOffBySig(address(acct), label, dl, _act(userPk, "switchOff", label, address(0), false, 0, 1));
        assertFalse(_live(label));
    }
}

/// @dev Minimal ERC-1271 account that accepts its signer's ECDSA signature over the digest.
contract MockAccount {
    address immutable SIGNER;

    constructor(address signer) {
        SIGNER = signer;
    }

    function isValidSignature(bytes32 digest, bytes calldata sig) external view returns (bytes4) {
        (bytes32 r, bytes32 s, uint8 v) = (bytes32(sig[0:32]), bytes32(sig[32:64]), uint8(sig[64]));
        return ecrecover(digest, v, r, s) == SIGNER ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }
}
