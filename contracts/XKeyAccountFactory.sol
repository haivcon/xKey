// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "./XKeyAccount.sol";

contract XKeyAccountFactory {
    event Created(address indexed account, bytes32 indexed keyHash, uint8 scheme, bytes32 salt);

    function predict(uint8 scheme, bytes32 keyHash, bytes32 salt) public view returns (address) {
        require(scheme < 2 && keyHash != 0 && (block.chainid == 196 || block.chainid == 1952));
        bytes32 initHash = keccak256(bytes.concat(type(XKeyAccount).creationCode,
            abi.encode(block.chainid, scheme, keyHash)));
        return address(uint160(uint256(keccak256(abi.encodePacked(hex"ff", address(this), salt, initHash)))));
    }

    function create(uint8 scheme, bytes32 keyHash, bytes32 salt, bytes calldata proof) external returns (address account) {
        account = predict(scheme,keyHash,salt);
        if (account.code.length != 0) {
            XKeyAccount current = XKeyAccount(payable(account));
            require(current.epoch() == 0 && current.scheme() == scheme && current.keyHash() == keyHash);
            return account;
        }
        _proof(scheme,keyHash,proof);
        require(address(new XKeyAccount{salt:salt}(block.chainid,scheme,keyHash)) == account);
        if (scheme == 0) XKeyAccount(payable(account)).cacheKey(proof[:1952]);
        emit Created(account,keyHash,scheme,salt);
    }

    function _proof(uint8 scheme, bytes32 keyHash, bytes calldata proof) private view {
        // Public xkey-proof-v1 demonstrates that the key can sign. It grants no spending rights.
        bool ml = scheme == 0;
        uint256 pkLength = ml ? 1952 : 32;
        require(proof.length == (ml ? 5293 : 7920) && keccak256(proof[:pkLength]) == keyHash);
        bytes memory hexHash = new bytes(64);
        bytes16 alphabet = "0123456789abcdef";
        for (uint256 i; i < 32; i++) {
            hexHash[2*i] = alphabet[uint8(keyHash[i]) >> 4];
            hexHash[2*i+1] = alphabet[uint8(keyHash[i]) & 15];
        }
        uint256 offset = ml ? 5261 : 32;
        require(bytes32(proof[offset:offset+32]) == keccak256(abi.encodePacked("xkey-pq-proof-v1|0x",hexHash)));
        address verifier = ml ? address(bytes20(hex"786c617965720000000000000000000000000100"))
                              : address(bytes20(hex"786c617965720000000000000000000000000101"));
        (bool ok, bytes memory result) = verifier.staticcall(proof);
        require(ok && result.length == 32 && abi.decode(result,(uint256)) == 1);
    }
}
