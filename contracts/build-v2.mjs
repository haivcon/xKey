import solc from 'solc';
import { readFileSync, writeFileSync } from 'node:fs';
import { keccak256 } from 'ethers';
import assert from 'node:assert/strict';
import process from 'node:process';

const sources = Object.fromEntries(
  ['XKeyAccountFactory.sol', 'XKeyAccount.sol'].map((name) => [
    name,
    { content: readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n') },
  ])
);
const input = {
  language: 'Solidity',
  sources,
  settings: {
    evmVersion: 'shanghai',
    optimizer: { enabled: true, runs: 200 },
    outputSelection: {
      '*': {
        '*': ['evm.bytecode.object', 'evm.deployedBytecode.object'],
      },
    },
  },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
assert(!out.errors?.length, JSON.stringify(out.errors));
const artifact = (name) => {
  const { bytecode, deployedBytecode } = out.contracts[name + '.sol'][name].evm;
  return { creation: '0x' + bytecode.object, runtime: keccak256('0x' + deployedBytecode.object) };
};
const file = new URL('../src/features/pq/bytecode.json', import.meta.url);
const result = {
  account: artifact('XKeyAccount'),
  factory: artifact('XKeyAccountFactory'),
};
// The live Factory embeds the CREATE2 init code. Changing it requires a separate deployment.
assert.equal(result.factory.runtime, '0xbbc400b50001e1395d1cf37e062f9dc6228028acc0fdd7b6c520019448daf378');
if (process.argv.includes('--write')) writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
else {
  assert.deepEqual(JSON.parse(readFileSync(file)), result);
  if (process.argv.includes('--standard-json')) console.log(JSON.stringify(input));
  if (process.argv.includes('--deployment'))
    console.log(JSON.stringify({ compiler: solc.version(), input, result }));
}
