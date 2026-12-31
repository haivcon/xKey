// Run after npm run build:companion with node --import tsx tests/companion-activation.mjs.
// Isolated browser, local bundle and synthetic RPC only. Never request a real wallet.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { toBeHex, ZeroHash, keccak256 } from 'ethers';
import { processJob } from '../src/features/pq/engine.ts';
import { fingerprint, schemes } from '../src/features/pq/protocol.ts';
import { mainnetFactory, predict, factory, v2 } from '../src/features/pq/v2.ts';
import { Buffer } from 'node:buffer';

const code = JSON.parse(readFileSync(new URL('../src/features/pq/bytecode.json', import.meta.url)));
function runtime(contract) {
  const bytes = '0x' + contract.creation.slice(contract.creation.indexOf('fe6080') + 2);
  assert.equal(keccak256(bytes), contract.runtime);
  return bytes;
}
const factoryRuntime = runtime(code.factory);
const accountRuntime = runtime(code.account);
const browser = await chromium.launch();
const base = 'http://localhost/companion/';
const hash = '0x' + '9'.repeat(64);
const vault = randomBytes(32).toString('hex');
const create = (scheme) => processJob({ vault, decoy: false, op: 'create', scheme });
try {
  for (const [index, scheme] of schemes.entries()) {
    const { identity, sealed } = await create(scheme);
    const { packet } = await processJob({ vault, decoy: false, op: 'proof', sealed });
    const key = fingerprint(identity);
    const expected = predict(mainnetFactory, 196, index, key, ZeroHash);
    const context = await browser.newContext({
      locale: 'en-US',
      colorScheme: index ? 'dark' : 'light',
      viewport: { width: 360, height: 780 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    let deployed = false;
    let valid = false;
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((tx) => {
      window.sent = [];
      window.okxwallet = {
        request: async ({ method, params }) => {
          if (method === 'eth_chainId') return '0xc4';
          if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return ['0x' + '1'.repeat(40)];
          if (method === 'eth_sendTransaction') {
            window.sent.push(params[0]);
            return tx;
          }
          throw Error(method);
        },
      };
    }, hash);
    const blockHash = '0x' + '8'.repeat(64);
    const mined = { from: '0x' + '1'.repeat(40), to: mainnetFactory, blockNumber: '0x10', blockHash };
    function rpc({ method, params }) {
      if (method === 'eth_getTransactionByHash')
        return {
          ...mined,
          hash,
          chainId: '0xc4',
          input: factory.encodeFunctionData('create', [index, key, ZeroHash, JSON.parse(packet).data]),
          value: '0x0',
        };
      if (method === 'eth_chainId') return '0xc4';
      if (method === 'eth_blockNumber') return '0x10';
      if (method === 'eth_getBalance') return '0x0';
      if (method === 'eth_getTransactionReceipt') {
        deployed = true;
        return {
          ...mined,
          transactionHash: hash,
          status: '0x1',
          gasUsed: '0x1',
          effectiveGasPrice: '0x10',
          logs: [],
        };
      }
      if (method === 'eth_getCode')
        return params[0].toLowerCase() === mainnetFactory.toLowerCase()
          ? factoryRuntime
          : deployed
          ? accountRuntime
          : '0x';
      assert.equal(method, 'eth_call');
      const { to, data } = params[0];
      if (to.toLowerCase() === mainnetFactory.toLowerCase()) {
        const call = factory.parseTransaction({ data });
        assert.equal(call.args[1], key);
        return factory.encodeFunctionResult(call.name, [expected]);
      }
      if (to.toLowerCase() === expected.toLowerCase()) {
        const { name } = v2.parseTransaction({ data });
        return v2.encodeFunctionResult(name, [{ keyHash: key, scheme: index, cachedKey: '0x' }[name] ?? 0]);
      }
      assert.equal(to, JSON.parse(packet).to);
      return toBeHex(valid ? 1 : 0, 32);
    }
    await context.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith(base)) {
        const file = url.slice(base.length) || 'index.html';
        if (!/^(assets\/)?[a-z0-9_.-]+$/i.test(file)) return route.abort();
        return route.fulfill({ path: 'companion/dist/' + file });
      }
      if (!url.startsWith('https://rpc.xlayer.tech/')) return route.abort();
      const body = route.request().postDataJSON();
      return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: rpc(body) } });
    });
    await page.goto(base);
    const upload = (raw) =>
      page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
    const card = page.locator('section.card').last();
    const activate = card.getByRole('button', { name: 'Activate wallet on X Layer' });
    await upload(JSON.stringify(identity));
    await expect(card.getByText(expected)).toBeVisible();
    await expect(card.getByText(/Not deployed/)).toBeVisible();
    await expect(activate).toHaveCount(0);
    const wrong = await create(scheme);
    const other = await processJob({ vault, decoy: false, op: 'proof', sealed: wrong.sealed });
    await upload(other.packet);
    await expect(page.locator('.feedback')).toContainText('selected key does not match');
    await expect(activate).toHaveCount(0);
    await upload(packet);
    await expect(page.locator('.feedback')).toContainText('Operation failed');
    await expect(page.getByText(/Proof verified/)).toHaveCount(0);
    // A fresh session can start with the proof alone, without the identity file.
    await page.reload();
    valid = true;
    await upload(packet);
    await expect(card.getByText(/Proof verified/)).toBeVisible();
    await expect(card.getByText(expected)).toBeVisible();
    await card.getByRole('button', { name: /Connect OKX/ }).click();
    await expect(activate).toBeEnabled();
    assert.equal(await page.evaluate(() => window.sent.length), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await activate.click();
    const receipt = page.locator('.tx-slip').getByRole('button', { name: 'Sync wallet status' });
    await expect(receipt).toBeVisible();
    const sent = await page.evaluate(() => window.sent);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to.toLowerCase(), mainnetFactory.toLowerCase());
    assert.equal(sent[0].value, '0x0');
    assert.equal(
      sent[0].data,
      factory.encodeFunctionData('create', [index, key, ZeroHash, JSON.parse(packet).data])
    );
    await receipt.click();
    await expect(page.locator('.feedback')).toContainText('#16');
    await expect(page.locator('.activation-steps [aria-current]')).toContainText('Ready');
    assert.deepEqual(errors, []);
    await context.close();
    console.log(scheme, 'activation and simulated receipt passed');
  }
} finally {
  await browser.close();
}
