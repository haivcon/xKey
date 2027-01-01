import assert from 'node:assert/strict';
import { syncWalletBalance } from '../src/features/dashboard/sync.ts';

const wallet = { address: '0x0000000000000000000000000000000000000001', network: 'XLAYER', balance: '12.5', lastSyncedAt: 123 };
const mock = (chainId, balance) => async (method) => method === 'eth_chainId' ? chainId : balance;

assert.equal((await syncWalletBalance(wallet, mock('0xc4', '0x2a'), 456)).wallet.balance, '0.000000');
assert.equal((await syncWalletBalance(wallet, mock('0xc3', '0x2a'), 456)).state, 'error');
assert.deepEqual((await syncWalletBalance(wallet, mock('0xc3', '0x2a'), 456)).wallet, wallet);
assert.equal((await syncWalletBalance(wallet, mock('0xc4', '0xnope'), 456)).state, 'error');
const success = await syncWalletBalance(wallet, mock('0xc4', '0x2a'), 456);
assert.equal(success.wallet.lastSyncedAt, 456);
console.log('Dashboard sync tests passed');
