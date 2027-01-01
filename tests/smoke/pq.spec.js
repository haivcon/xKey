async function prepareKey(panel, dark = false) {
  await panel.getByText('Choose an algorithm for a separate key.').click();
  await panel.getByRole('radio', { name: dark ? /SLH-DSA/ : /ML-DSA/ }).check();
}
async function openSync(panel) {
  await panel.getByText('Read a request from the online device and review it here.').click();
  await panel.getByRole('radio', { name: /Real funds/ }).check();
}
import { readFileSync } from 'node:fs';
import { AbiCoder, getCreate2Address, keccak256, concat, ZeroHash } from 'ethers';
import { createPortableBackupText } from '../../src/utils/backup/backupCrypto.ts';
import { Buffer } from 'node:buffer';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { enterPin, guardRuntime, openGenerate, pinScreen, setupSecurityApp } from './fixtures/security-app.js';

// Compute the Mainnet expectation independently of the UI, using its bundled init code.
const mainnetFactory = '0x6f5e694251A6239249Cf23a23856b43703c40000';
function expectedAccount(keyHash) {
  const { account } = JSON.parse(
    readFileSync(new URL('../../src/features/pq/bytecode.json', import.meta.url), 'utf8')
  );
  const args = AbiCoder.defaultAbiCoder().encode(['uint256', 'uint8', 'bytes32'], [196, 0, keyHash]);
  return getCreate2Address(mainnetFactory, ZeroHash, keccak256(concat([account.creation, args])));
}

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
for (const theme of ['light', 'dark']) {
  test('offline X Layer PQ worker ' + theme, async ({ page }) => {
    test.setTimeout(90000);
    await setupSecurityApp(page, { theme });
    await page.getByRole('button', { name: /Offline PQ keys/i }).click();

    const panel = page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
    await expect(panel).toBeVisible();
    // Packaged builds embed the worker. Block all further network traffic.
    if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]'))) {
      await page.context().setOffline(true);
    }
    await prepareKey(panel, theme === 'dark');
    await panel.getByText('Generate and test a key').click();
    await panel.getByText('Share only the public key with the online device.').click();
    await expect(panel.getByText('Save public key')).toBeVisible({
      timeout: 30000,
    });
    await panel.getByRole('button', { name: 'Choose a task' }).click();
    await panel.getByText('Create a public proof for activation.').click();
    await panel.getByRole('button', { name: 'Create proof of ownership QR' }).click();
    await expect(panel.getByText('Test signature verified locally')).toBeVisible({ timeout: 30000 });
    await panel.getByText('Pause', { exact: true }).click();
    const position = panel.getByText(/^\d+ \/ \d+$/);
    const before = await position.innerText();
    await expect(panel.getByText('Local proof does not confirm activation.')).toBeVisible();
    await panel.getByText('Next · QR frame', { exact: true }).click();
    await expect(position).not.toHaveText(before);
    expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });
}

const pqPanel = async (page) => {
  await setupSecurityApp(page);
  await page.getByRole('button', { name: /Offline PQ keys/i }).click();
  return page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
};

test('Basic guides a fresh key and Advanced retains the same selection', async ({ page }) => {
  const check = await guardRuntime(page);
  const panel = await pqPanel(page);
  await expect(panel.getByText('Basic', { exact: true })).toBeVisible();
  await expect(panel.locator('[data-task="open"]')).toHaveCount(0);
  await expect(panel.locator('[data-task="restore"]')).toBeVisible();
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  const fingerprint = panel.locator('p[dir="ltr"]').first();
  const id = await fingerprint.innerText();
  const advanced = panel.getByText('Advanced options', { exact:true });
  await expect(panel.locator('[data-task="attest"]')).toBeHidden();
  await advanced.focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('[data-task="attest"]')).toBeVisible();
  await advanced.click();
  expect(await fingerprint.innerText() === id).toBe(true);
  await openSync(panel);
  await expect(advanced).toHaveCount(0);
  await check();
});

test('PQ backup round trip in an empty, isolated vault', async ({ page, browser }) => {
  test.setTimeout(90000);
  const panel = await pqPanel(page);
  const password = randomBytes(24).toString('hex') + 'Z!';
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  const fingerprint = (await panel.locator('p[dir="ltr"]').first().innerText()).trim();
  await panel.getByText('Protect this key with a separate password.').click();
  await panel.locator('input[type="password"]').first().fill(password);
  await panel.locator('input[type="password"]').last().fill(password);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export encrypted key' }).click();
  const encrypted = await download;
  const other = await browser.newContext();
  try {
    const target = await pqPanel(await other.newPage());
    await target.getByText('Use a V5 file, password and trusted fingerprint.').click();
    await target
      .locator('input[type="file"]')
      .first()
      .setInputFiles(await encrypted.path());
    const expected = target.getByPlaceholder(/Trusted fingerprint/).first();
    await expected.fill(fingerprint);
    const pass = target.locator('input[type="password"]').first();
    await pass.fill(password + '?');
    await target.getByRole('button', { name: 'Verify and restore' }).click();
    await expect(target.getByRole('status')).toContainText('Operation failed');
    expect(await target.evaluate(() => Object.keys(localStorage).some((k) => k.includes('xkey_pq5_')))).toBe(
      false
    );
    await pass.fill(password);
    await target.getByRole('button', { name: 'Verify and restore' }).click();
    await expect(target.getByText('Key restored and tested.')).toBeVisible();
    expect((await target.locator('p[dir="ltr"]').first().innerText()).endsWith(fingerprint)).toBeTruthy();
    await target.getByText('Create a public proof for activation.').click();
    await target.getByRole('button', { name: 'Create proof of ownership QR' }).click();
    await expect(target.getByRole('status')).toContainText('verified locally');
  } finally {
    await other.close();
    await encrypted.delete();
  }
});

test('sensitive PIN cancellation leaves storage untouched', async ({ page }) => {
  const panel = await pqPanel(page);
  // Disposable browser only. The cancellation test never submits a PIN.
  await page.evaluate(() => localStorage.setItem('CapacitorStorage.xkey_sensitive_pin_hash', 'mock-enabled'));
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  const prompt = page.getByRole('dialog', { name: 'Secondary PIN' });
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'Cancel', exact: true }).last().click({ timeout: 5000 });
  await expect(panel.getByText('Generate and test a key')).toBeEnabled();
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('xkey_pq5_')))).toBe(
    false
  );
});

test('locking terminates the active PQ worker and clears approval state', async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  const panel = await pqPanel(page);
  await page.evaluate(() => {
    const OriginalWorker = window.Worker;
    window.pqStarted = false;
    window.pqStopped = false;
    window.Worker = class extends OriginalWorker {
      postMessage(job, ...rest) {
        if (job?.op === 'create') {
          window.pqStarted = true;
          this.pq = true;
        }
        return super.postMessage(job, ...rest);
      }
      terminate() {
        if (this.pq) window.pqStopped = true;
        return super.terminate();
      }
    };
  });
  await prepareKey(panel, true);
  await panel.getByText('Generate and test a key').click();
  await expect.poll(() => page.evaluate(() => window.pqStarted)).toBe(true);
  await page.clock.fastForward(62000);
  await expect(pinScreen(page)).toBeVisible();
  expect(await page.evaluate(() => window.pqStopped)).toBe(true);
  await enterPin(page);
  await expect(panel).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('Save public key')).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('xkey_pq5_')))).toBe(
    false
  );
});

test('offline OKB signing requires network selection and asks again for mainnet', async ({ page }) => {
  test.setTimeout(90000);
  const panel = await pqPanel(page);
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  const transfer = panel;
  const openTransfer = async () => {
    await panel.getByText('Advanced options', { exact: true }).click();
    await panel.getByText('Enter OKB transfer details manually.').click();
    await expect(panel.getByRole('radio')).toHaveCount(2);
    await expect(panel.locator('input[type=radio]:checked')).toHaveCount(0);
  };
  await openTransfer();

  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  for (const chain of [1952, 196]) {
    await transfer
      .getByRole('radio', {
        name: chain === 196 ? /Real funds/ : /Test funds only/,
      })
      .check();
    await transfer.getByLabel('Account contract').fill('0x' + '1'.repeat(40));
    await transfer.getByLabel('Recipient').fill('0x' + '2'.repeat(40));
    await transfer.getByLabel('Amount (OKB)').fill('0.000000000000000007');
    await transfer.getByLabel('Contract nonce').fill('0');
    await transfer.getByText('Expire in 15 minutes').click();
    await transfer.getByText('Review transfer').click();
    const sign = transfer.getByRole('button', { name: 'Sign OKB transfer' });
    await sign.click();
    if (chain === 196) {
      const dialog = page.getByRole('dialog', { name: '', exact: true });
      await expect(dialog).toContainText('real OKB');
      await dialog.getByRole('button', { name: 'Cancel' }).last().click();
      await expect(panel.getByText('Save packet')).toHaveCount(0);
      await sign.click();
      await dialog.getByRole('button', { name: 'Sign OKB transfer' }).click();
    }
    const download = page.waitForEvent('download');
    await panel.getByText('Save packet').click();
    const file = await download;
    const { readFile } = await import('node:fs/promises');
    const packet = JSON.parse(await readFile(await file.path(), 'utf8'));
    expect(packet.chainId).toBe(chain);
    expect(packet.to).toBe('0x' + '1'.repeat(40));
    await file.delete();
    await panel.getByRole('button', { name: 'Choose a task' }).first().click();
    await openTransfer();
  }
});

test('a PQ-only vault reopens after lock and checks the exact V4 file offline', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install();
  const panel = await pqPanel(page);
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  const fingerprint = (await panel.locator('p[dir="ltr"]').first().innerText()).trim();
  await page.clock.fastForward(62000);
  await expect(pinScreen(page)).toBeVisible();
  await enterPin(page);
  await expect(panel).toBeVisible({ timeout: 15000 });
  await panel.getByText('Open existing key', { exact: true }).click();
  await panel.getByRole('radio').check();
  await panel.getByRole('button', { name: 'Open a local key' }).click();
  await expect(panel.locator('p[dir="ltr"]').first()).toContainText(fingerprint);
  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  const v4 = panel;
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Sign your encrypted wallet file.').click();
  const sample = await createPortableBackupText([], null, randomBytes(24).toString('hex') + 'Z!');
  const file = {
    name: 'sample.xKey',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(sample),
  };
  const original = v4.locator('input[type=file]').first();
  await original.setInputFiles(file);
  const download = page.waitForEvent('download');
  await v4.getByRole('button', { name: 'Save signature' }).click();
  const sidecar = await download;
  await panel.getByRole('button', { name: 'Choose a task' }).click();
  await panel.getByRole('button', { name: 'Change key', exact: true }).last().click();
  await panel.getByText('Advanced options', { exact: true }).click();
  await panel.getByText('Check a wallet file without opening a key.').click();
  await original.setInputFiles(file);
  await v4
    .locator('input[type=file]')
    .last()
    .setInputFiles(await sidecar.path());
  await v4.getByPlaceholder(/Trusted fingerprint/).fill(fingerprint);
  await v4.getByRole('button', { name: 'Verify backup signature' }).click();
  await expect(v4.getByText('File matches the trusted signer.')).toBeVisible();
  await original.setInputFiles({
    ...file,
    buffer: Buffer.concat([file.buffer, Buffer.from('\n')]),
  });
  await expect(v4.getByText('File matches the trusted signer.')).toHaveCount(0);
  await v4.getByRole('button', { name: 'Verify backup signature' }).click();
  await expect(panel.getByRole('status')).toContainText('Operation failed');
  await sidecar.delete();
});

// Optionally serve the web assets extracted from the previous verified GitHub APK.
// Retain only the disposable browser's origin and Preferences across the update.
test('existing encrypted wallets survive PQ use and a restart', async ({ page }) => {
  test.setTimeout(45000);
  const previous = process.env.XKEY_PREVIOUS_WEB;
  if (previous)
    await page.route('**/*', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const resource = path === '/' ? 'index.html' : path.slice(1);
      if (!/^(index\.html|xkey-integrity-manifest\.json|assets\/[A-Za-z0-9_.-]+\.(js|css))$/.test(resource))
        return route.abort();
      return route.fulfill({ path: join(previous, resource) });
    });
  await setupSecurityApp(page);
  await openGenerate(page, 10);
  await page.getByRole('button', { name: 'Close', exact: true }).last().click({ timeout: 15000 });
  const rows = page.locator('[data-index]');
  await expect.poll(() => rows.count()).toBeGreaterThan(1);
  const labels = await rows.allInnerTexts();
  const walletSnapshot = () =>
    page.evaluate(async () => {
      const names = Object.keys(localStorage)
        .filter((k) => /\.xkey_(wallets|decoy_wallets|pq_reserves|autolock|hd_roots|aes_fallback)/.test(k))
        .sort();
      const bytes = new TextEncoder().encode(
        JSON.stringify(names.map((key) => [key, localStorage.getItem(key)]))
      );
      return {
        saved: names.some((k) => k.includes('.xkey_wallets')),
        hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))),
      };
    });
  await expect.poll(async () => (await walletSnapshot()).saved).toBe(true);
  const reload = async () => {
    await page.reload();
    await expect(pinScreen(page)).toBeVisible({ timeout: 15000 });
    await enterPin(page);
    await expect.poll(() => rows.count(), { timeout: 15000 }).toBeGreaterThan(1);
    expect(JSON.stringify(await rows.allInnerTexts()) === JSON.stringify(labels)).toBe(true);
  };
  // The existing first unlock migrates a fresh store to schema 3 and re-encrypts it.
  // Finish that normal initialization on the original build before comparing bytes.
  await reload();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('CapacitorStorage.xkey_schema_version')))
    .toBe('3');
  const before = await walletSnapshot();
  if (previous) await page.unrouteAll({ behavior: 'wait' });
  await reload();
  expect(await walletSnapshot()).toEqual(before);
  await page.getByRole('button', { name: /Offline PQ keys/i }).click();
  const direct = page.getByRole('dialog', { name: /Offline PQ keys/i });
  await prepareKey(direct);
  await expect(direct.getByText('Generate and test a key')).toBeVisible();
  await direct.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTitle('More tools', { exact: true }).click();
  await page.getByRole('button', { name: /Advanced tools/i }).click();
  await page.getByRole('button', { name: /History & security/i }).click();
  const panel = page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  await panel.getByText('Share only the public key with the online device.').click();
  await expect(panel.getByText('Save public key')).toBeVisible({
    timeout: 15000,
  });
  await panel.getByRole('button', { name: 'Choose a task' }).click();
  await panel.getByText('Create a public proof for activation.').click();
  await panel.getByRole('button', { name: 'Create proof of ownership QR' }).click();
  await expect(panel.getByRole('status')).toContainText('verified locally', {
    timeout: 15000,
  });
  expect(await walletSnapshot()).toEqual(before);
  await reload();
  expect(await walletSnapshot()).toEqual(before);
});

for (const realTime of [false, true]) {
const suffix = realTime ? ' (real clock)' : '';
test('V2 status cannot authorize an action and mainnet requires offline approval' + suffix, async ({ page }) => {
  test.setTimeout(90000);
  const check = await guardRuntime(page);
  if (!realTime) await page.clock.install();
  const panel = await pqPanel(page);
  if (!realTime) await page.clock.pauseAt(Date.now());
  await prepareKey(panel);
  await panel.getByText('Generate and test a key').click();
  await panel.getByText('Share only the public key with the online device.').click();
  await expect(panel.getByText('Save public key').first()).toBeVisible({
    timeout: 30000,
  });
  await panel.getByRole('button', { name: 'Choose a task' }).click();
  const keyHash = (await panel.locator('p[dir="ltr"]').first().innerText()).trim();
  await openSync(panel);
  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  const base = {
    type: 'xkey-sync-v1',
    chainId: 196,
    keyHash,
    scheme: 0,
    account: expectedAccount(keyHash),
    balance: '250000000000000000',
    deployed: true,
    cached: false,
    relay: '0x' + '3'.repeat(40),
    nonce: '1',
    epoch: '0',
    messageNonce: '0',
    deadline: String(Math.floor(Date.now() / 1000) + 900),
  };
  const read = async (request) => {
    if (await panel.getByRole('button', { name: 'Previous', exact: true }).count())
      await panel.getByRole('button', { name: 'Previous', exact: true }).click();
    await panel.getByLabel('Public packet').fill(JSON.stringify(request));
    await panel.getByRole('button', { name: 'Sync wallet status', exact: true }).click();
  };
  await read({
    ...base,
    deployed: false,
    nonce: '0',
    balance: '0',
    relay: '0x' + '0'.repeat(40),
    action: { kind: 'status' },
  });
  const setup = panel;
  await expect(setup.getByRole('button', { name: 'Create proof of ownership QR' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Sign offline' })).toHaveCount(0);
  await read({
    ...base,
    relay: '0x' + '0'.repeat(40),
    action: { kind: 'status' },
  });
  await expect(panel.getByText('Deployed', { exact: true })).toBeVisible();
  const sign = panel.getByRole('button', { name: 'Sign offline' });
  await expect(sign).toHaveCount(0);
  const rotated = {
    ...base,
    epoch: '1',
    messageNonce: '2',
    action: { kind: 'revokeMessages' },
  };
  const other = { ...rotated, keyHash: '0x' + 'a'.repeat(64) };
  await read({
    ...other,
    relay: '0x' + '0'.repeat(40),
    action: { kind: 'status' },
  });
  await expect(panel.getByText(/selected key does not match/)).toBeVisible();
  await expect(sign).toHaveCount(0);
  await read(other);
  await expect(sign).toHaveCount(0);
  await read({ ...rotated, messageNonce: undefined });
  await expect(sign).toHaveCount(0);
  await read(rotated);
  await expect(panel.getByText('Revoke all ERC-1271 signatures')).toBeVisible();
  await expect(panel.getByText('2 → 3')).toBeVisible();
  await panel.getByRole('checkbox').check();
  await expect(sign).toBeDisabled();
  await panel.getByLabel(/Confirm the original account/).fill(rotated.account);
  await panel.getByRole('checkbox').check();
  await expect(sign).toBeEnabled();
  const req = {
    ...base,
    action: {
      kind: 'execute',
      calls: [{ target: '0x' + '2'.repeat(40), value: '1', data: '0x' }],
    },
  };
  await read({ ...req, chainId: 1952 });
  await expect(sign).toHaveCount(0);
  await read(req);
  await expect(sign).toBeDisabled();
  await panel.getByRole('checkbox').check();
  await sign.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign offline' }).click();
  const download = page.waitForEvent('download');
  await panel.getByText('Save packet').click();
  const file = await download;
  const { readFile } = await import('node:fs/promises');
  const packet = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(packet.type).toBe('xkey-exec-v2');
  expect(packet.request).toEqual(req);
  expect(packet.signature.length).toBe(2 + 3309 * 2);
  await file.delete();
  await check();
});

test('V2 replacement selected only on the offline signer and signed by both keys' + suffix, async ({ page }) => {
  test.setTimeout(90000);
  const check = await guardRuntime(page);
  if (!realTime) await page.clock.install();
  const panel = await pqPanel(page);
  if (!realTime) await page.clock.pauseAt(Date.now());
  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  const create = panel.getByText('Generate and test a key');
  await prepareKey(panel);
  await create.click();
  const fp = panel.locator('p[dir="ltr"]').first();
  const replacement = (await fp.innerText()).trim();
  await panel.getByRole('button', { name: 'Change key', exact: true }).last().click();
  await prepareKey(panel);
  await create.click();
  await expect(fp).not.toContainText(replacement, { timeout: 15000 });
  const keyHash = (await fp.innerText()).trim();
  await openSync(panel);
  const request = {
    type: 'xkey-sync-v1',
    chainId: 196,
    account: expectedAccount(keyHash),
    scheme: 0,
    keyHash,
    relay: '0x' + '3'.repeat(40),
    epoch: '0',
    messageNonce: '0',
    nonce: '0',
    balance: '0',
    cached: false,
    deployed: true,
    deadline: String(Math.floor(Date.now() / 1000) + 900),
  };
  async function read(action) {
    if (await panel.getByRole('button', { name: 'Previous', exact: true }).count())
      await panel.getByRole('button', { name: 'Previous', exact: true }).click();
    await panel.getByLabel('Public packet').fill(JSON.stringify({ ...request, action }));
    await panel.getByRole('button', { name: 'Sync wallet status', exact: true }).click();
  }
  const sign = panel.getByRole('button', { name: 'Sign offline' });
  await read({ kind: 'rotate', scheme: 0, keyHash: replacement });
  await expect(sign).toHaveCount(0);
  await read({ kind: 'prepareRotation' });
  await expect(sign).toBeDisabled();
  await panel.getByRole('radio', { name: /Local ID/ }).check();
  await expect(panel.getByText(replacement, { exact: true })).toBeVisible();
  await panel.getByRole('checkbox').check();
  await sign.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign offline' }).click();
  const download = page.waitForEvent('download');
  await panel.getByText('Save packet').click();
  const file = await download;
  const { readFile } = await import('node:fs/promises');
  const packet = JSON.parse(await readFile(await file.path(), 'utf8'));
  await file.delete();
  expect(packet.request.action).toEqual({
    kind: 'rotate',
    scheme: 0,
    keyHash: replacement,
  });
  expect(packet.acceptance.length).toEqual(6620);
  expect(packet.signature.length).toEqual(6620);
  expect(packet.nextPk.length).toEqual(3906);
  await check();
});
}
