import { Interface, formatEther, getAddress, isHexString, keccak256 } from 'ethers';
import { check, MAINNET, schemes } from '../features/pq/protocol';
import { mainnetFactory, predict } from '../features/pq/v2';
import { rpc } from './network';

const events = new Interface([
  'event Created(address indexed account,bytes32 indexed keyHash,uint8 scheme,bytes32 salt)',
]);
export type Submission = { hash: string; sender: string; target: string; inputHash: string };

function quantity(value: unknown) {
  check(typeof value === 'string' && /^0x[0-9a-f]{1,64}$/i.test(value));
  return BigInt(value);
}
export async function lookupReceipt(hash: string, expected?: Submission) {
  check(isHexString(hash, 32) && quantity(await rpc('eth_chainId')) === BigInt(MAINNET));
  const r = await rpc('eth_getTransactionReceipt', [hash]);
  if (r === null) return null;
  check(r.transactionHash.toLowerCase() === hash.toLowerCase() && isHexString(r.blockHash, 32));
  check(r.status === '0x1' || r.status === '0x0');
  const tx = await rpc('eth_getTransactionByHash', [hash]);
  check(
    tx.hash === r.transactionHash &&
      tx.blockHash === r.blockHash &&
      tx.blockNumber === r.blockNumber &&
      quantity(tx.chainId) === BigInt(MAINNET) &&
      getAddress(tx.from) === getAddress(r.from) &&
      getAddress(tx.to) === getAddress(r.to)
  );
  const sender = getAddress(r.from),
    target = getAddress(r.to);
  const inputHash = keccak256(tx.input);
  if (expected)
    check(
      expected.hash === hash &&
        getAddress(expected.sender) === sender &&
        getAddress(expected.target) === target &&
        expected.inputHash === inputHash &&
        quantity(tx.value) === 0n
    );
  const success = r.status === '0x1';
  let created;
  if (success && target === getAddress(mainnetFactory)) {
    const logs = r.logs.filter(
      (l: { address: string; topics: string[] }) =>
        getAddress(l.address) === target && l.topics[0] === events.getEvent('Created')!.topicHash
    );
    check(logs.length <= 1);
    if (logs.length) {
      const log = logs[0];
      check(!log.removed && log.transactionHash === r.transactionHash && log.blockHash === r.blockHash);
      const args = events.parseLog(log)!.args;
      const scheme = Number(args.scheme);
      check(predict(mainnetFactory, MAINNET, scheme, args.keyHash, args.salt) === args.account);
      created = { account: String(args.account), scheme: schemes[scheme], keyHash: String(args.keyHash) };
    }
  }
  const gas = quantity(r.gasUsed),
    price = quantity(r.effectiveGasPrice);
  const fee = gas * price + quantity(r.l1Fee ?? '0x0');
  return {
    chainId: MAINNET,
    hash,
    success,
    block: quantity(r.blockNumber).toString(),
    blockHash: r.blockHash,
    sender,
    target,
    created,
    gasUsed: gas.toString(),
    effectiveGasPriceWei: price.toString(),
    feeOKB: formatEther(fee),
    outerValueOKB: formatEther(quantity(tx.value)),
    inputHash,
    receipt: r,
  };
}
export type Receipt = NonNullable<Awaited<ReturnType<typeof lookupReceipt>>>;
