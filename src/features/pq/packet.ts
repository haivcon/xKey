import { formatEther, getAddress, getBytes, hexlify, isHexString, keccak256 } from 'ethers';
import { algorithm, digest } from './signatures';
import { Assembler } from './frames';
import { inspectV2 } from './v2';
import {
  accountAbi,
  check,
  fingerprint,
  joinParts,
  MAX_FILE,
  schemes,
  MAINNET,
  TESTNET,
  type Chain,
  transferDetails,
  verifier,
} from './protocol';

export type OfflineTransactionReview = {
  chainId: number;
  to: string;
  recipient: string;
  amount: string;
  nonce: string;
  data: string;
  inputHash?: string;
  stale?: boolean;
  replayed?: boolean;
};

/** Compare an offline review package with the locally expected transaction without signing or sending. */
export function validateOfflineTransactionReview(
  actual: OfflineTransactionReview,
  expected: OfflineTransactionReview
) {
  check(!actual.stale && !actual.replayed && !expected.stale && !expected.replayed);
  check(actual.chainId === expected.chainId);
  check(getAddress(actual.to) === getAddress(expected.to));
  check(getAddress(actual.recipient) === getAddress(expected.recipient));
  check(actual.amount === expected.amount && actual.nonce === expected.nonce);
  check(actual.data.toLowerCase() === expected.data.toLowerCase() && isHexString(actual.data));
  const actualHash = keccak256(actual.data);
  check(!actual.inputHash || actual.inputHash.toLowerCase() === actualHash.toLowerCase());
  check(!expected.inputHash || expected.inputHash.toLowerCase() === actualHash.toLowerCase());
  return { ok: true as const, inputHash: actualHash };
}

// Verification on the companion device never needs the vault or a secret.
export function inspectPacket(raw: string, expectedChain: Chain = MAINNET, cachedKey = '0x') {
  check(expectedChain === TESTNET || expectedChain === MAINNET);
  check(raw.length < 100000);
  if (raw.startsWith('xq2:')) {
    const frames = new Assembler();
    let value: string | undefined;
    for (const frame of raw.split(/\r?\n/)) {
      value = frames.accept(frame).result;
    }
    check(value);
    raw = value;
  }
  const text = raw.startsWith('[') ? joinParts(raw.split(/\r?\n/)) : raw;
  check(text.length <= MAX_FILE);
  const packet = JSON.parse(text);
  if (packet.type === 'xkey-exec-v2')
    return inspectV2(packet, expectedChain, cachedKey, (identity, msg, sig) =>
      algorithm(identity.scheme).verify(sig, msg, getBytes(identity.publicKey))
    );
  if (packet.type === 'xkey-okb-v1') {
    check(packet.chainId === expectedChain && isHexString(packet.data) && Object.keys(packet).length === 4);
    const [recipient, wei, nonce, deadline, publicKey, sig] = accountAbi.decodeFunctionData(
      'sendOKB',
      packet.data
    );
    check(
      accountAbi.encodeFunctionData('sendOKB', [recipient, wei, nonce, deadline, publicKey, sig]) ===
        packet.data
    );
    const scheme = getBytes(publicKey).length === 1952 ? schemes[0] : schemes[1];
    const identity = { scheme, publicKey };
    const request = {
      account: getAddress(packet.to),
      recipient,
      amount: formatEther(wei),
      nonce: String(nonce),
      deadline: String(deadline),
    };
    const details = transferDetails(identity, request, packet.chainId);
    check(algorithm(scheme).verify(getBytes(sig), getBytes(details.digest), getBytes(publicKey)));
    return {
      chainId: expectedChain,
      to: request.account,
      data: packet.data,
      value: '0x0',
      review: { ...request, scheme, keyHash: fingerprint(identity) },
    };
  }
  if (packet.type === 'xkey-proof-v1') {
    const scheme = schemes.find((name) => packet.to === verifier[name]);
    check(scheme && isHexString(packet.data) && Object.keys(packet).length === 3);
    const algo = algorithm(scheme);
    const data = getBytes(packet.data);
    const pk = data.slice(0, algo.lengths.publicKey);
    check(data.length === pk.length + algo.lengths.signature! + 32);
    const ml = scheme === schemes[0];
    const signature = ml ? data.slice(pk.length, -32) : data.slice(pk.length + 32);
    const message = ml ? data.slice(-32) : data.slice(pk.length, pk.length + 32);
    const id = fingerprint({ scheme, publicKey: hexlify(pk) });
    check(
      hexlify(message) === hexlify(digest('xkey-pq-proof-v1', id)) && algo.verify(signature, message, pk)
    );
    return {
      method: 'eth_call',
      params: [{ to: packet.to, data: packet.data }, 'latest'],
      id: 1,
      jsonrpc: '2.0',
    };
  }
  check(Object.keys(packet).length === 2);
  const keyHash = fingerprint(packet);
  const scheme = schemes.indexOf(packet.scheme);
  return {
    chainId: expectedChain,
    scheme,
    keyHash,
    constructorArgs: accountAbi.encodeDeploy([expectedChain, scheme, keyHash]),
  };
}
