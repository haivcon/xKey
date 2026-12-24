// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Experimental single-key account. No ECDSA admin. External review pending.
contract XKeyAccount {
    uint8 public immutable scheme;
    bytes32 public immutable keyHash;
    uint256 public nonce;

    constructor(uint256 expectedChainId, uint8 algorithm, bytes32 identity) {
        require(expectedChainId == block.chainid && (block.chainid == 1952 || block.chainid == 196));
        require(algorithm < 2 && identity != bytes32(0));
        scheme = algorithm;
        keyHash = identity;
    }

    receive() external payable {}

    function sendOKB(address payable recipient, uint256 amount, uint256 expectedNonce,
                     uint256 deadline, bytes calldata pk, bytes calldata signature) external {
        require(block.timestamp < deadline && deadline <= block.timestamp + 1 hours);
        require(expectedNonce == nonce);
        require(recipient != address(0) && recipient != address(this) && amount > 0);
        require(keccak256(pk) == keyHash);
        bool ml = scheme == 0;
        require(pk.length == (ml ? 1952 : 32) && signature.length == (ml ? 3309 : 7856));
        bytes32 digest = keccak256(abi.encode(keccak256("xKey.XLayer.OKB.v1"), block.chainid,
            address(this), scheme, keyHash, recipient, amount, expectedNonce, deadline));
        address target = address(bytes20(hex"786c617965720000000000000000000000000100"));
        if (!ml) target = address(bytes20(hex"786c617965720000000000000000000000000101"));
        (bool ok, bytes memory result) = target.staticcall(ml
            ? bytes.concat(pk, signature, digest) : bytes.concat(pk, digest, signature));
        require(ok && result.length == 32 && abi.decode(result, (uint256)) == 1);
        nonce++;
        (bool sent,) = recipient.call{value: amount}("");
        require(sent);
    }
}
