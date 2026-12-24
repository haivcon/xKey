import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getBytes, concat, hexlify } from 'ethers';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import {
  TESTNET,
  MAINNET,
  schemes,
  verifier,
  fingerprint,
  accountAbi,
  transferDetails,
} from '../src/features/pq/protocol.ts';
import { processJob } from '../src/features/pq/engine.ts';

const require = createRequire(import.meta.url);
const solc = require('solc');
const { createBlock } = require('@ethereumjs/block');
const { createVM } = require('@ethereumjs/vm');
const { createCustomCommon, Mainnet } = require('@ethereumjs/common');
const { createAddressFromString } = require('@ethereumjs/util');
const content = readFileSync(new URL('./XKeyAccount.sol', import.meta.url), 'utf8');
const result = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'account.sol': { content } },
      settings: {
        evmVersion: 'paris',
        optimizer: { enabled: true, runs: 200 },
        outputSelection: { '*': { '*': ['evm.bytecode.object'] } },
      },
    })
  )
);
assert.equal(result.errors?.length || 0, 0, JSON.stringify(result.errors));
const code = '0x' + result.contracts['account.sol'].XKeyAccount.evm.bytecode.object;
if (process.argv.includes('--bytecode')) {
  console.log(code);
  process.exit(0);
}
for (const chainId of [TESTNET, MAINNET])
  for (const scheme of schemes) {
    const common = createCustomCommon({ chainId }, Mainnet, { hardfork: 'cancun' });
    const vm = await createVM({
      common,
      evmOpts: {
        customPrecompiles: [
          {
            address: verifier[scheme],
            function: ({ data }) => {
              const valid =
                scheme === schemes[0]
                  ? ml_dsa65.verify(data.slice(1952, 5261), data.slice(5261), data.slice(0, 1952))
                  : slh_dsa_sha2_128s.verify(data.slice(64), data.slice(32, 64), data.slice(0, 32));
              const output = new Uint8Array(32);
              output[31] = Number(valid);
              return { returnValue: output, executionGasUsed: 30000n };
            },
          },
        ],
      },
    });
    const base = { vault: randomBytes(32).toString('hex'), decoy: false };
    const { identity, sealed } = await processJob({ ...base, op: 'create', scheme });
    const args = accountAbi.encodeDeploy([chainId, schemes.indexOf(scheme), fingerprint(identity)]);
    const now = Math.floor(Date.now() / 1000);
    const at = (timestamp) => createBlock({ header: { timestamp: BigInt(timestamp) } }, { common });
    const call = (opts) => vm.evm.runCall({ gasLimit: 3000000n, block: at(now), ...opts });
    const otherChain = chainId === TESTNET ? MAINNET : TESTNET;
    const wrongArgs = accountAbi.encodeDeploy([otherChain, schemes.indexOf(scheme), fingerprint(identity)]);
    assert((await call({ data: getBytes(concat([code, wrongArgs])) })).execResult.exceptionError);
    const deployed = await call({ data: getBytes(concat([code, args])) });
    assert.equal(deployed.execResult.exceptionError, undefined);
    const to = deployed.createdAddress;
    await call({ to, value: 100n, skipBalance: true });
    const transfer = {
      account: to.toString(),
      recipient: '0x' + '3'.repeat(40),
      amount: '0.000000000000000007',
      nonce: '0',
      deadline: String(Math.floor(Date.now() / 1000) + 800),
    };
    const signFor = (network, tx) =>
      processJob({
        ...base,
        sealed,
        op: 'transfer',
        chainId: network,
        transfer: tx,
        approvedDigest: transferDetails(identity, tx, network).digest,
      });
    const { packet } = await signFor(chainId, transfer);
    const wrongChain = await signFor(otherChain, transfer);
    const wrongNonce = await signFor(chainId, { ...transfer, nonce: '1' });
    const negatives = [JSON.parse(wrongChain.packet).data, JSON.parse(wrongNonce.packet).data];
    const data = getBytes(JSON.parse(packet).data);
    for (const offset of [35, 67, data.length - 32]) {
      const modified = data.slice();
      modified[offset] ^= 1;
      negatives.push(hexlify(modified));
    }
    if (process.argv.includes(chainId === TESTNET ? '--testnet' : '--mainnet')) {
      const { rpc: request } = await import('./simulation.mjs');
      const rpc = request.bind(null, chainId === MAINNET);
      assert.equal(Number(await rpc('eth_chainId')), chainId);
      const block = await rpc('eth_blockNumber');
      const overrides = {
        [transfer.account]: { code: hexlify(await vm.stateManager.getCode(to)), balance: '0x64' },
      };
      const probe = (input) => rpc('eth_call', [{ to: transfer.account, data: input }, block, overrides]);
      assert.equal(await probe(accountAbi.encodeFunctionData('keyHash')), fingerprint(identity));
      assert.equal(await probe(accountAbi.encodeFunctionData('nonce')), '0x' + '0'.repeat(64));
      for (const raw of negatives) assert.equal(await probe(raw), 'revert');
      const proof = JSON.parse((await processJob({ ...base, sealed, op: 'proof' })).packet);
      const precompile = (input) => rpc('eth_call', [{ to: proof.to, data: input }, block]);
      assert.equal(BigInt(await precompile(proof.data)), 1n);
      const invalidData = getBytes(proof.data);
      invalidData[invalidData.length - 1] ^= 1;
      assert.equal(BigInt(await precompile(hexlify(invalidData))), 0n);
      const response = await rpc('eth_call', [
        { to: transfer.account, data: hexlify(data) },
        block,
        overrides,
      ]);
      assert.equal(response, '0x');
      console.log(
        scheme,
        chainId,
        'X Layer verifier, account and five rejection checks passed at',
        Number(block)
      );
    }
    for (const raw of negatives) assert((await call({ to, data: getBytes(raw) })).execResult.exceptionError);
    for (const timestamp of [Number(transfer.deadline), Number(transfer.deadline) - 3601]) {
      assert((await call({ to, data, block: at(timestamp) })).execResult.exceptionError);
    }
    assert.equal(
      hexlify(
        (await call({ to, data: getBytes(accountAbi.encodeFunctionData('nonce')) })).execResult.returnValue
      ),
      '0x' + '0'.repeat(64)
    );
    assert.equal((await call({ to, data })).execResult.exceptionError, undefined);
    assert((await call({ to, data })).execResult.exceptionError);
    assert.equal((await vm.stateManager.getAccount(createAddressFromString(transfer.recipient))).balance, 7n);
    console.log(chainId, scheme, 'local deployment, transfer, nonce, expiry and replay checks passed');
  }
