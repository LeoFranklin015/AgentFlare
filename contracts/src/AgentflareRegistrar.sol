// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Grant, IPermissionedRegistry, IPermissionedResolver, IUserRegistry, IVerifiableFactory} from "./IENSv2.sol";

/// @title AgentflareRegistrar
/// @notice Registration policy for AI agents under one ENSv2 name, written as code.
///         Holds ROLE_REGISTRAR and ROLE_RENEW on the parent's UserRegistry and only ever uses the stock
///         ENSv2 VerifiableFactory, PermissionedResolver and PermissionedRegistry.
/// @dev Mechanics:
///      - One transaction creates an agent: deploys its PermissionedResolver with records, verifies and writes the
///        agent key's ENSIP-28 consent, deploys the agent's own UserRegistry for app subnames, registers the subname
///        and grants the agent key its liveness role.
///      - Agent names are soulbound: on the name itself the owner receives only ROLE_UNREGISTER (delete the agent
///        for good), so the name cannot be transferred, renewed around the lease or repointed to another resolver.
///      - App logins are real subnames of the agent (e.g. chatgpt.<agent>). The owner holds ROLE_REGISTRAR,
///        ROLE_RENEW and ROLE_UNREGISTER (with admin) on the agent's registry, so only the owner connects or
///        disconnects an app. The registrar keeps no role on it.
///      - The lease is the name's ENSv2 expiry. An expired name stops resolving, so the agent goes dark with no
///        off-chain action (a dead-man's switch). Only the owner renews, never beyond `maxLease` from now.
///      - Guardians appointed by the owner can only pull the brake (revoke the liveness role). Only the owner
///        can switch an agent back on. The registrar keeps only ROLE_SET_TEXT_ADMIN on the agent's resolver.
///      - An optional sponsor may pay gas to create an agent on an owner's behalf. The owner receives exactly what
///        `createAgent` would give it; the sponsor receives no role on the name, its resolver or its lease.
///      - Every owner action also has a `...BySig` form: anyone may submit it with the owner's EIP-712 signature
///        (ECDSA for EOAs, ERC-1271 for smart accounts), so a relayer can pay gas without gaining any authority.
///        Each signature names one action, carries a per-owner nonce and a deadline, and is bound to this contract.
contract AgentflareRegistrar {
    /// @dev Role bits from contracts-v2 RegistryRolesLib / PermissionedResolverLib.
    uint256 internal constant REG_ROLE_REGISTRAR = 1 << 0;
    uint256 internal constant REG_ROLE_SET_PARENT = 1 << 8;
    uint256 internal constant REG_ROLE_UNREGISTER = 1 << 12;
    uint256 internal constant REG_ROLE_RENEW = 1 << 16;
    /// @dev Roles on the agent's app registry, with their admin counterparts; handed to the agent owner.
    uint256 internal constant APP_OWNER_ROLES = (REG_ROLE_REGISTRAR | REG_ROLE_RENEW | REG_ROLE_UNREGISTER) * ((1 << 128) + 1);
    /// @dev Temporary role, with its admin, the registrar uses to link a new app registry to its agent name.
    uint256 internal constant LINK_ROLES = REG_ROLE_SET_PARENT * ((1 << 128) + 1);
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
    bytes32 internal constant SIG_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 internal constant CREATE_TYPEHASH =
        keccak256("CreateAgent(string label,address agentKey,uint64 lease,bytes32 params,uint256 nonce,uint256 deadline)");
    bytes32 internal constant ACTION_TYPEHASH = keccak256(
        "OwnerAction(string action,string label,address guardian,bool enabled,uint64 extendBy,uint256 nonce,uint256 deadline)"
    );
    bytes4 internal constant ERC1271_MAGIC = 0x1626ba7e;

    IPermissionedRegistry public immutable REGISTRY;
    IVerifiableFactory public immutable FACTORY;
    address public immutable RESOLVER_IMPL;
    /// @notice The UserRegistry implementation each agent's app registry is a proxy of.
    address public immutable REGISTRY_IMPL;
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
    /// @notice Next nonce an owner's `...BySig` signature must carry.
    mapping(address owner => uint256) public nonces;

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
    error BadSignature();
    error SignatureExpired();

    /// @param registry The parent's UserRegistry (stock ENSv2 PermissionedRegistry).
    /// @param factory The ENSv2 VerifiableFactory.
    /// @param resolverImpl The PermissionedResolver implementation.
    /// @param registryImpl The UserRegistry implementation for each agent's app registry.
    /// @param parentDns DNS-encoded parent name.
    /// @param maxLease Longest lease, in seconds, from the time of creation or renewal.
    /// @param maxAgentsPerOwner Cap on live and lapsed agents per owner; 0 for no cap.
    /// @param sponsor Account allowed to create agents on an owner's behalf; zero for none.
    constructor(IPermissionedRegistry registry, IVerifiableFactory factory, address resolverImpl, address registryImpl, bytes memory parentDns, uint64 maxLease, uint32 maxAgentsPerOwner, address sponsor) {
        REGISTRY = registry;
        FACTORY = factory;
        RESOLVER_IMPL = resolverImpl;
        REGISTRY_IMPL = registryImpl;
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
        address apps = _deployAppRegistry(owner, p.label);
        REGISTRY.register(p.label, owner, apps, resolver, REG_ROLE_UNREGISTER, expiry);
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

    /// @dev Deploys the agent's UserRegistry with the owner's app roles, links it to the agent name, then drops the
    ///      registrar's temporary link role so it holds nothing on the new registry.
    function _deployAppRegistry(address owner, string calldata label) private returns (address apps) {
        Grant[] memory grants = new Grant[](2);
        grants[0] = Grant(owner, APP_OWNER_ROLES);
        grants[1] = Grant(address(this), LINK_ROLES);
        apps = FACTORY.deployProxy(
            REGISTRY_IMPL,
            uint256(keccak256(abi.encode("apps", label, owner, block.number))),
            abi.encodeCall(IUserRegistry.initialize, (grants))
        );
        IUserRegistry(apps).setParent(address(REGISTRY), label);
        IUserRegistry(apps).revokeRootRoles(LINK_ROLES, address(this));
    }

    /// @notice Extends the lease; only the agent owner, never past `MAX_LEASE` from now.
    function renew(string calldata label, uint64 extendBy) external {
        _renew(msg.sender, label, extendBy);
    }

    function _renew(address owner, string calldata label, uint64 extendBy) private {
        uint256 id = _owned(label, owner);
        uint64 cur = REGISTRY.getExpiry(id);
        if (cur <= block.timestamp) revert Expired();
        uint64 next = cur + extendBy;
        if (extendBy == 0 || next > block.timestamp + MAX_LEASE) revert BadLease();
        REGISTRY.renew(id, next);
        emit LeaseRenewed(label, next);
    }

    /// @notice Appoints or removes a guardian who may switch the agent off.
    function setGuardian(string calldata label, address guardian, bool enabled) external {
        _setGuardian(msg.sender, label, guardian, enabled);
    }

    function _setGuardian(address owner, string calldata label, address guardian, bool enabled) private {
        isGuardian[_owned(label, owner)][guardian] = enabled;
        emit GuardianSet(label, guardian, enabled);
    }

    /// @notice Brake: revokes the agent key's liveness role. Callable by the owner or a guardian.
    function switchOff(string calldata label) external {
        _switchOff(msg.sender, label);
    }

    function _switchOff(address by, string calldata label) private {
        uint256 id = uint256(keccak256(bytes(label)));
        Agent storage a = agents[id];
        if (by != a.owner && !isGuardian[id][by]) revert NotGuardian();
        IPermissionedResolver(a.resolver).revokeRoles(STATUS_RESOURCE(), RES_ROLE_SET_TEXT, a.agentKey);
        emit AgentSwitched(label, false, by);
    }

    /// @notice Re-grants the liveness role; owner only.
    function switchOn(string calldata label) external {
        _switchOn(msg.sender, label);
    }

    function _switchOn(address owner, string calldata label) private {
        Agent storage a = agents[_owned(label, owner)];
        IPermissionedResolver(a.resolver).grantSetterRoles(_statusSetter(dnsName(label)), a.agentKey);
        emit AgentSwitched(label, true, owner);
    }

    /// @notice `createAgent` authorised by `owner`'s signature over `createDigest`; callable by anyone.
    /// @param owner The agent owner; receives the name and every owner role on its resolver.
    /// @param deadline Last timestamp at which the signature is accepted.
    /// @param sig The owner's ECDSA or ERC-1271 signature.
    /// @return resolver The agent's new PermissionedResolver.
    function createAgentBySig(address owner, CreateParams calldata p, uint256 deadline, bytes calldata sig)
        external
        returns (address resolver)
    {
        _useSig(owner, CREATE_TYPEHASH, abi.encode(keccak256(bytes(p.label)), p.agentKey, p.lease, keccak256(abi.encode(p))), deadline, sig);
        return _create(owner, p);
    }

    /// @notice `renew` authorised by `owner`'s signature over `actionDigest("renew", ...)`.
    function renewBySig(address owner, string calldata label, uint64 extendBy, uint256 deadline, bytes calldata sig)
        external
    {
        _useSig(owner, ACTION_TYPEHASH, _fields("renew", label, address(0), false, extendBy), deadline, sig);
        _renew(owner, label, extendBy);
    }

    /// @notice `setGuardian` authorised by `owner`'s signature over `actionDigest("setGuardian", ...)`.
    function setGuardianBySig(
        address owner,
        string calldata label,
        address guardian,
        bool enabled,
        uint256 deadline,
        bytes calldata sig
    ) external {
        _useSig(owner, ACTION_TYPEHASH, _fields("setGuardian", label, guardian, enabled, 0), deadline, sig);
        _setGuardian(owner, label, guardian, enabled);
    }

    /// @notice `switchOff` authorised by the signature of `by`, the owner or a guardian.
    function switchOffBySig(address by, string calldata label, uint256 deadline, bytes calldata sig) external {
        _useSig(by, ACTION_TYPEHASH, _fields("switchOff", label, address(0), false, 0), deadline, sig);
        _switchOff(by, label);
    }

    /// @notice `switchOn` authorised by `owner`'s signature over `actionDigest("switchOn", ...)`.
    function switchOnBySig(address owner, string calldata label, uint256 deadline, bytes calldata sig) external {
        _useSig(owner, ACTION_TYPEHASH, _fields("switchOn", label, address(0), false, 0), deadline, sig);
        _switchOn(owner, label);
    }

    /// @notice EIP-712 digest an owner signs to create an agent with `p`.
    /// @dev `params` commits to every field of `p`, so the relayer cannot alter records, consent or lease.
    function createDigest(CreateParams calldata p, uint256 nonce, uint256 deadline) public view returns (bytes32) {
        return _typed(keccak256(abi.encode(CREATE_TYPEHASH, keccak256(bytes(p.label)), p.agentKey, p.lease, keccak256(abi.encode(p)), nonce, deadline)));
    }

    /// @notice EIP-712 digest an owner (or guardian, for `switchOff`) signs to authorise one owner action.
    function actionDigest(
        string memory action,
        string calldata label,
        address guardian,
        bool enabled,
        uint64 extendBy,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return _typed(keccak256(abi.encodePacked(ACTION_TYPEHASH, _fields(action, label, guardian, enabled, extendBy), nonce, deadline)));
    }

    /// @dev ABI-encoded `OwnerAction` fields before the nonce; every field is a static word.
    function _fields(string memory action, string calldata label, address guardian, bool enabled, uint64 extendBy)
        private
        pure
        returns (bytes memory)
    {
        return abi.encode(keccak256(bytes(action)), keccak256(bytes(label)), guardian, enabled, extendBy);
    }

    function _typed(bytes32 structHash) private view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(SIG_DOMAIN_TYPEHASH, keccak256("AgentflareRegistrar"), keccak256("1"), block.chainid, address(this)));
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    /// @dev Checks the deadline and `signer`'s signature over the typed struct (`typehash`, `fields`, its current
    ///      nonce, `deadline`), then consumes the nonce. `fields` must be static words, so packing equals ABI encoding.
    function _useSig(address signer, bytes32 typehash, bytes memory fields, uint256 deadline, bytes calldata sig)
        private
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest = _typed(keccak256(abi.encodePacked(typehash, fields, nonces[signer], deadline)));
        if (signer.code.length == 0) {
            if (signer == address(0) || recover(digest, sig) != signer) revert BadSignature();
        } else {
            (bool ok, bytes memory ret) = signer.staticcall(abi.encodeWithSelector(ERC1271_MAGIC, digest, sig));
            if (!ok || ret.length < 32 || abi.decode(ret, (bytes4)) != ERC1271_MAGIC) revert BadSignature();
        }
        nonces[signer]++;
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

    function _owned(string calldata label, address owner) private view returns (uint256 id) {
        id = uint256(keccak256(bytes(label)));
        if (agents[id].owner != owner || REGISTRY.findOwner(label) != owner) revert NotOwner();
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
