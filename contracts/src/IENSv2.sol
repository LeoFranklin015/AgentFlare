// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal views of the stock ENSv2 contracts (ensdomains/contracts-v2) that the registrar calls.
interface IVerifiableFactory {
    function deployProxy(address implementation, uint256 salt, bytes calldata data) external returns (address);
}

/// @notice Root-resource role grant used by ENSv2 initializers.
struct Grant {
    address account;
    uint256 roleBitmap;
}

interface IPermissionedRegistry {
    function register(string calldata label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) external returns (uint256);
    function renew(uint256 anyId, uint64 newExpiry) external;
    function getExpiry(uint256 anyId) external view returns (uint64);
    function findOwner(string calldata label) external view returns (address);
    function getResolver(string calldata label) external view returns (address);
    function hasRootRoles(uint256 roleBitmap, address account) external view returns (bool);
    function getSubregistry(string calldata label) external view returns (address);
}

/// @notice Stock ENSv2 UserRegistry: a PermissionedRegistry deployed per name through the VerifiableFactory.
interface IUserRegistry {
    function initialize(Grant[] calldata grants) external;
    function setParent(address parent, string calldata label) external;
    function revokeRootRoles(uint256 roleBitmap, address account) external returns (bool);
}

interface IPermissionedResolver {
    function initialize(Grant[] calldata grants, bytes[] calldata calls) external;
    function grantSetterRoles(bytes calldata setter, address account) external returns (bool);
    function grantRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function revokeRoles(uint256 resource, uint256 roleBitmap, address account) external returns (bool);
    function revokeRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function hasRoles(uint256 resource, uint256 roleBitmap, address account) external view returns (bool);
    function setText(bytes calldata name, string calldata key, string calldata value) external;
    function setData(bytes calldata name, string calldata key, bytes calldata value) external;
    function setAddress(bytes calldata name, uint256 coinType, bytes calldata addressBytes) external;
}
