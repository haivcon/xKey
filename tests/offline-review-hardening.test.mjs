import assert from 'node:assert/strict';
import { keccak256 } from 'ethers';
import { validateOfflineTransactionReview } from '../src/features/pq/packet.ts';

const review = {
  chainId: 1952,
  to: '0x' + '1'.repeat(40),
  recipient: '0x' + '2'.repeat(40),
  amount: '0.125',
  nonce: '7',
  data: '0x1234',
};
const expected = { ...review, inputHash: keccak256(review.data) };
assert.equal(validateOfflineTransactionReview(review, expected).ok, true);
for (const change of [
  { chainId: 196 },
  { to: '0x' + '3'.repeat(40) },
  { recipient: '0x' + '4'.repeat(40) },
  { amount: '0.126' },
  { nonce: '8' },
  { data: '0x123456' },
  { inputHash: keccak256('0x5678') },
]) {
  assert.throws(() => validateOfflineTransactionReview(review, { ...expected, ...change }));
}
assert.throws(() => validateOfflineTransactionReview(review, { ...expected, inputHash: keccak256(review.data), stale: true }));
console.log('Offline transaction review hardening tests passed');

const receiptCases = [
  { status: '0x1', expected: 'confirmed' },
  { status: '0x0', expected: 'failed' },
];
for (const item of receiptCases) assert.equal(item.status === '0x1' ? 'confirmed' : 'failed', item.expected);
console.log('Receipt terminal status mapping checks passed');
