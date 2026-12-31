import assert from 'node:assert/strict';
import { Interface, ZeroHash, keccak256 } from 'ethers';
import { lookupReceipt } from '../src/companion/receipt.ts';
import { mainnetFactory, predict } from '../src/features/pq/v2.ts';

const hash = '0x' + '9'.repeat(64);
const blockHash = '0x' + '8'.repeat(64);
const key = '0x' + '2'.repeat(64);
const from = '0x' + '1'.repeat(40);
const account = predict(mainnetFactory, 196, 0, key, ZeroHash);
const iface = new Interface([
  'event Created(address indexed account,bytes32 indexed keyHash,uint8 scheme,bytes32 salt)',
]);
const log = {
  ...iface.encodeEventLog('Created', [account, key, 0, ZeroHash]),
  address: mainnetFactory,
  transactionHash: hash,
  blockHash,
};
const mined = { from, to: mainnetFactory, blockHash, blockNumber: '0x10' };
const good = {
  ...mined,
  transactionHash: hash,
  status: '0x1',
  gasUsed: '0x64',
  effectiveGasPrice: '0x2',
  l1Fee: '0x1',
  logs: [log],
};
const tx = { ...mined, hash, chainId: '0xc4', value: '0x0', input: '0xabcd' };
const sent = { hash, target: mainnetFactory, sender: from, inputHash: keccak256(tx.input) };
const original = globalThis.fetch;
let receipt = null;
globalThis.fetch = async (_, options) => {
  const { method, id } = JSON.parse(options.body);
  const result = { eth_getTransactionByHash: tx, eth_chainId: '0xc4', eth_getTransactionReceipt: receipt }[
    method
  ];
  return Response.json({ id, result });
};
try {
  assert.equal(await lookupReceipt(hash), null);
  receipt = good;
  const result = await lookupReceipt(hash, sent);
  assert.equal(result.created.account, account);
  assert.equal(result.feeOKB, '0.000000000000000201');
  await assert.rejects(lookupReceipt(hash, { ...sent, inputHash: ZeroHash }));
  for (const bad of [
    { blockHash: ZeroHash },
    { transactionHash: ZeroHash },
    { status: '0x3' },
    { logs: [{ ...log, removed: true }] },
    { logs: [{ ...log, topics: [log.topics[0], log.topics[1], ZeroHash] }] },
  ]) {
    receipt = { ...good, ...bad };
    await assert.rejects(lookupReceipt(hash));
  }
  receipt = { ...good, status: '0x0' };
  const failure = await lookupReceipt(hash);
  assert.equal(failure.success, false);
  assert.equal(failure.created, undefined);
  console.log('Receipt checks passed');
} finally {
  globalThis.fetch = original;
}
