// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal views of the stock ENSv2 contracts (ensdomains/contracts-v2) that the registrar calls.
interface IVerifiableFactory {
    function deployProxy(address implementation, uint256 salt, bytes calldata data) external returns (address);
}

interface IPermissionedRegistry {
    function register(string calldata label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) external returns (uint256);
    function renew(uint256 anyId, uint64 newExpiry) external;
    function getExpiry(uint256 anyId) external view returns (uint64);
    function findOwner(string calldata label) external view returns (address);
    function getResolver(string calldata label) external view returns (address);
    function hasRootRoles(uint256 roleBitmap, address account) external view returns (bool);
}

interface IPermissionedResolver {
    function initialize(address admin, uint256 roleBitmap, bytes[] calldata setters) external;
    function authorizeTextRoles(bytes calldata toName, string calldata key, address account, bool grant) external returns (bool);
    function authorizeNameRoles(bytes calldata toName, uint256 roleBitmap, address account, bool grant) external returns (bool);
    function grantRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function revokeRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function hasRoles(uint256 resource, uint256 roleBitmap, address account) external view returns (bool);
    function setText(bytes32 node, string calldata key, string calldata value) external;
    function setData(bytes32 node, string calldata key, bytes calldata value) external;
    function setAddr(bytes32 node, address addr) external;
    function text(bytes32 node, string calldata key) external view returns (string memory);
}
