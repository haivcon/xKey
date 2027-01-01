import { isHexString, parseEther, MaxUint256, ZeroAddress } from 'ethers';
import { check, MAINNET } from '../features/pq/protocol';
import { address, mainnetFactory } from '../features/pq/v2';
import type { Submission } from './receipt';

export type Activity = Submission & { account: string; state: 'submitted' | 'success' | 'failed' };
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const scope = (sender: string) => `xkey-companion.activity.v1.${MAINNET}.${mainnetFactory}.${address(sender)}`;

// Never spread a transaction or packet into persistent storage.
function publicFields({ sender, target, hash, inputHash, account, state }: Activity): Activity {
  check(isHexString(hash, 32) && isHexString(inputHash, 32));
  check(address(target) === address(mainnetFactory) || address(target) === address(account));
  check(['submitted', 'success', 'failed'].includes(state));
  return { sender: address(sender), account: address(account), target: address(target), hash, inputHash, state };
}

export function loadActivity(sender: string, storage?: Store): Activity[] | null {
  try {
    const raw = (storage ?? localStorage).getItem(scope(sender));
    if (raw === null) return [];
    check(raw.length <= 20000);
    const rows = JSON.parse(raw);
    check(Array.isArray(rows) && rows.length <= 32);
    return rows.map(row => {
      const item = publicFields(row);
      check(item.sender === address(sender));
      return item;
    });
  } catch { return null; }
}

export function recordActivity(row: Activity, storage?: Store) {
  try {
    const item = publicFields(row);
    const rows = loadActivity(item.sender, storage);
    if (!rows) return false;
    const other = rows.filter(v => v.hash.toLowerCase() !== item.hash.toLowerCase());
    if (other.length >= 32) {
      const index = other.map(v => v.state !== 'submitted').lastIndexOf(true);
      if (index < 0) return false;
      other.splice(index, 1);
    }
    const key = scope(item.sender), value = JSON.stringify([item, ...other]);
    const store = storage ?? localStorage;
    store.setItem(key, value);
    return store.getItem(key) === value;
  } catch { return false; }
}

export function remaining(request: { deadline: string }, now: number) {
  return Math.max(0, Number(request.deadline) - now);
}

export function okbError(target: string, amount: string) {
  try { check(address(target) !== ZeroAddress); } catch { return 'journey.invalidRecipient'; }
  try {
    check(/^\d+(?:\.\d{1,18})?$/.test(amount));
    const value = parseEther(amount);
    check(value > 0n && value <= MaxUint256);
    return '';
  } catch { return 'journey.invalidAmount'; }
}
