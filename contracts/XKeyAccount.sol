// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

// SSTORE2 layout: STOP followed by the public data. No mutable storage or code path.
contract KeyBlob {
    constructor(bytes memory key) {
        bytes memory code = bytes.concat(hex"00", key);
        assembly ("memory-safe") { return(add(code, 32), mload(code)) }
    }
}

interface IAsset {
 function balanceOf(address owner) external view returns (uint256);
 function allowance(address owner,address spender) external view returns (uint256);
}

contract XKeyAccount {
    struct Call { address target; uint256 value; bytes data; }
    struct Auth { uint256 nonce; uint256 deadline; bytes pk; bytes signature; }
    uint8 public scheme;
    address public pointer;
    bytes32 public keyHash;
    uint256 public nonce;
    uint256 public epoch;
    bool private running;
    uint256 public messageNonce;
    event MessagesRevoked(uint256 indexed epoch, uint256 indexed messageNonce);
    event Executed(uint256 indexed nonce, bytes32 digest);
    event Rotated(uint256 indexed epoch, uint8 scheme, bytes32 keyHash);

    constructor(uint256 chain, uint8 algorithm, bytes32 identity) {
        require(chain == block.chainid && (chain == 196 || chain == 1952));
        require(algorithm < 2 && identity != 0);
        scheme = algorithm;
        keyHash = identity;
    }
    receive() external payable {}

    // Allow safe ERC-721 / ERC-1155 mints (including compatible soulbound tokens).
    function onERC721Received(address,address,uint256,bytes calldata) external pure returns (bytes4) {
        return 0x150b7a02;
    }

    function onERC1155Received(address,address,uint256,uint256,bytes calldata) external pure returns (bytes4) {
        return 0xf23a6e61;
    }

    function onERC1155BatchReceived(address,address,uint256[] calldata,uint256[] calldata,bytes calldata)
        external pure returns (bytes4) {
        return 0xbc197c81;
    }

    function supportsInterface(bytes4 iid) external pure returns (bool) {
        return iid == 0x01ffc9a7 || iid == 0x4e2312e0;
    }

    // Only the already committed public key can be stored, once per epoch.
    function cacheKey(bytes calldata pk) external {
        require(scheme == 0 && pointer == address(0) && pk.length == 1952 && keccak256(pk) == keyHash);
        pointer = address(new KeyBlob(pk));
    }

    function cachedKey() public view returns (bytes memory key) {
        address p = pointer;
        if (p == address(0)) return new bytes(0);
        key = new bytes(1952);
        assembly ("memory-safe") { extcodecopy(p, add(key,32), 1, 1952) }
    }

    function _digest(bytes32 purpose, bytes32 payload, uint256 sequence, uint256 deadline, address relay)
        private view returns (bytes32) {
        return keccak256(abi.encode(purpose, block.chainid, address(this), scheme, keyHash,
            epoch, sequence, deadline, relay, payload));
    }

    function _valid(bytes32 digest, bytes memory pk, bytes memory sig) private view returns (bool) {
        if (pk.length == 0 && scheme == 0) pk = cachedKey();
        return _verify(scheme,keyHash,digest,pk,sig);
    }

    function _verify(uint8 algorithm,bytes32 identity,bytes32 digest,bytes memory pk,bytes memory sig)
        private view returns (bool) {
        bool ml = algorithm == 0;
        if (pk.length != (ml ? 1952 : 32) || sig.length != (ml ? 3309 : 7856)
            || keccak256(pk) != identity) return false;
        address verifier = ml ? address(bytes20(hex"786c617965720000000000000000000000000100"))
                              : address(bytes20(hex"786c617965720000000000000000000000000101"));
        (bool ok, bytes memory result) = verifier.staticcall(ml
            ? bytes.concat(pk, sig, digest) : bytes.concat(pk, digest, sig));
        return ok && result.length == 32 && abi.decode(result,(uint256)) == 1;
    }

    function _authorize(bytes32 purpose, bytes32 payload, Auth calldata a) private returns (bytes32 d) {
        require(!running && a.nonce == nonce && block.timestamp < a.deadline
            && a.deadline <= block.timestamp + 1 hours);
        d = _digest(purpose, payload, nonce, a.deadline, msg.sender);
        require(_valid(d, a.pk, a.signature));
        emit Executed(nonce++, d);
    }

    // A zero-value approval revokes an allowance. A new approval is legal only
    // inside an atomic, exact-input swap and must be cleared before returning.
    bytes4 private constant APPROVE = 0x095ea7b3;
    bytes4 private constant TRANSFER = 0xa9059cbb;
    bytes4 private constant SWAP = 0x38ed1739;

    function _call(address target, uint256 value, bytes memory data, bool checkReturn) private {
        require(target != address(0) && target != address(this));
        if (data.length != 0) require(target.code.length != 0);
        (bool ok, bytes memory output) = target.call{value: value}(data);
        require(ok);
        if (checkReturn) require(output.length == 0 || (output.length == 32 && abi.decode(output,(bool))));
    }

    function _allowance(address asset, address router) private view returns (uint256) {
        return IAsset(asset).allowance(address(this), router);
    }

    function _swap(Call calldata grant, Call calldata trade, uint256 deadline) private {
        require(grant.value == 0 && grant.data.length == 68 && trade.value == 0);
        (address router,uint256 amount) = abi.decode(grant.data[4:],(address,uint256));
        // Uniswap V2 Router02 on X Layer Mainnet. No arbitrary spender or proxy.
        if (block.chainid == 196) require(router == 0x182a927119D56008d921126764bF884221b10f59);
        require(router == trade.target && router != grant.target && router.code.length > 0);
        require(amount > 0 && amount <= type(uint128).max && bytes4(trade.data[:4]) == SWAP);
        (uint256 input,uint256 minimum,address[] memory path,address recipient,uint256 expiry) =
            abi.decode(trade.data[4:],(uint256,uint256,address[],address,uint256));
        require(input == amount && minimum > 0 && recipient == address(this));
        require(expiry >= block.timestamp && expiry <= deadline && path.length >= 2 && path.length <= 5);
        require(keccak256(trade.data) == keccak256(abi.encodeWithSelector(SWAP,input,minimum,path,recipient,expiry)));
        address output = path[path.length-1];
        require(path[0] == grant.target && output != grant.target);
        for (uint256 k; k < path.length; ++k) require(path[k].code.length > 0 && path[k] != address(this));
        require(_allowance(grant.target, router) == 0);
        uint256 beforeOut = IAsset(output).balanceOf(address(this));
        uint256 beforeIn = IAsset(grant.target).balanceOf(address(this));
        _call(grant.target,0,grant.data,true);
        _call(router,0,trade.data,false);
        _call(grant.target,0,abi.encodeWithSelector(APPROVE,router,0),true);
        require(_allowance(grant.target,router) == 0);
        require(IAsset(output).balanceOf(address(this)) >= beforeOut + minimum);
        require(IAsset(grant.target).balanceOf(address(this)) + amount >= beforeIn);
    }

    function _begin(bytes calldata pk) private {
        running = true;
        if (scheme == 0 && pointer == address(0)) pointer = address(new KeyBlob(pk));
    }

    function execute(Call calldata item, Auth calldata a) external {
        _authorize(keccak256("xKey.execute.v2"), keccak256(abi.encode(item)), a);
        _begin(a.pk);
        _run(item);
        running = false;
    }

    function executeBatch(Call[] calldata items, Auth calldata a) external {
        require(items.length > 0 && items.length <= 16);
        _authorize(keccak256("xKey.batch.v2"), keccak256(abi.encode(items)), a);
        _begin(a.pk);
        for (uint256 i; i < items.length; i++) {
            Call calldata item = items[i];
            if (item.data.length == 68 && bytes4(item.data[:4]) == APPROVE &&
                uint256(bytes32(item.data[36:])) > 0) {
                require(i+1 < items.length);
                _swap(item,items[i+1],a.deadline);
                ++i;
            } else _run(item);
        }
        running = false;
    }

    // Both safeTransferFrom variants have the same first three parameters.
    // ERC-1155 accepts only canonical encoding with empty callback data.
    function _sendNFT(Call calldata item, bool multi) private {
        require(item.data.length == (multi ? 196 : 100));
        (address from, address to, ) = abi.decode(item.data[4:100], (address,address,uint256));
        require(from == address(this) && to != address(0) && to != from && to != item.target);
        if (multi) {
            require(uint256(bytes32(item.data[100:132])) > 0 &&
                uint256(bytes32(item.data[132:164])) == 160 && bytes32(item.data[164:196]) == 0);
        }
        _call(item.target,0,item.data,true);
    }

    function _run(Call calldata item) private {
        if (item.data.length == 0) {
            require(item.value > 0);
            _call(item.target,item.value,item.data,false);
            return;
        }
        require(item.value == 0 && item.data.length >= 4);
        bytes4 sel = bytes4(item.data[:4]);
        if (sel == 0x42842e0e || sel == 0xf242432a) {
            _sendNFT(item, sel == 0xf242432a);
        } else if (sel == TRANSFER || sel == APPROVE) {
            require(item.data.length == 68);
            (address destination,uint256 amount) = abi.decode(item.data[4:],(address,uint256));
            require(destination != address(0) && destination != address(this));
            require(sel == TRANSFER ? amount > 0 : amount == 0);
            _call(item.target,0,item.data,true);
        } else {
            // Only self-mint. Arbitrary contract data is intentionally unsupported.
            require(sel == 0x6a627842 && item.data.length == 36 &&
                abi.decode(item.data[4:],(address)) == address(this));
            _call(item.target,0,item.data,false);
        }
    }

    function rotate(uint8 algorithm, bytes32 identity, Auth calldata a, bytes calldata nextPk,
        bytes calldata acceptance) external {
        require(algorithm < 2 && identity != 0 && identity != keyHash);
        bytes32 authorization = _authorize(keccak256("xKey.rotate.v2"),
            keccak256(abi.encode(algorithm, identity)), a);
        bytes32 consent = keccak256(abi.encode(keccak256("xKey.accept.v2"),authorization));
        require(_verify(algorithm,identity,consent,nextPk,acceptance));
        scheme = algorithm;
        keyHash = identity;
        pointer = algorithm == 0 ? address(new KeyBlob(nextPk)) : address(0);
        emit Rotated(++epoch, algorithm, identity);
    }

    // A signed transaction invalidates all messages for this generation, never token allowances.
    function revokeMessages(Auth calldata a) external {
        _authorize(keccak256("xKey.revokeMessages.v2"), keccak256(abi.encode(messageNonce)), a);
        emit MessagesRevoked(epoch, ++messageNonce);
    }

    // Messages bind this account, chain, signer, epoch, messageNonce and deadline.
    // Transfers leave them valid. The relying dApp must prevent repeated use.
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        if (signature.length < 32) return 0xffffffff;
        uint256 deadline = uint256(bytes32(signature[:32]));
        uint256 n = scheme == 0 ? 3309 : 7856;
        if (block.timestamp >= deadline || deadline > block.timestamp + 1 hours || signature.length < 32+n || signature.length > 32+n+1952)
            return 0xffffffff;
        if (_valid(_digest(keccak256("xKey.message.v3"), hash, messageNonce, deadline, address(0)),
            signature[32+n:], signature[32:32+n])) return 0x1626ba7e;
        return 0xffffffff;
    }
}
