// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ENSProxyChecker
/// @notice Call checker for JAW's JustaPermissionManager that only lets a permission reach ENSv2 contracts
///         deployed through the VerifiableFactory (PermissionedResolvers and UserRegistries), and never with value.
/// @dev Such contracts are EIP-1167 clones of the VerifiableFactory's proxy implementation, followed by 32 bytes
///      of per-deployment data. A target qualifies when its code has that length and that clone prefix.
contract ENSProxyChecker {
    /// @notice The VerifiableFactory's shared proxy implementation every ENSv2 proxy clones.
    address public immutable PROXY_IMPL;

    /// @dev Length of a VerifiableFactory proxy: 45-byte EIP-1167 clone plus 32 bytes of data.
    uint256 internal constant PROXY_CODE_LENGTH = 77;
    /// @dev Length of the EIP-1167 clone prefix that is compared.
    uint256 internal constant CLONE_LENGTH = 45;

    /// @dev Hash of the expected EIP-1167 clone bytecode.
    bytes32 internal immutable CLONE_HASH;

    /// @param proxyImpl The VerifiableFactory's proxy implementation.
    constructor(address proxyImpl) {
        PROXY_IMPL = proxyImpl;
        CLONE_HASH = keccak256(abi.encodePacked(hex"363d3d373d3d3d363d73", proxyImpl, hex"5af43d82803e903d91602b57fd5bf3"));
    }

    /// @notice Returns true when `target` is a VerifiableFactory proxy and the call carries no value.
    /// @param target The contract the permission is about to call.
    /// @param value The ETH sent with the call.
    /// @return Whether the permission manager may execute the call.
    function canExecute(bytes32, address, address, address target, uint256 value, bytes calldata)
        external
        view
        returns (bool)
    {
        if (value != 0 || target.code.length != PROXY_CODE_LENGTH) return false;
        bytes32 h;
        assembly ("memory-safe") {
            let p := mload(0x40)
            extcodecopy(target, p, 0, CLONE_LENGTH)
            h := keccak256(p, CLONE_LENGTH)
        }
        return h == CLONE_HASH;
    }
}
