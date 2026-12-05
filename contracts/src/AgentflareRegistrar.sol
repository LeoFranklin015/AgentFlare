// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Grant, IPermissionedRegistry, IPermissionedResolver, IVerifiableFactory} from "./IENSv2.sol";

/// @title AgentflareRegistrar
/// @notice Registration policy for AI agents under one ENSv2 name, written as code.
///         Holds ROLE_REGISTRAR and ROLE_RENEW on the parent's UserRegistry and only ever uses the stock
///         ENSv2 VerifiableFactory, PermissionedResolver and PermissionedRegistry.
/// @dev Mechanics:
///      - One transaction creates an agent: deploys its PermissionedResolver with records, verifies and writes the
///        agent key's ENSIP-28 consent, registers the subname and grants the agent key its liveness role.
///      - Agent names are soulbound: the owner receives no registry roles, so the name cannot be transferred or
///        repointed to another resolver.
///      - The lease is the name's ENSv2 expiry. An expired name stops resolving, so the agent goes dark with no
///        off-chain action (a dead-man's switch). Only the owner renews, never beyond `maxLease` from now.
///      - Guardians appointed by the owner can only pull the brake (revoke the liveness role). Only the owner
///        can switch an agent back on. The registrar keeps only ROLE_SET_TEXT_ADMIN on the agent's resolver.
///      - An optional sponsor may pay gas to create an agent on an owner's behalf. The owner receives exactly what
///        `createAgent` would give it; the sponsor receives no role on the name, its resolver or its lease.
contract AgentflareRegistrar {
    /// @dev Role bits from contracts-v2 RegistryRolesLib / PermissionedResolverLib.
    uint256 internal constant REG_ROLE_REGISTRAR = 1 << 0;
    uint256 internal constant REG_ROLE_RENEW = 1 << 16;
    uint256 internal constant RES_ROLE_SET_TEXT = 1 << 4;
    uint256 internal constant RES_ROLE_SET_TEXT_ADMIN = RES_ROLE_SET_TEXT << 128;
    /// @dev Every resolver role (address, text, contenthash, abi, interface, name, data, link, upgrade) with its
    ///      admin counterpart; handed to the agent owner.
    uint256 internal constant RES_OWNER_ROLES = ((1 << 0) | (1 << 4) | (1 << 8) | (1 << 12) | (1 << 16) | (1 << 20)
        | (1 << 24) | (1 << 28) | (1 << 124)) * ((1 << 128) + 1);
    uint256 internal constant COIN_TYPE_ETH = 60;

    string internal constant STATUS_KEY = "agent-status";
    bytes32 internal constant CONSENT_TYPEHASH =
        keccak256("Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)");
    bytes32 internal constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId)");

    IPermissionedRegistry public immutable REGISTRY;
    IVerifiableFactory public immutable FACTORY;
    address public immutable RESOLVER_IMPL;
    /// @notice DNS-encoded parent name, e.g. agentflare.eth.
    bytes public PARENT_DNS;
    uint64 public immutable MAX_LEASE;
    uint32 public immutable MAX_AGENTS_PER_OWNER;
    /// @notice Account allowed to call `createAgentFor`; zero disables sponsored creation.
    address public immutable SPONSOR;

    struct Agent {
        address owner;
        address resolver;
        address agentKey;
    }

    mapping(uint256 labelId => Agent) public agents;
    mapping(uint256 labelId => mapping(address => bool)) public isGuardian;
    mapping(address owner => uint256) public agentCount;

    event AgentCreated(string label, address indexed owner, address indexed agentKey, address resolver, uint64 expiry);
    event LeaseRenewed(string label, uint64 expiry);
    event GuardianSet(string label, address indexed guardian, bool enabled);
    event AgentSwitched(string label, bool on, address indexed by);

    error NotOwner();
    error NotGuardian();
    error BadLease();
    error TooManyAgents();
    error BadConsent();
    error Taken();
    error Expired();
    error NotSponsor();

    /// @param registry The parent's UserRegistry (stock ENSv2 PermissionedRegistry).
    /// @param factory The ENSv2 VerifiableFactory.
    /// @param resolverImpl The PermissionedResolver implementation.
    /// @param parentDns DNS-encoded parent name.
    /// @param maxLease Longest lease, in seconds, from the time of creation or renewal.
    /// @param maxAgentsPerOwner Cap on live and lapsed agents per owner; 0 for no cap.
    /// @param sponsor Account allowed to create agents on an owner's behalf; zero for none.
    constructor(IPermissionedRegistry registry, IVerifiableFactory factory, address resolverImpl, bytes memory parentDns, uint64 maxLease, uint32 maxAgentsPerOwner, address sponsor) {
        REGISTRY = registry;
        FACTORY = factory;
        RESOLVER_IMPL = resolverImpl;
        PARENT_DNS = parentDns;
        MAX_LEASE = maxLease;
        MAX_AGENTS_PER_OWNER = maxAgentsPerOwner;
        SPONSOR = sponsor;
    }

    /// @notice Parameters for `createAgent`.
    /// @param label The subname label.
    /// @param agentKey The agent's key; never pays gas and only receives ROLE_SET_TEXT on `agent-status`.
    /// @param keys Text record keys (e.g. agent-context, agent-endpoint[mcp], email).
    /// @param values Text record values, parallel to `keys`.
    /// @param lease Lease in seconds; at most `MAX_LEASE`.
    /// @param consentExpiresAt ENSIP-28 proof expiry.
    /// @param consentSig The agent key's ENSIP-28 EIP-712 signature over its own listing.
    struct CreateParams {
        string label;
        address agentKey;
        string[] keys;
        string[] values;
        uint64 lease;
        uint256 consentExpiresAt;
        bytes consentSig;
    }

    /// @notice Creates `label`.<parent> for the caller in one transaction.
    /// @return resolver The agent's new PermissionedResolver.
    function createAgent(CreateParams calldata p) external returns (address resolver) {
        return _create(msg.sender, p);
    }

    /// @notice Creates `label`.<parent> for `owner`, with the sponsor paying gas. Same policy and result as
    ///         `createAgent` called by `owner`.
    /// @param owner The agent owner; receives the name and every owner role on its resolver.
    /// @return resolver The agent's new PermissionedResolver.
    function createAgentFor(address owner, CreateParams calldata p) external returns (address resolver) {
        if (SPONSOR == address(0) || msg.sender != SPONSOR) revert NotSponsor();
        return _create(owner, p);
    }

    function _create(address owner, CreateParams calldata p) private returns (address resolver) {
        if (p.lease == 0 || p.lease > MAX_LEASE) revert BadLease();
        if (MAX_AGENTS_PER_OWNER != 0 && agentCount[owner] >= MAX_AGENTS_PER_OWNER) revert TooManyAgents();
        uint256 id = uint256(keccak256(bytes(p.label)));
        address prev = agents[id].owner;
        if (prev != address(0) && prev != owner && REGISTRY.getExpiry(id) > block.timestamp) revert Taken();
        bytes memory dns = dnsName(p.label);
        _checkConsent(namehash(dns), p);
        resolver = _deployResolver(owner, dns, p);
        uint64 expiry = uint64(block.timestamp) + p.lease;
        REGISTRY.register(p.label, owner, address(0), resolver, 0, expiry);
        if (prev != owner) agentCount[owner]++;
        agents[id] = Agent(owner, resolver, p.agentKey);
        emit AgentCreated(p.label, owner, p.agentKey, resolver, expiry);
    }

    function _checkConsent(bytes32 node, CreateParams calldata p) private view {
        if (p.consentExpiresAt <= block.timestamp || p.consentExpiresAt > block.timestamp + 730 days) revert BadConsent();
        if (recover(consentDigest(node, p.agentKey, p.consentExpiresAt), p.consentSig) != p.agentKey) revert BadConsent();
    }

    function _deployResolver(address owner, bytes memory dns, CreateParams calldata p) private returns (address resolver) {
        Grant[] memory grants = new Grant[](1);
        grants[0] = Grant(address(this), RES_OWNER_ROLES);
        resolver = FACTORY.deployProxy(
            RESOLVER_IMPL,
            uint256(keccak256(abi.encode(p.label, owner, block.number))),
            abi.encodeCall(IPermissionedResolver.initialize, (grants, _setters(dns, p)))
        );
        IPermissionedResolver r = IPermissionedResolver(resolver);
        r.grantSetterRoles(_statusSetter(dns), p.agentKey);
        r.grantRootRoles(RES_OWNER_ROLES, owner);
        r.revokeRootRoles(RES_OWNER_ROLES & ~RES_ROLE_SET_TEXT_ADMIN, address(this));
    }

    /// @notice Extends the lease; only the agent owner, never past `MAX_LEASE` from now.
    function renew(string calldata label, uint64 extendBy) external {
        uint256 id = _owned(label);
        uint64 cur = REGISTRY.getExpiry(id);
        if (cur <= block.timestamp) revert Expired();
        uint64 next = cur + extendBy;
        if (extendBy == 0 || next > block.timestamp + MAX_LEASE) revert BadLease();
        REGISTRY.renew(id, next);
        emit LeaseRenewed(label, next);
    }

    /// @notice Appoints or removes a guardian who may switch the agent off.
    function setGuardian(string calldata label, address guardian, bool enabled) external {
        isGuardian[_owned(label)][guardian] = enabled;
        emit GuardianSet(label, guardian, enabled);
    }

    /// @notice Brake: revokes the agent key's liveness role. Callable by the owner or a guardian.
    function switchOff(string calldata label) external {
        uint256 id = uint256(keccak256(bytes(label)));
        Agent storage a = agents[id];
        if (msg.sender != a.owner && !isGuardian[id][msg.sender]) revert NotGuardian();
        IPermissionedResolver(a.resolver).revokeRoles(STATUS_RESOURCE(), RES_ROLE_SET_TEXT, a.agentKey);
        emit AgentSwitched(label, false, msg.sender);
    }

    /// @notice Re-grants the liveness role; owner only.
    function switchOn(string calldata label) external {
        Agent storage a = agents[_owned(label)];
        IPermissionedResolver(a.resolver).grantSetterRoles(_statusSetter(dnsName(label)), a.agentKey);
        emit AgentSwitched(label, true, msg.sender);
    }

    /// @notice Lease end and whether the agent key currently holds its liveness role and the lease is running.
    function status(string calldata label) external view returns (address owner, address resolver, address agentKey, uint64 expiry, bool live) {
        uint256 id = uint256(keccak256(bytes(label)));
        Agent storage a = agents[id];
        expiry = REGISTRY.getExpiry(id);
        live = a.resolver != address(0) && expiry > block.timestamp
            && IPermissionedResolver(a.resolver).hasRoles(STATUS_RESOURCE(), RES_ROLE_SET_TEXT, a.agentKey);
        return (a.owner, a.resolver, a.agentKey, expiry, live);
    }

    /// @notice Resolver resource guarding the `agent-status` text record (PermissionedResolverLib.resource(key)).
    function STATUS_RESOURCE() public pure returns (uint256) {
        return uint256(keccak256(bytes(STATUS_KEY)));
    }

    /// @dev Encoded `setText(name, agent-status, "")`, the setter form `grantSetterRoles` scopes a grant with.
    function _statusSetter(bytes memory dns) private pure returns (bytes memory) {
        return abi.encodeCall(IPermissionedResolver.setText, (dns, STATUS_KEY, ""));
    }

    /// @notice ENSIP-28 EIP-712 digest for an account listed on this chain.
    function consentDigest(bytes32 node, address account, uint256 expiresAt) public view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("ENS Name Owned Accounts"), keccak256("1"), block.chainid));
        return keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(CONSENT_TYPEHASH, node, block.chainid, account, expiresAt))));
    }

    /// @notice DNS encoding of `label`.<parent>.
    function dnsName(string memory label) public view returns (bytes memory) {
        uint256 n = bytes(label).length;
        require(n > 0 && n < 64);
        return bytes.concat(bytes1(uint8(n)), bytes(label), PARENT_DNS);
    }

    /// @notice ENS namehash of a DNS-encoded name.
    function namehash(bytes memory dns) public pure returns (bytes32 node) {
        return _namehash(dns, 0);
    }

    function _namehash(bytes memory dns, uint256 i) private pure returns (bytes32) {
        uint256 len = uint8(dns[i]);
        if (len == 0) return bytes32(0);
        bytes memory l = new bytes(len);
        for (uint256 j; j < len; j++) l[j] = dns[i + 1 + j];
        return keccak256(abi.encodePacked(_namehash(dns, i + 1 + len), keccak256(l)));
    }

    function _owned(string calldata label) private view returns (uint256 id) {
        id = uint256(keccak256(bytes(label)));
        if (agents[id].owner != msg.sender || REGISTRY.findOwner(label) != msg.sender) revert NotOwner();
    }

    function _setters(bytes memory dns, CreateParams calldata p) private view returns (bytes[] memory s) {
        (address agentKey, string[] calldata keys, string[] calldata values) = (p.agentKey, p.keys, p.values);
        require(keys.length == values.length);
        string memory chain = _u(block.chainid);
        s = new bytes[](keys.length + 5);
        s[0] = abi.encodeCall(IPermissionedResolver.setText, (dns, STATUS_KEY, "active"));
        s[1] = abi.encodeCall(IPermissionedResolver.setAddress, (dns, COIN_TYPE_ETH, abi.encodePacked(agentKey)));
        s[2] = abi.encodeCall(IPermissionedResolver.setData, (dns, "accounts-chains", abi.encode(block.chainid)));
        s[3] = abi.encodeCall(IPermissionedResolver.setData, (dns, string.concat("accounts[", chain, "]"), abi.encode(agentKey)));
        s[4] = abi.encodeCall(IPermissionedResolver.setData, (dns, string.concat("accounts[", chain, "][", _hex(agentKey), "]"), abi.encode(p.consentExpiresAt, p.consentSig)));
        for (uint256 i; i < keys.length; i++) {
            require(keccak256(bytes(keys[i])) != keccak256(bytes(STATUS_KEY)));
            s[i + 5] = abi.encodeCall(IPermissionedResolver.setText, (dns, keys[i], values[i]));
        }
    }

    function recover(bytes32 digest, bytes calldata sig) public pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        return ecrecover(digest, v, r, s);
    }

    function _u(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        bytes memory b;
        for (; v > 0; v /= 10) b = bytes.concat(bytes1(uint8(48 + (v % 10))), b);
        return string(b);
    }

    function _hex(address a) private pure returns (string memory) {
        bytes memory h = "0123456789abcdef";
        bytes memory o = new bytes(42);
        o[0] = "0";
        o[1] = "x";
        for (uint256 i; i < 20; i++) {
            uint8 c = uint8(bytes20(a)[i]);
            o[2 + i * 2] = h[c >> 4];
            o[3 + i * 2] = h[c & 15];
        }
        return string(o);
    }
}
