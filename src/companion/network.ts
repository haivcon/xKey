import {
  Interface,
  ZeroAddress,
  ZeroHash,
  getBytes,
  hexlify,
  isHexString,
  keccak256,
  toBeHex,
  toQuantity,
} from 'ethers';
import {
  check,
  MAINNET,
  schemes,
  MAX_FILE,
  fingerprint,
  verificationData,
  verifier,
  type Scheme,
} from '../features/pq/protocol';
import { algorithm, digest } from '../features/pq/signatures';
import { inspectPacket } from '../features/pq/packet';
import {
  v2,
  token,
  mainnetFactory,
  predict,
  mainnetRouter,
  address,
  factory,
  checkSync,
  describe,
  type Sync,
  type Action,
} from '../features/pq/v2';
import legacy from '../features/pq/legacy-runtime.json';
import code from '../features/pq/bytecode.json';

type Tx = { to: string; data: string; value?: string };
type Wallet = { on?: (event: string, fn: () => void) => void; removeListener?: (event: string, fn: () => void) => void; request: (o: { method: string; params?: unknown[] }) => Promise<unknown> };
declare global {
  interface Window {
    okxwallet?: Wallet;
  }
}
const provider = () => {
  const p = window.okxwallet;
  check(p?.request);
  return p;
};
export async function connect() {
  const wallet = provider();
  const accounts = await wallet.request({ method: 'eth_requestAccounts' });
  check(Array.isArray(accounts));
  if (Number(await wallet.request({ method: 'eth_chainId' })) !== MAINNET)
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: toQuantity(MAINNET) }],
    });
  check(Number(await wallet.request({ method: 'eth_chainId' })) === MAINNET);
  return address(accounts[0]);
}
let sequence = 1;
export async function rpc(method: string, params: unknown[] = []) {
  check(
    [
      'eth_call',
      'eth_getCode',
      'eth_getBalance',
      'eth_blockNumber',
      'eth_getTransactionReceipt',
      'eth_getTransactionByHash',
      'eth_chainId',
      'eth_estimateGas',
    ].includes(method)
  );
  const urls = ['https://rpc.xlayer.tech/', 'https://xlayerrpc.okx.com/'];
  for (let i = 0; i < 5; i++) {
    if (i >= 2) await new Promise((resolve) => setTimeout(resolve, 150 * i));
    const url = urls[i % 2];
    const id = sequence++;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(3200),
      });
      if (!response.ok) continue;
      const reply = await response.json();
      if (reply.id !== id) continue;
      if (reply.error) {
        if (reply.error.code === 3 || /revert/i.test(reply.error.message)) throw new Error('RPC');
        continue;
      }
      return reply.result;
    } catch (e) {
      if (e instanceof Error && e.message === 'RPC') throw e;
    }
  }
  throw Error('RPC unavailable');
}
async function head() {
  check(Number(await rpc('eth_chainId')) === MAINNET);
  const block = await rpc('eth_blockNumber');
  check(isHexString(block));
  return block;
}
export async function read(account: string) {
  const to = address(account);
  const block = await head();
  const [runtime, funds] = await Promise.all([
    rpc('eth_getCode', [to, block]),
    rpc('eth_getBalance', [to, block]),
  ]);
  const balance = BigInt(funds).toString();
  if (runtime === '0x') return { deployed: false as const, balance };
  check(keccak256(runtime) === code.account.runtime);
  const get = async (name: string) =>
    v2.decodeFunctionResult(
      name,
      await rpc('eth_call', [{ to, data: v2.encodeFunctionData(name) }, block])
    )[0];
  const [keyHash, scheme, nonce, epoch, pk, messageNonce] = await Promise.all(
    ['keyHash', 'scheme', 'nonce', 'epoch', 'cachedKey', 'messageNonce'].map(get)
  );
  if (pk !== '0x') check(fingerprint({ scheme: schemes[Number(scheme)], publicKey: pk }) === keyHash);
  return {
    deployed: true as const,
    balance,
    keyHash: String(keyHash),
    scheme: Number(scheme),
    nonce: String(nonce),
    messageNonce: String(messageNonce),
    epoch: String(epoch),
    pk: String(pk),
    cached: pk !== '0x',
  };
}
// Uniswap V2 Router02 and factory from the official X Layer deployment table.
const dex = new Interface([
  'function factory() view returns(address)',
  'function WETH() view returns(address)',
  'function getAmountsOut(uint256,address[]) view returns(uint256[])',
]);
export async function verifyRouter(action: Action) {
  if (!('calls' in action)) return;
  const trades = action.calls.filter((c) => describe(c)?.name.startsWith('swapExactTokensForTokens('));
  if (!trades.length) return;
  const block = await head();
  const factoryAddress = '0xDf38F24fE153761634Be942F9d859f3DBA857E95';
  const query = async (name: string, args: unknown[] = []) =>
    dex.decodeFunctionResult(
      name,
      await rpc('eth_call', [{ to: mainnetRouter, data: dex.encodeFunctionData(name, args) }, block])
    )[0];
  const [routerCode, factoryCode, linked, wrapped] = await Promise.all([
    rpc('eth_getCode', [mainnetRouter, block]),
    rpc('eth_getCode', [factoryAddress, block]),
    query('factory'),
    query('WETH'),
  ]);
  check(keccak256(routerCode) === '0x46990bcfe46cafb2d4039005a7e93899f608d5e4c1259a7c4b364ea82f8d96a0');
  check(keccak256(factoryCode) === '0xbab145d02e7005f0d84c6c1639d39b799b0ea16df99ebbdaf5a14d9da820b4e0');
  check(linked === factoryAddress && wrapped === '0xe538905cf8410324e03A5A23C1c177a474D59b2b');
  for (const trade of trades) {
    check(address(trade.target) === mainnetRouter);
    const [input, minimum, path] = token.decodeFunctionData('swapExactTokensForTokens', trade.data);
    const amounts = await query('getAmountsOut', [input, path]);
    check(amounts.length === path.length && amounts[0] === input && amounts[path.length - 1] >= minimum);
  }
}
export async function sync(
  account: string,
  action: Action,
  scheme: number,
  keyHash: string,
  relay: string
): Promise<Sync> {
  const state = await read(account);
  const request = fromState(account, action, scheme, keyHash, state, relay);
  await verifyRouter(action);
  return request;
}
export function fromState(
  account: string,
  action: Action,
  scheme: number,
  keyHash: string,
  state: Awaited<ReturnType<typeof read>>,
  relay = ZeroAddress
): Sync {
  const info = state.deployed
    ? state
    : { ...state, scheme, keyHash, epoch: '0', nonce: '0', messageNonce: '0', cached: false };
  const s: Sync = {
    type: 'xkey-sync-v1',
    chainId: MAINNET,
    account: address(account),
    relay: action.kind === 'message' || action.kind === 'status' ? ZeroAddress : address(relay),
    scheme: info.scheme,
    keyHash: info.keyHash,
    epoch: info.epoch,
    nonce: info.nonce,
    messageNonce: info.messageNonce,
    cached: info.cached,
    balance: state.balance,
    deployed: state.deployed,
    deadline: String(Math.floor(Date.now() / 1000) + 900),
    action,
  };
  checkSync(s, MAINNET);
  if ('calls' in action) action.calls.forEach(describe);
  return s;
}
export async function deployment(scheme: number, keyHash: string, proof?: string): Promise<Tx> {
  const to = mainnetFactory;
  const block = await head();
  check(keccak256(await rpc('eth_getCode', [to, block])) === code.factory.runtime);
  const args = [scheme, keyHash, ZeroHash];
  const tx = { to, data: factory.encodeFunctionData('predict', args) };
  const expected = predict(to, MAINNET, scheme, keyHash);
  check(factory.decodeFunctionResult('predict', await rpc('eth_call', [tx, block]))[0] === expected);
  if (proof === undefined) return tx;
  const key = proofKey(proof);
  check(key.scheme === scheme && key.keyHash === keyHash.toLowerCase());
  const create = { to, data: factory.encodeFunctionData('create', [...args, key.data]) };
  check((await rpc('eth_getCode', [expected, block])) === '0x');
  check(factory.decodeFunctionResult('create', await rpc('eth_call', [create, block]))[0] === expected);
  return create;
}
export async function simulate(tx: Tx, from?: string) {
  const request = { ...tx, ...(from ? { from: address(from) } : {}) };
  return rpc('eth_call', [request, 'latest']);
}
export async function submit(tx: Tx, from: string, deadline?: string) {
  const wallet = provider();
  check(address(from) === from);
  await head();
  await simulate(tx, from);
  const accounts = await wallet.request({ method: 'eth_accounts' });
  if (!Array.isArray(accounts) || !accounts.length || address(accounts[0]) !== from ||
      Number(await wallet.request({ method: 'eth_chainId' })) !== MAINNET) throw Error('journey.gasMismatch');
  if (deadline && Number(deadline) <= Math.floor(Date.now()/1000)) throw Error('journey.expired');
  const hash = await wallet.request({
    method: 'eth_sendTransaction',
    params: [{ from, ...tx, chainId: toQuantity(MAINNET), value: '0x0' }],
  });
  check(isHexString(hash, 32));
  return hash;
}

export function proofKey(raw: string) {
  const packet = JSON.parse(raw);
  check(packet.type === 'xkey-proof-v1');
  inspectPacket(raw, MAINNET);
  const scheme = schemes.findIndex((s) => verifier[s] === packet.to);
  return {
    scheme,
    keyHash: keccak256(getBytes(packet.data).slice(0, scheme === 0 ? 1952 : 32)),
    data: packet.data,
  };
}
export async function verifyProof(raw: string) {
  const proof = inspectPacket(raw, MAINNET);
  check('params' in proof && proof.params);
  const block = await head();
  check((await rpc('eth_call', [proof.params[0], block])) === toBeHex(1, 32));
  return 'eth_call · #' + BigInt(block) + ' · 0x01';
}
export async function review(raw: string) {
  check(raw.length <= MAX_FILE);
  const packet = JSON.parse(raw);
  if (packet.type === 'xkey-exec-v2') {
    const s = packet.request as Sync;
    checkSync(s, MAINNET);
    const live = await read(s.account);
    check(live.deployed && live.scheme === s.scheme && live.keyHash === s.keyHash && live.epoch === s.epoch);
    if (s.action.kind !== 'message') check(s.nonce === live.nonce);
    if (s.action.kind === 'message' || s.action.kind === 'revokeMessages')
      check(s.messageNonce === live.messageNonce);
    await verifyRouter(s.action);
    if ('calls' in s.action) s.action.calls.forEach(describe);
    const result = inspectPacket(raw, MAINNET, live.pk);
    check('digest' in result && result.data);
    const tx = { to: address(s.account), data: result.data };
    const answer = await simulate(tx, result.message ? undefined : s.relay);
    if (result.message) check(v2.decodeFunctionResult('isValidSignature', answer)[0] === '0x1626ba7e');
    else check(answer === '0x');
    return {
      s: { ...s, nonce: live.nonce, messageNonce: live.messageNonce, balance: live.balance },
      tx,
      message: result.message,
    };
  }
  check(packet.type === 'xkey-okb-v1');
  const parsed = inspectPacket(raw, MAINNET);
  check('review' in parsed && parsed.review && 'recipient' in parsed.review);
  const r = parsed.review,
    to = address(r.account);
  const block = await head();
  const runtime = getBytes('0x' + legacy.code);
  const scheme = schemes.indexOf(r.scheme);
  for (const offset of legacy.scheme) runtime.set(getBytes(toBeHex(scheme, 32)), offset);
  for (const offset of legacy.keyHash) runtime.set(getBytes(r.keyHash), offset);
  check((await rpc('eth_getCode', [to, block])) === hexlify(runtime));
  const tx = { to, data: String(parsed.data) };
  check((await simulate(tx)) === '0x');
  return { tx, legacy: r };
}
export async function demo(scheme: Scheme) {
  const algo = algorithm(scheme);
  const pair = algo.keygen();
  try {
    const identity = { scheme, publicKey: hexlify(pair.publicKey) };
    const message = digest('xkey-sandbox-v1', crypto.randomUUID());
    const sig = algo.sign(message, pair.secretKey);
    check(algo.verify(sig, message, pair.publicKey));
    const tx = { to: verifier[scheme], data: verificationData(identity, message, sig) };
    const block = await head();
    check((await rpc('eth_call', [tx, block])) === toBeHex(1, 32));
    return [scheme, tx.to, '#' + BigInt(block), sig.length + ' B', '0x01'].join(' · ');
  } finally {
    pair.secretKey.fill(0);
  }
}
export function explorer(hash: string) {
  check(isHexString(hash, 32));
  return 'https://web3.okx.com/vi/explorer/xlayer/tx/' + hash;
}
