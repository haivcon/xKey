import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { createRequire } from 'node:module';
import { review, submit, connect } from '../src/companion/network.ts';
import { Interface, getBytes, hexlify, id, ZeroHash, keccak256 } from 'ethers';
import {
  factory,
  v2,
  predict,
  approval,
  token,
  mainnetRouter,
  nft721,
  nft1155,
} from '../src/features/pq/v2.ts';

import { processJob, algorithm } from '../src/features/pq/engine.ts';
import { inspectPacket } from '../src/features/pq/packet.ts';
import { animatedFrames, Assembler } from '../src/features/pq/frames.ts';
import { fingerprint, schemes, verifier, verificationData, qrParts } from '../src/features/pq/protocol.ts';
import { rpc } from './simulation.mjs';
const require = createRequire(import.meta.url);
const code = require('../src/features/pq/bytecode.json');
const { createBlock } = require('@ethereumjs/block');
const { createVM } = require('@ethereumjs/vm');
const { createCustomCommon, Mainnet } = require('@ethereumjs/common');
const { createAddressFromString } = require('@ethereumjs/util');
const common = createCustomCommon({ chainId: 196 }, Mainnet, { hardfork: 'cancun' });
const vm = await createVM({
  common,
  evmOpts: {
    customPrecompiles: schemes.map((name, i) => ({
      address: verifier[name],
      function: ({ data }) => {
        const ok = i
          ? algorithm(name).verify(data.slice(64), data.slice(32, 64), data.slice(0, 32))
          : algorithm(name).verify(data.slice(1952, 5261), data.slice(5261), data.slice(0, 1952));
        const returnValue = new Uint8Array(32);
        returnValue[31] = Number(ok);
        return { returnValue, executionGasUsed: 30000n };
      },
    })),
  },
});
const now = Math.floor(Date.now() / 1000);
const block = createBlock({ header: { timestamp: BigInt(now) } }, { common });
const recipient = '0x' + '4'.repeat(40);
const run = async (to, data, fail = false, at = block, relay = recipient) => {
  const output = await vm.evm.runCall({
    gasLimit: 12000000n,
    caller: createAddressFromString(relay),
    block: at,
    to,
    data: getBytes(data),
  });
  assert.equal(
    !!output.execResult.exceptionError,
    fail,
    output.execResult.exceptionError?.error || 'expected revert'
  );
  return output;
};
const deploy = (await run(undefined, code.factory.creation)).createdAddress;
assert.equal(keccak256(await vm.stateManager.getCode(deploy)), code.factory.runtime);

const call = { target: recipient, value: '2', data: '0x' };
for (const [scheme, name] of schemes.entries()) {
  const base = { vault: randomBytes(32).toString('hex'), decoy: false };
  const { sealed, identity } = await processJob({ ...base, op: 'create', scheme: name });
  const keyHash = fingerprint(identity);
  const receiver = new Interface([
    'function onERC721Received(address,address,uint256,bytes) returns(bytes4)',
    'function onERC1155Received(address,address,uint256,uint256,bytes) returns(bytes4)',
  ]);

  const proofData = JSON.parse((await processJob({ ...base, sealed, op: 'proof' })).packet).data;
  await run(deploy, factory.encodeFunctionData('create', [scheme, keyHash, ZeroHash, '0x']), true);
  const account = predict(deploy.toString(), 196, scheme, keyHash);
  const output = await run(
    deploy,
    factory.encodeFunctionData('create', [scheme, keyHash, ZeroHash, proofData])
  );
  assert.equal(factory.decodeFunctionResult('create', output.execResult.returnValue)[0], account);
  const to = createAddressFromString(account);
  const runtime = hexlify(await vm.stateManager.getCode(to));
  assert.equal(keccak256(runtime), code.account.runtime);
  await vm.evm.runCall({ to, block, skipBalance: true, value: 30n });
  const getter = async (method) =>
    v2.decodeFunctionResult(method, (await run(to, v2.encodeFunctionData(method))).execResult.returnValue)[0];
  for (const [name, args, selector] of [
    ['onERC721Received', [recipient, recipient, 1, '0x'], '0x150b7a02'],
    ['onERC1155Received', [recipient, recipient, 2, 1, '0x'], '0xf23a6e61'],
  ]) {
    const result = await run(to, receiver.encodeFunctionData(name, args));
    assert.equal(receiver.decodeFunctionResult(name, result.execResult.returnValue)[0], selector);
  }
  // Exercise the real Companion against the disposable EVM. Never call a real wallet.
  const packets = [];
  async function browser(packet, expected, stale = false) {
    const saved = globalThis.fetch;
    const calls = [];
    let active = recipient,
      network = '0xc4';
    globalThis.window = {
      okxwallet: {
        request: async ({ method, params }) => {
          if (method === 'eth_chainId') return network;
          if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [active];
          assert.equal(method, 'eth_sendTransaction');
          calls.push(params[0]);
          return id('mock');
        },
      },
    };
    globalThis.fetch = async (_, opts) => {
      const { id, method, params } = JSON.parse(opts.body);
      let result;
      if (method === 'eth_chainId') result = '0xc4';
      else if (method === 'eth_blockNumber') result = '0x01';
      else if (method === 'eth_getBalance') result = '0x1e';
      else if (method === 'eth_getCode') result = runtime;
      else {
        assert.equal(method, 'eth_call');
        assert.equal(params[0].to, account);
        await vm.stateManager.checkpoint();
        try {
          result = hexlify((await run(to, params[0].data)).execResult.returnValue);
        } finally {
          await vm.stateManager.revert();
        }
      }
      return { ok: true, json: async () => ({ id, result }) };
    };
    try {
      if (stale) {
        await assert.rejects(review(packet));
        return;
      }
      assert.equal(await connect(), recipient);
      const reviewed = await review(packet);
      assert.equal(reviewed.tx.data, expected);
      if (reviewed.message) return;
      network = '0x1';
      await assert.rejects(submit(reviewed.tx, recipient));
      network = '0xc4';
      active = account;
      await assert.rejects(submit(reviewed.tx, recipient));
      assert.equal(calls.length, 0);
      active = recipient;
      assert.equal(await submit(reviewed.tx, recipient), id('mock'));
      assert.deepEqual(calls, [
        { from: recipient, to: account, data: expected, chainId: '0xc4', value: '0x0' },
      ]);
    } finally {
      globalThis.fetch = saved;
      delete globalThis.window;
    }
  }
  const sign = async (action, nonce, cached = false, nextSealed, payer = recipient) => {
    const request = {
      type: 'xkey-sync-v1',
      chainId: 196,
      scheme,
      keyHash,
      relay: ['status', 'message'].includes(action.kind) ? '0x' + '0'.repeat(40) : payer,
      account,
      nonce: String(nonce),
      messageNonce: String(await getter('messageNonce')),
      epoch: '0',
      balance: '30',
      cached,
      deployed: true,
      deadline: String(now + 900),
      action,
    };
    assert.throws(() => approval({ ...request, action: { kind: 'status' } }, identity, 196));
    const approvedDigest = approval(request, identity, 196);
    const job = { ...base, op: 'execute', sealed, nextSealed, chainId: 196, request, approvedDigest };
    if (action.kind === 'rotate') {
      await assert.rejects(processJob({ ...job, nextSealed: undefined }));
      await assert.rejects(processJob({ ...job, nextSealed: sealed }));
    }
    if (nonce === 0) await assert.rejects(processJob({ ...job, approvedDigest: ZeroHash }));
    const { packet } = await processJob(job);
    const frames = animatedFrames(packet);
    const legacy = new Assembler();
    const old = qrParts(packet);
    legacy.accept(old[0]);
    assert.throws(() => legacy.accept(frames[0]));
    assert.equal(
      old
        .reverse()
        .map((line) => legacy.accept(line))
        .at(-1).result,
      packet
    );
    const assembler = new Assembler();
    assembler.accept(frames.at(-1));
    assert.throws(() => assembler.accept(animatedFrames('{"type":"other"}')[0]));
    let restored;
    for (const f of [...frames].reverse()) restored = assembler.accept(f);
    assert.equal(restored.result, packet);
    const missing = new Assembler();
    for (const f of frames.slice(1)) restored = missing.accept(f);
    assert.equal(restored.result, packet);
    packets.push(packet);
    assert.throws(() => inspectPacket(packet, 1952));
    const pk = await getter('cachedKey');
    const result = inspectPacket(frames.join('\n'), 196, pk);
    assert.equal(approvedDigest, result.digest);
    if (cached) assert.equal(JSON.parse(packet).pk, '0x');
    console.log(name, action.kind, frames.length + ' frames', getBytes(result.data).length + ' bytes');
    return result.data;
  };
  const first = await sign({ kind: 'execute', calls: [call] }, 0, scheme === 0);
  await run(to, v2.encodeFunctionData('cacheKey', [identity.publicKey]), true);
  await run(to, v2.encodeFunctionData('cacheKey', ['0x' + '00'.repeat(1952)]), true);
  for (const main of [true, false]) {
    if (!process.argv.includes(main ? '--mainnet' : '--testnet')) continue;
    const chainId = main ? 196 : 1952;
    const b = await rpc(main, 'eth_blockNumber');
    assert.equal(Number(await rpc(main, 'eth_chainId')), chainId);
    const request = { ...JSON.parse(packets[0]).request, chainId };
    const { packet } = await processJob({
      ...base,
      op: 'execute',
      sealed,
      request,
      chainId,
      approvedDigest: approval(request, identity, chainId),
    });
    const data = inspectPacket(packet, chainId, identity.publicKey).data;
    const pointer = await getter('pointer');
    const overrides = {
      [account]: {
        balance: '0x1e',
        code: runtime,
        state: {
          [ZeroHash]: '0x' + (pointer.slice(2) + String(scheme).padStart(2, '0')).padStart(64, '0'),
          ['0x' + '1'.padStart(64, '0')]: keyHash,
        },
      },
    };
    if (scheme === 0)
      overrides[pointer] = { code: hexlify(await vm.stateManager.getCode(createAddressFromString(pointer))) };
    assert.equal(await rpc(main, 'eth_call', [{ from: recipient, to: account, data }, b, overrides]), '0x');
    console.log(chainId, 'V2 read-only simulation passed', Number(b));
    if (main) {
      const wrapped = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
      const path = [wrapped, '0x74b7F16337b8972027F6196A17a631aC6dE26d22'];
      const dex = new Interface(['function getAmountsOut(uint256,address[]) view returns(uint256[])']);
      const input = 10000000000000n;
      const quote = dex.decodeFunctionResult(
        'getAmountsOut',
        await rpc(true, 'eth_call', [
          { to: mainnetRouter, data: dex.encodeFunctionData('getAmountsOut', [input, path]) },
          b,
        ])
      )[0][1];
      assert(quote > 0n);
      overrides[account].balance = '0x' + input.toString(16);
      const probe = async (minimum) => {
        const calls = [
          { target: wrapped, value: String(input), data: '0x' },
          { target: wrapped, value: '0', data: token.encodeFunctionData('approve', [mainnetRouter, input]) },
          {
            target: mainnetRouter,
            value: '0',
            data: token.encodeFunctionData('swapExactTokensForTokens', [
              input,
              minimum,
              path,
              account,
              now + 800,
            ]),
          },
        ];
        const data = await sign({ kind: 'batch', calls }, 0, scheme === 0);
        return rpc(true, 'eth_call', [{ from: recipient, to: account, data }, b, overrides]);
      };
      assert.equal(await probe(quote), '0x');
      assert.equal(await probe(quote + 1n), 'revert');
      console.log(
        name,
        'X Layer Router02 WOKB -> USDC, exact quote and minimum rejection',
        Number(b),
        String(quote)
      );
    }
  }
  // Authorization must bind the exact call, account, deadline and nonce.
  const [item, auth] = v2.decodeFunctionData('execute', first);
  const wrongTarget = { target: '0x' + '5'.repeat(40), value: item.value, data: item.data };
  await run(to, v2.encodeFunctionData('execute', [wrongTarget, auth]), true);
  await run(to, v2.encodeFunctionData('execute', [{ ...call, value: '1' }, auth]), true);
  const beforeWindow = createBlock({ header: { timestamp: auth.deadline - 3601n } }, { common });
  await run(to, first, true, beforeWindow);
  const expired = createBlock({ header: { timestamp: auth.deadline } }, { common });
  await run(to, first, true, expired);
  const otherSalt = id('second-account');
  const another = await run(
    deploy,
    factory.encodeFunctionData('create', [scheme, keyHash, otherSalt, proofData])
  );
  const other = createAddressFromString(
    factory.decodeFunctionResult('create', another.execResult.returnValue)[0]
  );
  await vm.evm.runCall({ to: other, block, skipBalance: true, value: 30n });
  await run(other, first, true);
  assert.equal(await getter('nonce'), 0n);
  assert.equal(await getter('cachedKey'), scheme === 0 ? identity.publicKey : '0x');
  await run(to, first, true, block, '0x' + '9'.repeat(40));
  assert.equal(await getter('nonce'), 0n);
  const readdressed = JSON.parse(packets[0]);
  readdressed.request.relay = '0x' + '9'.repeat(40);
  assert.throws(() => inspectPacket(JSON.stringify(readdressed), 196, identity.publicKey));
  await browser(packets[0], first);
  await run(to, first);
  await browser(packets[0], first, true);
  await run(to, first, true);
  assert.equal(await getter('cachedKey'), scheme === 0 ? identity.publicKey : '0x');
  const cache = scheme === 0;
  const msg = await sign({ kind: 'message', hash: id('test') }, 1, cache);
  const savedMessage = packets.at(-1);
  await browser(savedMessage, msg);
  const valid = async () =>
    v2.decodeFunctionResult('isValidSignature', (await run(to, msg)).execResult.returnValue)[0];
  assert.equal(await valid(), '0x1626ba7e');
  const [, envelope] = v2.decodeFunctionData('isValidSignature', msg);
  for (const [hash, sig] of [
    [id('other'), envelope],
    [id('test'), '0x'],
  ]) {
    const invalid = v2.encodeFunctionData('isValidSignature', [hash, sig]);
    assert.equal(
      v2.decodeFunctionResult('isValidSignature', (await run(to, invalid)).execResult.returnValue)[0],
      '0xffffffff'
    );
  }
  const tooEarly = createBlock({ header: { timestamp: BigInt(now - 3000) } }, { common });
  const early = await run(to, msg, false, tooEarly);
  assert.equal(v2.decodeFunctionResult('isValidSignature', early.execResult.returnValue)[0], '0xffffffff');
  const expiredMessage = await run(to, msg, false, expired);
  assert.equal(
    v2.decodeFunctionResult('isValidSignature', expiredMessage.execResult.returnValue)[0],
    '0xffffffff'
  );
  assert.equal(await getter('nonce'), 1n);
  const batch = await sign({ kind: 'batch', calls: [call, call] }, 1, cache);
  await browser(packets.at(-1), batch);
  await run(to, batch);
  assert.equal(await getter('nonce'), 2n);
  assert.equal(await valid(), '0x1626ba7e');
  await browser(savedMessage, msg);
  await vm.stateManager.checkpoint();
  const revoke = await sign({ kind: 'revokeMessages' }, 2, cache);
  await browser(packets.at(-1), revoke);
  const forged = JSON.parse(packets.at(-1));
  forged.request.messageNonce = '1';
  assert.throws(() => inspectPacket(JSON.stringify(forged), 196, identity.publicKey));
  await run(to, revoke, true, block, '0x' + '9'.repeat(40));
  assert.equal(await getter('messageNonce'), 0n);
  await run(to, revoke);
  assert.equal(await getter('nonce'), 3n);
  assert.equal(await getter('messageNonce'), 1n);
  assert.equal(await valid(), '0xffffffff');
  await browser(savedMessage, msg, true);
  await run(to, revoke, true);
  const renewed = await sign({ kind: 'message', hash: id('test') }, 3, cache);
  await browser(packets.at(-1), renewed);
  await vm.stateManager.revert();
  assert.equal(await valid(), '0x1626ba7e');
  console.log(name, 'independent ERC-1271 lifetime, revocation, replay and renewal passed');
  const bad = await sign({ kind: 'batch', calls: [call, { ...call, value: '200' }] }, 2, cache);
  await run(to, bad, true);
  assert.equal(await getter('nonce'), 2n);
  const target = '0x' + '6'.repeat(40);
  const targetAddress = createAddressFromString(target);
  const erc = await sign(
    {
      kind: 'execute',
      calls: [{ target, value: '0', data: token.encodeFunctionData('transfer', [recipient, 7n]) }],
    },
    2,
    cache
  );
  await vm.stateManager.putCode(targetAddress, getBytes('0x600060005260206000f3'));
  await run(to, erc, true);
  await vm.stateManager.putCode(targetAddress, getBytes('0x600160005260206000f3'));
  await run(to, erc);
  // Exercise the account policy separately from the offline UI checks.
  const router = mainnetRouter,
    outToken = '0x' + '8'.repeat(40);
  const grant = { target, value: '0', data: token.encodeFunctionData('approve', [router, 5]) };
  const trade = {
    target: router,
    value: '0',
    data: token.encodeFunctionData('swapExactTokensForTokens', [
      5,
      3,
      [target, outToken],
      account,
      now + 800,
    ]),
  };
  const nft = (sig, ...args) => ({ target, value: '0', data: token.encodeFunctionData(sig, args) });
  for (const calls of [
    [nft(nft721, recipient, account, 9)],
    [nft(nft721, account, account, 9)],
    [nft(nft721, account, target, 9)],
    [nft(nft1155, account, recipient, 11, 0, '0x')],
    [nft(nft1155, account, recipient, 11, 4, '0xff')],
    [grant],
    [{ ...grant, data: '0x12345678' }],
    [grant, call],
    [grant, { ...trade, target: recipient }],
    [
      { ...grant, data: token.encodeFunctionData('approve', [recipient, 5]) },
      { ...trade, target: recipient },
    ],
    [{ ...grant, data: token.encodeFunctionData('approve', [router, 2n ** 256n - 1n]) }, trade],
    [{ ...grant, data: token.encodeFunctionData('mint(address)', [recipient]) }],
  ]) {
    await assert.rejects(sign({ kind: 'batch', calls }, 3, cache));
  }
  {
    const solc = require('solc');
    const src = `pragma solidity 0.8.30;
    contract CallbackAsset {
      bytes private pending;
      function prepare(bytes calldata command) external {pending=command;}
      function transfer(address,uint256) external returns(bool){
        (bool nested,) = msg.sender.call(pending);
        require(!nested);
        return true;
      }
    }
    contract Collectibles {
      address public owner;
      mapping(address=>uint) public units;
      function issue(address account) external {owner=account;units[account]=6;}
      function safeTransferFrom(address from,address to,uint tokenId) external {
        require(msg.sender==from && owner==from && tokenId==9);owner=to;
      }
      function safeTransferFrom(address from,address to,uint tokenId,uint amount,bytes calldata extra) external {
        require(msg.sender==from && tokenId==11 && extra.length==0);
        units[from]-=amount;units[to]+=amount;
      }
    }
    contract Asset {
     mapping(address=>mapping(address=>uint)) public allowance;
     mapping(address=>uint) public balanceOf;
     function approve(address spender,uint amount) external returns(bool){allowance[msg.sender][spender]=amount;return true;}
     function issue(address receiver,uint amount) external {balanceOf[receiver]+=amount;}
    }
    contract Router {
      function swapExactTokensForTokens(uint input,uint,address[] calldata path,address receiver,uint) external {
        require(Asset(path[0]).allowance(msg.sender,address(this))==input);
        Asset(path[1]).issue(receiver,4);
      }
    }`;
    const compiled = JSON.parse(
      solc.compile(
        JSON.stringify({
          language: 'Solidity',
          sources: { 'mock.sol': { content: src } },
          settings: {
            evmVersion: 'paris',
            outputSelection: { '*': { '*': ['evm.deployedBytecode.object'] } },
          },
        })
      )
    ).contracts['mock.sol'];
    // A valid, separate authorization for the next nonce cannot run inside a token callback.
    await vm.stateManager.checkpoint();
    await vm.stateManager.putCode(
      targetAddress,
      getBytes('0x' + compiled.CallbackAsset.evm.deployedBytecode.object)
    );
    const nested = await sign({ kind: 'revokeMessages' }, 4, cache, undefined, target);
    await run(
      targetAddress,
      new Interface(['function prepare(bytes)']).encodeFunctionData('prepare', [nested])
    );
    const outer = await sign(
      {
        kind: 'execute',
        calls: [{ target, value: '0', data: token.encodeFunctionData('transfer', [recipient, 1]) }],
      },
      3,
      cache
    );
    await run(to, outer);
    assert.equal(await getter('nonce'), 4n);
    assert.equal(await getter('messageNonce'), 0n);
    await run(to, nested, false, block, target);
    assert.equal(await getter('messageNonce'), 1n);
    await vm.stateManager.revert();
    console.log(name, 'nested revocation blocked, standalone authorization accepted');
    await vm.stateManager.checkpoint();
    await vm.stateManager.putCode(
      targetAddress,
      getBytes('0x' + compiled.Collectibles.evm.deployedBytecode.object)
    );
    const collectibles = new Interface([
      'function issue(address)',
      'function owner() view returns(address)',
      'function units(address) view returns(uint256)',
    ]);
    const assetCall = async (method, ...args) =>
      collectibles.decodeFunctionResult(
        method,
        (await run(targetAddress, collectibles.encodeFunctionData(method, args))).execResult.returnValue
      )[0];
    await run(targetAddress, collectibles.encodeFunctionData('issue', [account]));
    const move = nft(nft721, account, recipient, 9);
    const send = (n) => nft(nft1155, account, recipient, 11, n, '0x');
    const bundle = (n) => sign({ kind: 'batch', calls: [move, send(n)] }, 3, cache);
    await run(to, await bundle(7), true);
    assert.equal(await assetCall('owner'), account);
    assert.equal(await getter('nonce'), 3n);
    const nftTransfer = await bundle(4);
    await browser(packets.at(-1), nftTransfer);
    await run(to, nftTransfer);
    assert.equal(await assetCall('owner'), recipient);
    assert.equal(await assetCall('units', recipient), 4n);
    assert.equal(await assetCall('units', account), 2n);
    await vm.stateManager.revert();
    console.log(name, 'ERC-721 and ERC-1155 transfer and rollback passed');
    for (const [addr, name] of [
      [target, 'Asset'],
      [outToken, 'Asset'],
      [router, 'Router'],
    ])
      await vm.stateManager.putCode(
        createAddressFromString(addr),
        getBytes('0x' + compiled[name].evm.deployedBytecode.object)
      );
    const swap = await sign({ kind: 'batch', calls: [grant, trade] }, 3, cache);
    const short = {
      ...trade,
      data: token.encodeFunctionData('swapExactTokensForTokens', [
        5,
        6,
        [target, outToken],
        account,
        now + 800,
      ]),
    };
    await run(to, await sign({ kind: 'batch', calls: [grant, short] }, 3, cache), true);
    await vm.stateManager.checkpoint();
    await run(to, swap);
    const tokenState = new Interface([
      'function allowance(address,address) view returns(uint256)',
      'function balanceOf(address) view returns(uint256)',
    ]);
    const amount = async (addr, method, params) =>
      tokenState.decodeFunctionResult(
        method,
        (await run(createAddressFromString(addr), tokenState.encodeFunctionData(method, params))).execResult
          .returnValue
      )[0];
    assert.equal(await amount(target, 'allowance', [account, router]), 0n);
    assert.equal(await amount(outToken, 'balanceOf', [account]), 4n);
    await vm.stateManager.revert();
  }
  const same = await processJob({ ...base, op: 'create', scheme: name });
  const intra = await sign(
    { kind: 'rotate', scheme, keyHash: fingerprint(same.identity) },
    3,
    cache,
    same.sealed
  );
  await vm.stateManager.checkpoint();
  await run(to, intra);
  assert.equal(await getter('keyHash'), fingerprint(same.identity));
  assert.equal(await valid(), '0xffffffff');
  assert.equal(await getter('cachedKey'), scheme === 0 ? same.identity.publicKey : '0x');
  await vm.stateManager.revert();
  const { identity: next, sealed: nextSealed } = await processJob({
    ...base,
    op: 'create',
    scheme: schemes[1 - scheme],
  });
  const rotate = await sign(
    { kind: 'rotate', scheme: 1 - scheme, keyHash: fingerprint(next) },
    3,
    cache,
    nextSealed
  );
  const args = v2.decodeFunctionData('rotate', rotate);
  const invalid = v2.encodeFunctionData('rotate', [args[0], args[1], args[2], args[3], args[2].signature]);
  await run(to, invalid, true);
  assert.equal(await getter('nonce'), 3n);
  assert.equal(await getter('keyHash'), keyHash);
  const tampered = JSON.parse(packets.at(-1));
  tampered.acceptance = tampered.signature;
  assert.throws(() => inspectPacket(JSON.stringify(tampered), 196, identity.publicKey));
  assert.equal(await valid(), '0x1626ba7e');
  await run(to, rotate);
  assert.equal(await getter('messageNonce'), 0n);
  await browser(savedMessage, msg, true);
  const original = await run(deploy, factory.encodeFunctionData('predict', [scheme, keyHash, ZeroHash]));
  assert.equal(factory.decodeFunctionResult('predict', original.execResult.returnValue)[0], account);
  await run(deploy, factory.encodeFunctionData('create', [scheme, keyHash, ZeroHash, proofData]), true);
  await run(to, rotate, true);
  assert.equal(await getter('keyHash'), fingerprint(next));
  assert.equal(await getter('epoch'), 1n);
  assert.equal(await getter('cachedKey'), scheme === 1 ? next.publicKey : '0x');
  assert.equal(await valid(), '0xffffffff');
  if (process.env.XLAYER_SDK_JS) {
    const sdk = createRequire(process.env.XLAYER_SDK_JS + '/package.json')(
      './' + (scheme ? 'slh-dsa' : 'ml-dsa') + '/index.js'
    );
    const proof = JSON.parse((await processJob({ ...base, sealed, op: 'proof' })).packet);
    const bytes = getBytes(proof.data);
    assert(sdk.verifyInput(bytes));
    assert.equal(hexlify(sdk.precompileAddress()), proof.to);
    const pk = getBytes(identity.publicKey);
    const message = scheme ? bytes.slice(32, 64) : bytes.slice(-32);
    const sig = scheme ? bytes.slice(64) : bytes.slice(1952, -32);
    const sdkBytes = scheme
      ? sdk.encodeVerifyInput(pk, message, sig)
      : sdk.encodeVerifyInput(pk, sig, message);
    assert.equal(hexlify(sdkBytes), verificationData(identity, message, sig));
    console.log('xlayer-pqc interop passed', name);
  }
}
console.log('V2 EVM, QR, rotation, anti-replay, ERC20 and ERC1271 passed');
