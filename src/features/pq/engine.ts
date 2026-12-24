import { assertEntropyQuality } from '../../utils/crypto/entropyUtils';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { getBytes, hexlify, keccak256, toUtf8Bytes } from 'ethers';
import { encryptEnvelope, decryptEnvelope } from '../../utils/crypto/cryptoEnvelope';
import { encryptVaultEnvelope, decryptVaultEnvelope } from '../../utils/crypto/vaultEnvelope';
import { isBackupPasswordAcceptable } from '../../utils/backup/backupPasswordPolicy';
import {
  accountAbi,
  check,
  fingerprint,
  MAX_FILE,
  schemes,
  transferDetails,
  verificationData,
  verifier,
} from './protocol';
import { hashWalletFile } from './walletFile';
import type { Chain, Identity, Scheme, Transfer } from './protocol';

const format = 'xkey-pq-backup-v5';
const vaultFormat = 'xkey-vault-proof-v5';
type Entry = Identity & { seed: string };
type Operation =
  | { op: 'create'; scheme: Scheme }
  | { op: 'restore'; file: string; password: string; expected: string }
  | { op: 'open' | 'proof'; sealed: string }
  | { op: 'backup'; sealed: string; password: string }
  | { op: 'attest'; sealed: string; walletFile: Blob }
  | { op: 'transfer'; sealed: string; transfer: Transfer; chainId: Chain; approvedDigest: string };
export type Job =
  | (Operation & { vault: string; decoy: boolean })
  | { op: 'verify'; file: string; walletFile: Blob; expected: string };
export type Result = { identity: Identity; sealed?: string; backup?: string; packet?: string };

export function algorithm(scheme: Scheme) {
  check(schemes.includes(scheme));
  return scheme === schemes[0] ? ml_dsa65 : slh_dsa_sha2_128s;
}
export function digest(domain: string, data: string) {
  return getBytes(keccak256(toUtf8Bytes(domain + '|' + data)));
}
function sign(entry: Entry, message: Uint8Array) {
  const algo = algorithm(entry.scheme);
  const seed = getBytes(entry.seed);
  check(seed.length === algo.lengths.seed);
  const { publicKey, secretKey } = algo.keygen(seed);
  try {
    check(hexlify(publicKey) === entry.publicKey);
    const signature = algo.sign(message, secretKey);
    check(algo.verify(signature, message, publicKey));
    return signature;
  } finally {
    seed.fill(0);
    secretKey.fill(0);
  }
}

async function recover(job: Extract<Job, { op: 'restore' }>): Promise<Entry> {
  check(job.file.length <= MAX_FILE && /^0x[0-9a-f]{64}$/.test(job.expected));
  const data = JSON.parse(job.file);
  check(Object.keys(data).length === 5);
  const { scheme, publicKey, encrypted, signature } = data;
  check(data.format === format && fingerprint({ scheme, publicKey }) === job.expected);
  check(typeof encrypted === 'string' && typeof signature === 'string');
  const message = digest(format, encrypted);
  check(algorithm(scheme).verify(getBytes(signature), message, getBytes(publicKey)));
  const entry = await decryptEnvelope<Entry & { format: string }>(encrypted, job.password);
  check(
    entry.format === format &&
      entry.scheme === scheme &&
      entry.publicKey === publicKey &&
      typeof entry.seed === 'string'
  );
  return { scheme, publicKey, seed: entry.seed };
}

export async function processJob(job: Job): Promise<Result> {
  if (job.op === 'verify') {
    check(job.file.length <= MAX_FILE && /^0x[0-9a-f]{64}$/.test(job.expected));
    const hash = await hashWalletFile(job.walletFile);
    const data = JSON.parse(job.file);
    check(Object.keys(data).length === 5);
    const { scheme, publicKey, signature } = data;
    check(
      data.format === vaultFormat && data.hash === hash && fingerprint({ scheme, publicKey }) === job.expected
    );
    check(
      typeof signature === 'string' &&
        algorithm(scheme).verify(getBytes(signature), digest(vaultFormat, hash), getBytes(publicKey))
    );
    return { identity: { scheme, publicKey } };
  }
  check(['create', 'restore', 'open', 'proof', 'backup', 'attest', 'transfer'].includes(job.op));
  check(
    typeof job.decoy === 'boolean' && typeof job.vault === 'string' && /^[0-9a-fA-F]{64}$/.test(job.vault)
  );
  const ctx = job.decoy ? 'setting:pq-v5-decoy' : 'setting:pq-v5-main';
  let entry: Entry;
  if (job.op === 'create') {
    check(assertEntropyQuality().ok);
    const algo = algorithm(job.scheme);
    const seed = crypto.getRandomValues(new Uint8Array(algo.lengths.seed!));
    try {
      const pair = algo.keygen(seed);
      entry = { scheme: job.scheme, publicKey: hexlify(pair.publicKey), seed: hexlify(seed) };
      pair.secretKey.fill(0);
    } finally {
      seed.fill(0);
    }
  } else if (job.op === 'restore') {
    entry = await recover(job);
  } else {
    entry = JSON.parse(await decryptVaultEnvelope(job.sealed, job.vault, ctx));
  }
  const identity = { scheme: entry.scheme, publicKey: entry.publicKey };
  const id = fingerprint(identity);
  if (job.op === 'open') return { identity };
  if (job.op === 'attest') {
    const hash = await hashWalletFile(job.walletFile);
    check(/^0x[0-9a-f]{64}$/.test(hash));
    const signature = hexlify(sign(entry, digest(vaultFormat, hash)));
    return {
      identity,
      backup: JSON.stringify({ format: vaultFormat, ...identity, hash, signature }),
    };
  }
  if (job.op === 'backup') {
    check(isBackupPasswordAcceptable(job.password));
    const encrypted = await encryptEnvelope({ format, ...entry }, job.password);
    const signature = hexlify(sign(entry, digest(format, encrypted)));
    return { identity, backup: JSON.stringify({ format, ...identity, encrypted, signature }) };
  }
  if (job.op === 'transfer') {
    check(job.chainId !== undefined);
    const { args, digest: hash } = transferDetails(identity, job.transfer, job.chainId);
    check(job.approvedDigest === hash);
    const signature = sign(entry, getBytes(hash));
    check(Number(job.transfer.deadline) > Math.floor(Date.now() / 1000));
    const data = accountAbi.encodeFunctionData('sendOKB', [...args, entry.publicKey, signature]);
    return {
      identity,
      packet: JSON.stringify({ type: 'xkey-okb-v1', chainId: job.chainId, to: job.transfer.account, data }),
    };
  }
  const message = digest('xkey-pq-proof-v1', id);
  const signature = sign(entry, message);
  if (job.op === 'proof') {
    return {
      identity,
      packet: JSON.stringify({
        type: 'xkey-proof-v1',
        to: verifier[entry.scheme],
        data: verificationData(identity, message, signature),
      }),
    };
  }
  return { identity, sealed: await encryptVaultEnvelope(JSON.stringify(entry), job.vault, ctx) };
}
