import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getBytes } from 'ethers';
import { hashWalletFile } from '../src/features/pq/walletFile.ts';
import { createPortableBackupText, parseEncryptedBackupText } from '../src/utils/backup/backupUtils.ts';
import { inspectPacket } from '../src/features/pq/packet.ts';
import { processJob } from '../src/features/pq/engine.ts';
import {
  fingerprint,
  schemes,
  qrParts,
  joinParts,
  transferDetails,
  accountAbi,
  verifier,
} from '../src/features/pq/protocol.ts';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';

const vault = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('base64') + '2B!';
const base = { vault, decoy: false };
const original = [
  { name: 'Existing', address: '0x' + '3'.repeat(40), pqPrepared: true, pqReserveId: 'legacy' },
];
const v4 = await createPortableBackupText(original, null, password);
const walletFile = new Blob([v4]);
const hash = await hashWalletFile(walletFile);
assert.match(hash, /^0x[0-9a-f]{64}$/);
for (const bad of [
  v4.replace('xkey-encrypted', 'fake-encrypted'),
  v4.replace('BEGIN XKEY HEADER', 'BAD'),
  v4.replace('AES-256-GCM', 'AES-256-GCN'),
  v4.replace(/(BEGIN XKEY HEADER-----\n)./, '$1!'),
]) {
  assert.notEqual(bad, v4);
  await assert.rejects(hashWalletFile(new Blob([bad])));
}
await assert.rejects(hashWalletFile(new Blob(['not a backup'])));
const transfer = {
  account: '0x' + '1'.repeat(40),
  recipient: '0x' + '2'.repeat(40),
  amount: '0.125',
  nonce: '0',
  deadline: String(Math.floor(Date.now() / 1000) + 900),
};
for (const scheme of schemes) {
  const ml = scheme === schemes[0];
  const { identity, sealed } = await processJob({ ...base, op: 'create', scheme });
  const expected = fingerprint(identity);
  const key = { ...base, sealed };
  assert(!sealed.includes(identity.publicKey));
  assert.equal(JSON.parse(sealed).cipher, 'AES-256-GCM');
  await assert.rejects(processJob({ ...key, op: 'open', decoy: true }));
  await assert.rejects(processJob({ ...key, op: 'open', vault: '' }));
  await assert.rejects(processJob({ ...key, op: 'backup', password: '123' }));
  const { backup: file } = await processJob({ ...key, op: 'backup', password });
  const restore = { ...base, op: 'restore', file, password, expected };
  for (const invalid of [
    { expected: '0x' + '0'.repeat(64) },
    { password: 'bad' },
    { file: '{}' },
    { file: JSON.stringify({ ...JSON.parse(file), encrypted: 'changed' }) },
  ]) {
    await assert.rejects(processJob({ ...restore, ...invalid }));
  }
  const recovered = await processJob({ ...restore, vault: randomBytes(32).toString('hex') });
  assert.equal(fingerprint(recovered.identity), expected);
  const { backup: sidecar } = await processJob({ ...key, op: 'attest', walletFile });
  const verify = { op: 'verify', expected, file: sidecar, walletFile };
  assert.equal(fingerprint((await processJob(verify)).identity), expected);
  await assert.rejects(processJob({ ...verify, walletFile: new Blob([v4 + '\n']) }));
  await assert.rejects(processJob({ ...verify, expected: '0x' + '0'.repeat(64) }));
  await assert.rejects(processJob({ ...verify, file }));
  await assert.rejects(processJob({ ...restore, file: sidecar }));
  assert.deepEqual((await parseEncryptedBackupText(v4, '', password)).wallets, original);
  const { packet } = await processJob({ ...key, op: 'proof' });
  const proof = JSON.parse(packet);
  assert.equal(proof.to, verifier[scheme]);
  const bytes = getBytes(proof.data);
  assert.equal(bytes.length, ml ? 5293 : 7920);
  const pk = bytes.slice(0, ml ? 1952 : 32);
  const msg = ml ? bytes.slice(-32) : bytes.slice(32, 64);
  const sig = ml ? bytes.slice(1952, -32) : bytes.slice(64);
  const algo = ml ? ml_dsa65 : slh_dsa_sha2_128s;
  assert(algo.verify(sig, msg, pk));
  msg[0] ^= 1;
  assert(!algo.verify(sig, msg, pk));
  const request = {
    ...key,
    op: 'transfer',
    chainId: 1952,
    transfer,
    approvedDigest: transferDetails(identity, transfer, 1952).digest,
  };
  await assert.rejects(processJob({ ...request, approvedDigest: undefined }));
  await assert.rejects(processJob({ ...request, chainId: 196 }));
  await assert.rejects(processJob({ ...request, transfer: { ...transfer, amount: '1' } }));
  const response = await processJob(request);
  const tx = JSON.parse(response.packet);
  assert.equal(tx.chainId, 1952);
  assert.equal(tx.to, transfer.account);
  const decoded = accountAbi.decodeFunctionData('sendOKB', tx.data);
  assert.equal(decoded[1], 125000000000000000n);
  assert.equal(decoded[4], identity.publicKey);
  const valid = (input) =>
    algo.verify(getBytes(decoded[5]), getBytes(transferDetails(identity, input,1952).digest), pk);
  assert(valid(transfer));
  assert.throws(() => transferDetails(identity, transfer, 1));
  assert.throws(() => transferDetails(identity, transfer, 1952, Number(transfer.deadline)));
  assert.throws(() => transferDetails(identity, transfer, 1952, Number(transfer.deadline) - 3601));
  assert(!algo.verify(getBytes(decoded[5]), getBytes(transferDetails(identity, transfer, 196).digest), pk));
  assert(!valid({ ...transfer, nonce: '1' }));
  assert(!valid({ ...transfer, amount: '1' }));
  for (const change of [
    { deadline: '1000000000' },
    { amount: '0' },
    { nonce: '-1' },
    { recipient: 'junk' },
    { recipient: transfer.account },
  ]) {
    assert.throws(() => transferDetails(identity, { ...transfer, ...change }));
  }
  assert.equal(inspectPacket(JSON.stringify(identity)).keyHash, expected);
  assert.equal(inspectPacket(packet).params[0].data, proof.data);
  assert.throws(() => inspectPacket(JSON.stringify({ ...proof, data: '0x' })));
  assert.throws(() => inspectPacket(JSON.stringify({ ...tx, to: '0x' + '4'.repeat(40) })));
  assert.throws(() => inspectPacket(JSON.stringify({ ...tx, chainId: 196 })));
  const main = await processJob({
    ...key,
    op: 'transfer',
    chainId: 196,
    transfer,
    approvedDigest: transferDetails(identity, transfer, 196).digest,
  });
  assert.throws(() => inspectPacket(main.packet,1952));
  assert.equal(inspectPacket(main.packet).chainId,196);
  assert.throws(() => inspectPacket(response.packet, 196));
  assert.throws(() => inspectPacket(JSON.stringify({ ...tx, chainId: 196 }), 196));
  assert.equal(inspectPacket(main.packet, 196).review.keyHash, expected);
  assert.equal(inspectPacket(JSON.stringify(identity), 196).chainId, 196);
  const frames = qrParts(response.packet);
  assert.equal(inspectPacket(frames.join('\n'),1952).review.keyHash, expected);
  assert.equal(joinParts([...frames].reverse()), response.packet);
  assert.throws(() => joinParts(frames.slice(1)));
  assert.throws(() => joinParts([frames[1], ...frames.slice(1)]));
  console.log(scheme, 'offline checks passed');
}

// Use a throwaway Preferences backend and keep all pre-existing records intact.
const storage = Object.create(null);
Object.defineProperties(storage, {
  getItem: { value: (k) => storage[k] ?? null },
  setItem: {
    value: (k, v) => {
      storage[k] = v;
    },
  },
});
globalThis.window = { localStorage: storage };
const { addKey, hasPQKeys, listKeys, readKey } = await import('../src/features/pq/keyStore.ts');
const existing = ['xkey_wallets', 'xkey_decoy_wallets', 'xkey_pq_reserves_v1', 'xkey_autolock_ms'].map(
  (k) => 'CapacitorStorage.' + k
);
for (const key of existing) storage[key] = 'preserve';
assert.equal(await hasPQKeys(), false);
const decoy = await addKey(true, 'decoy-sealed');
assert(await hasPQKeys());
assert.deepEqual(await listKeys(false), []);
const first = await addKey(false, 'main-original');
const second = await addKey(false, 'main-restored');
assert.notEqual(first, second);
assert.equal(await readKey(false, first), 'main-original');
assert.equal(await readKey(false, second), 'main-restored');
assert.deepEqual(await listKeys(true), [decoy]);
await assert.rejects(readKey(true, first));
await assert.rejects(readKey(false, decoy));
for (const key of existing) assert.equal(storage[key], 'preserve');
console.log('PQ storage isolation checks passed');
