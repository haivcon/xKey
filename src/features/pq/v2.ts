import {
  AbiCoder,
  Interface,
  ZeroAddress,
  ZeroHash,
  getAddress,
  getBytes,
  concat,
  id,
  isHexString,
  keccak256,
  getCreate2Address,
  toBeHex,
} from 'ethers';
import {
  check,
  fingerprint,
  type Identity,
  schemes,
  type Chain,
  MAINNET,
  TESTNET,
  MAX_FILE,
} from './protocol';
import bytecode from './bytecode.json';

const abi = AbiCoder.defaultAbiCoder();
const item = 'tuple(address target,uint256 value,bytes data)';
const auth = '(uint256 nonce,uint256 deadline,bytes pk,bytes signature)';
export const v2 = new Interface([
  'function execute(' + item + ',' + auth + ')',
  'function executeBatch(' + item + '[],' + auth + ')',
  'function rotate(uint8,bytes32,' + auth + ',bytes,bytes)',
  'function revokeMessages(' + auth + ')',
  'function messageNonce() view returns(uint256)',
  'function nonce() view returns(uint256)',
  'function epoch() view returns(uint256)',
  'function keyHash() view returns(bytes32)',
  'function scheme() view returns(uint8)',
  'function cacheKey(bytes)',
  'function pointer() view returns(address)',
  'function cachedKey() view returns(bytes)',
  'function isValidSignature(bytes32,bytes) view returns(bytes4)',
]);
export const factory = new Interface([
  'function create(uint8,bytes32,bytes32,bytes) returns(address)',
  'function predict(uint8,bytes32,bytes32) view returns(address)',
]);
export const mainnetFactory = '0x6f5e694251A6239249Cf23a23856b43703c40000';
export const mainnetRouter = '0x182a927119D56008d921126764bF884221b10f59';
export const nft721 = 'safeTransferFrom(address,address,uint256)';
export const nft1155 = 'safeTransferFrom(address,address,uint256,uint256,bytes)';
export const token = new Interface([
  'function ' + nft721,
  'function ' + nft1155,
  'function transfer(address,uint256) returns(bool)',
  'function approve(address,uint256) returns(bool)',
  'function transferFrom(address,address,uint256) returns(bool)',
  'function mint(address)',
  'function swapExactTokensForTokens(uint256,uint256,address[],address,uint256)',
]);
export type Call = { target: string; value: string; data: string };
export type Action =
  | { kind: 'status' }
  | { kind: 'revokeMessages' }
  | { kind: 'prepareRotation' }
  | { kind: 'execute' | 'batch'; calls: Call[] }
  | { kind: 'rotate'; scheme: number; keyHash: string }
  | { kind: 'message'; hash: string };
export type Sync = {
  type: 'xkey-sync-v1';
  chainId: Chain;
  account: string;
  relay: string;
  scheme: number;
  keyHash: string;
  epoch: string;
  nonce: string;
  messageNonce: string;
  cached: boolean;
  balance: string;
  deployed: boolean;
  deadline: string;
  action: Action;
};
export type Signed = {
  type: 'xkey-exec-v2';
  request: Sync;
  pk: string;
  signature: string;
  nextPk?: string;
  acceptance?: string;
};
export const address = (v: string) => {
  check(typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) && getAddress(v) !== ZeroAddress);
  return getAddress(v);
};
function uint(s: string) {
  check(typeof s === 'string' && /^(0|[1-9]\d{0,77})$/.test(s) && BigInt(s) < 2n ** 256n);
}
function keys(obj: object, list: string) {
  check(
    !!obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).sort().join(' ') === list.split(' ').sort().join(' ')
  );
}
function key(scheme: number, keyHash: string) {
  check((scheme === 0 || scheme === 1) && isHexString(keyHash, 32) && keyHash !== ZeroHash);
}
export function predict(
  factoryAddress: string,
  chain: Chain,
  scheme: number,
  keyHash: string,
  salt = ZeroHash
) {
  key(scheme, keyHash);
  check(isHexString(salt, 32) && (chain === MAINNET || chain === TESTNET));
  return getCreate2Address(
    address(factoryAddress),
    salt,
    keccak256(
      concat([
        bytecode.account.creation,
        abi.encode(['uint256', 'uint8', 'bytes32'], [chain, scheme, keyHash]),
      ])
    )
  );
}
function payload(action: Action, account: string, messageNonce: string) {
  if (action.kind === 'revokeMessages') {
    keys(action, 'kind');
    return keccak256(abi.encode(['uint256'], [messageNonce]));
  }
  if (action.kind === 'status' || action.kind === 'prepareRotation') {
    keys(action, 'kind');
    return ZeroHash;
  }
  if (action.kind === 'message') {
    keys(action, 'kind hash');
    check(isHexString(action.hash, 32));
    return action.hash;
  }
  if (action.kind === 'rotate') {
    keys(action, 'kind scheme keyHash');
    key(action.scheme, action.keyHash);
    return keccak256(abi.encode(['uint8', 'bytes32'], [action.scheme, action.keyHash]));
  }
  keys(action, 'kind calls');
  check(
    (action.kind === 'execute' || action.kind === 'batch') &&
      Array.isArray(action.calls) &&
      action.calls.length >= 1 &&
      action.calls.length <= (action.kind === 'execute' ? 1 : 16)
  );
  for (const call of action.calls) {
    keys(call, 'target value data');
    check(address(call.target) !== address(account));
    uint(call.value);
    check(
      typeof call.data === 'string' && /^0x([\da-fA-F]{2})*$/.test(call.data) && call.data.length <= 16386
    );
    if (call.data === '0x') check(BigInt(call.value) > 0n);
  }
  return keccak256(
    abi.encode(
      [action.kind === 'execute' ? item : item + '[]'],
      [action.kind === 'execute' ? action.calls[0] : action.calls]
    )
  );
}
export function checkSync(s: Sync, chain: Chain, now = Math.floor(Date.now() / 1000)) {
  keys(
    s,
    'type chainId account relay scheme keyHash epoch nonce messageNonce cached balance deployed deadline action'
  );
  check(
    JSON.stringify(s).length <= MAX_FILE - 20500 &&
      s.type === 'xkey-sync-v1' &&
      s.chainId === chain &&
      (chain === MAINNET || chain === TESTNET)
  );
  address(s.account);
  key(s.scheme, s.keyHash);
  check(typeof s.cached === 'boolean' && (!s.cached || s.scheme === 0) && typeof s.deployed === 'boolean');
  for (const val of [s.epoch, s.nonce, s.messageNonce, s.deadline, s.balance]) uint(val);
  check(Number(s.deadline) > now && Number(s.deadline) <= now + 3600);
  const hash = payload(s.action, s.account, s.messageNonce);
  const noRelay = s.action.kind === 'status' || s.action.kind === 'message';
  if (noRelay) check(s.relay === ZeroAddress);
  else check(address(s.relay) !== address(s.account));
  if ('calls' in s.action) validateCalls(s.action.calls, s.account, s.deadline, now, chain);
  if (s.action.kind === 'rotate') check(s.action.keyHash.toLowerCase() !== s.keyHash.toLowerCase());
  return keccak256(
    abi.encode(
      [
        'bytes32',
        'uint256',
        'address',
        'uint8',
        'bytes32',
        'uint256',
        'uint256',
        'uint256',
        'address',
        'bytes32',
      ],
      [
        id(s.action.kind === 'message' ? 'xKey.message.v3' : 'xKey.' + s.action.kind + '.v2'),
        chain,
        s.account,
        s.scheme,
        s.keyHash,
        s.epoch,
        s.action.kind === 'message' ? s.messageNonce : s.nonce,
        s.deadline,
        s.relay,
        hash,
      ]
    )
  );
}
export function approval(s: Sync, identity: Identity, chain: Chain) {
  const digest = checkSync(s, chain);
  check(
    s.action.kind !== 'status' &&
      s.action.kind !== 'prepareRotation' &&
      s.deployed &&
      schemes[s.scheme] === identity.scheme &&
      fingerprint(identity) === s.keyHash
  );
  return digest;
}
export function signedPacket(s: Sync, identity: Identity, sig: string): Signed {
  return { type: 'xkey-exec-v2', request: s, pk: s.cached ? '0x' : identity.publicKey, signature: sig };
}
export function inspectV2(
  packet: Signed,
  chain: Chain,
  cachedKey: string,
  verify: (identity: Identity, message: Uint8Array, signature: Uint8Array) => boolean
) {
  keys(
    packet,
    packet.request.action.kind === 'rotate'
      ? 'type request pk signature nextPk acceptance'
      : 'type request pk signature'
  );
  check(packet.type === 'xkey-exec-v2');
  const { request: s, signature, pk } = packet;
  check(
    (s.cached ? pk === '0x' : isHexString(pk, true)) && isHexString(signature, s.scheme === 0 ? 3309 : 7856)
  );
  const identity = { scheme: schemes[s.scheme], publicKey: s.cached ? cachedKey : pk };
  const digest = approval(s, identity, chain);
  check(verify(identity, getBytes(digest), getBytes(signature)));
  const a = s.action;
  check(a.kind !== 'status' && a.kind !== 'prepareRotation');
  if (a.kind === 'rotate') {
    const next = { scheme: schemes[a.scheme], publicKey: packet.nextPk! };
    check(
      fingerprint(next) === a.keyHash.toLowerCase() &&
        isHexString(packet.acceptance, a.scheme === 0 ? 3309 : 7856)
    );
    check(verify(next, getBytes(consent(digest)), getBytes(packet.acceptance)));
  }
  const authArgs = [s.nonce, s.deadline, pk, signature];
  const message = a.kind === 'message' ? concat([toBeHex(s.deadline, 32), signature, pk]) : undefined;
  const data =
    a.kind === 'message'
      ? v2.encodeFunctionData('isValidSignature', [a.hash, message])
      : a.kind === 'rotate'
      ? v2.encodeFunctionData('rotate', [a.scheme, a.keyHash, authArgs, packet.nextPk, packet.acceptance])
      : a.kind === 'revokeMessages'
      ? v2.encodeFunctionData('revokeMessages', [authArgs])
      : a.kind === 'batch'
      ? v2.encodeFunctionData('executeBatch', [a.calls, authArgs])
      : v2.encodeFunctionData('execute', [a.calls[0], authArgs]);
  return { to: address(s.account), value: '0x0', data, chainId: chain, review: s, digest, message };
}

export function describe(call: Call) {
  if (call.data === '0x') return { name: 'OKB', args: [] };
  const decoded = token.parseTransaction({ data: call.data });
  if (!decoded) return null;
  check(token.encodeFunctionData(decoded.fragment, decoded.args) === call.data.toLowerCase());
  return { name: decoded.signature, args: Array.from(decoded.args, String) };
}
// Mirror the on-chain call policy before authorizing the packet.
export function validateCalls(calls: Call[], account: string, deadline: string, now: number, chain: Chain) {
  let pending: { token: string; router: string; amount: string } | undefined;
  for (const call of calls) {
    if (call.data === '0x') {
      check(!pending);
      continue;
    }
    check(call.value === '0');
    const parsed = describe(call);
    check(parsed);
    const [recipient, amount] = parsed.args;
    if (pending) {
      check(parsed.name.startsWith('swapExactTokensForTokens('));
      const [input, minimum, path, to, expiry] = token.decodeFunctionData(
        'swapExactTokensForTokens',
        call.data
      );
      if (chain === MAINNET) check(pending.router === mainnetRouter);
      check(address(call.target) === pending.router && String(input) === pending.amount && minimum > 0n);
      check(
        path.length >= 2 &&
          path.length <= 5 &&
          address(path[0]) === pending.token &&
          address(path[path.length - 1]) !== pending.token
      );
      for (const asset of path) check(address(asset) !== address(account));
      check(address(to) === address(account) && expiry >= BigInt(now) && expiry <= BigInt(deadline));
      pending = undefined;
    } else if (parsed.name === nft721 || parsed.name === nft1155) {
      const [from, to, , quantity, extra] = parsed.args;
      check(
        address(from) === address(account) &&
          address(to) !== address(account) &&
          address(to) !== address(call.target)
      );
      if (parsed.name === nft1155) check(BigInt(quantity) > 0n && extra === '0x');
    } else if (parsed.name === 'mint(address)') {
      check(address(recipient) === address(account));
    } else {
      check(address(recipient) !== address(account));
      if (parsed.name === 'transfer(address,uint256)') check(BigInt(amount) > 0n);
      else {
        check(parsed.name === 'approve(address,uint256)' && BigInt(amount) < 2n ** 128n);
        if (amount !== '0') {
          check(address(recipient) !== address(call.target));
          pending = { token: address(call.target), router: address(recipient), amount };
        }
      }
    }
  }
  check(!pending);
}
export function consent(digest: string) {
  return keccak256(abi.encode(['bytes32', 'bytes32'], [id('xKey.accept.v2'), digest]));
}
