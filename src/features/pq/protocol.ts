import {
  AbiCoder,
  Interface,
  ZeroAddress,
  getAddress,
  getBytes,
  hexlify,
  keccak256,
  parseEther,
  toUtf8Bytes,
} from 'ethers';

export const schemes = ['ML-DSA-65', 'SLH-DSA-SHA2-128s'] as const;
export type Scheme = (typeof schemes)[number];
export const TESTNET = 1952;
export const MAINNET = 196;
export type Chain = typeof TESTNET | typeof MAINNET;
export const MAX_FILE = 32768;
export const verifier = {
  'ML-DSA-65': '0x786c617965720000000000000000000000000100',
  'SLH-DSA-SHA2-128s': '0x786c617965720000000000000000000000000101',
};
export type Identity = { scheme: Scheme; publicKey: string };
export type Transfer = {
  account: string;
  recipient: string;
  amount: string;
  nonce: string;
  deadline: string;
};
export const accountAbi = new Interface([
  'constructor(uint256 expectedChainId,uint8 scheme,bytes32 keyHash)',
  'function sendOKB(address recipient,uint256 amount,uint256 nonce,uint256 deadline,bytes pk,bytes signature)',
  'function nonce() view returns(uint256)',
  'function scheme() view returns(uint8)',
  'function keyHash() view returns(bytes32)',
]);
export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid PQ data');
}

export function fingerprint({ scheme, publicKey }: Identity) {
  check(
    schemes.includes(scheme) &&
      typeof publicKey === 'string' &&
      getBytes(publicKey).length === (scheme === schemes[0] ? 1952 : 32)
  );
  return keccak256(publicKey);
}

export function verificationData(key: Identity, message: Uint8Array, signature: Uint8Array) {
  fingerprint(key);
  const ml = key.scheme === schemes[0];
  check(message.length === 32 && signature.length === (ml ? 3309 : 7856));
  return (
    key.publicKey +
    (ml
      ? hexlify(signature).slice(2) + hexlify(message).slice(2)
      : hexlify(message).slice(2) + hexlify(signature).slice(2))
  );
}

export function transferDetails(
  key: Identity,
  input: Transfer,
  chain: Chain = TESTNET,
  now = Math.floor(Date.now() / 1000)
) {
  check(chain === TESTNET || chain === MAINNET);
  const { account, recipient, amount, nonce, deadline } = input;
  check([account, recipient, amount, nonce, deadline].every((s) => typeof s === 'string' && s.length <= 78));
  check([account, recipient].every((a) => /^0x[\da-fA-F]{40}$/.test(a) && getAddress(a) !== ZeroAddress));
  check(getAddress(account) !== getAddress(recipient));
  check(/^(0|[1-9]\d{0,58})(\.\d{1,18})?$/.test(amount) && parseEther(amount) > 0n);
  check(/^(0|[1-9]\d{0,76})$/.test(nonce) && /^\d{10}$/.test(deadline));
  check(Number(deadline) > now && Number(deadline) <= now + 3600);
  const args = [getAddress(recipient), parseEther(amount), BigInt(nonce), BigInt(deadline)] as const;
  const digest = keccak256(
    AbiCoder.defaultAbiCoder().encode(
      ['bytes32', 'uint256', 'address', 'uint8', 'bytes32', 'address', 'uint256', 'uint256', 'uint256'],
      [
        keccak256(toUtf8Bytes('xKey.XLayer.OKB.v1')),
        chain,
        getAddress(account),
        schemes.indexOf(key.scheme),
        fingerprint(key),
        ...args,
      ]
    )
  );
  return { args, digest };
}

export function qrParts(text: string) {
  check(text.length > 0 && text.length <= MAX_FILE && /^[\x20-\x7e]+$/.test(text));
  const chunks = text.match(/.{1,250}/g)!;
  const id = keccak256(toUtf8Bytes(text));
  return chunks.map((part, i) => JSON.stringify(['xkey-pq-v1', id, i, chunks.length, part]));
}

export function joinParts(lines: string[]) {
  check(lines.length > 0 && lines.length <= Math.ceil(MAX_FILE / 250));
  const parts = new Map<number, string>();
  let id = '';
  for (const line of lines) {
    check(line.length <= 650);
    const frame = JSON.parse(line);
    check(Array.isArray(frame) && frame.length === 5);
    const [tag, hash, index, total, part] = frame;
    check(typeof hash === 'string' && /^0x[0-9a-f]{64}$/.test(hash));
    check(tag === 'xkey-pq-v1' && total === lines.length && (!id || hash === id));
    check(
      Number.isInteger(index) && index >= 0 && index < total && typeof part === 'string' && part.length <= 250
    );
    id = hash;
    parts.set(index, part);
  }
  check(parts.size === lines.length);
  const text = lines.map((_, i) => parts.get(i)).join('');
  check(text.length <= MAX_FILE && keccak256(toUtf8Bytes(text)) === id);
  return text;
}
