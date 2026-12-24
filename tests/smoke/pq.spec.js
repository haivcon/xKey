import { createPortableBackupText } from '../../src/utils/backup/backupCrypto.ts';
import { Buffer } from 'node:buffer';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { enterPin, openGenerate, pinScreen, setupSecurityApp } from './fixtures/security-app.js';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
for (const theme of ['light', 'dark']) {
  test('offline X Layer PQ worker ' + theme, async ({ page }) => {
    test.setTimeout(90000);
    await setupSecurityApp(page, { theme });
    await page.getByRole('button', { name: /Advanced tools/i }).click();

    const panel = page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
    await expect(panel).toBeVisible();
    // Packaged builds embed the worker. Block all further network traffic.
    if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]'))) {
      await page.context().setOffline(true);
    }
    if (theme === 'dark') await panel.locator('select').first().selectOption('SLH-DSA-SHA2-128s');
    await panel.getByText('Generate and test a key').click();
    await expect(panel.getByText('Save public key')).toBeVisible({ timeout: 30000 });
    await panel.getByText('Sign a test and verify locally').click();
    await expect(panel.getByText('Test signature verified locally')).toBeVisible({ timeout: 30000 });
    await panel.getByText('Next', { exact: true }).click();
    await expect(panel.getByText(/^2 \/ /)).toBeVisible();
    expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  });
}

const pqPanel = async (page) => {
  await setupSecurityApp(page);
  await page.getByRole('button', { name: /Advanced tools/i }).click();
  return page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
};

test('PQ backup round trip in an empty, isolated vault', async ({ page, browser }) => {
  test.setTimeout(90000);
  const panel = await pqPanel(page);
  const password = randomBytes(24).toString('hex') + 'Z!';
  await panel.getByText('Generate and test a key').click();
  const fingerprint = (await panel.locator('p[dir="ltr"]').first().innerText()).split(' · ')[1];
  await panel.locator('summary').filter({ hasText: 'V5' }).click();
  await panel.locator('input[type="password"]').first().fill(password);
  await panel.locator('input[type="password"]').last().fill(password);
  const download = page.waitForEvent('download');
  await panel.getByText('Export encrypted key').click();
  const encrypted = await download;
  const other = await browser.newContext();
  try {
    const target = await pqPanel(await other.newPage());
    await target.locator('summary').filter({ hasText: 'V5' }).click();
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
    await expect(target.locator('select')).toHaveCount(1);
    await pass.fill(password);
    await target.getByRole('button', { name: 'Verify and restore' }).click();
    await expect(target.getByRole('status')).toContainText('Key restored');
    expect((await target.locator('p[dir="ltr"]').first().innerText()).endsWith(fingerprint)).toBeTruthy();
    await target.getByText('Sign a test and verify locally').click();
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
  await panel.getByText('Generate and test a key').click();
  const prompt = page.getByRole('dialog');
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
  await panel.locator('select').first().selectOption('SLH-DSA-SHA2-128s');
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

test('offline OKB signing defaults to testnet and asks again for mainnet', async ({ page }) => {
  test.setTimeout(90000);
  const panel = await pqPanel(page);
  await panel.getByText('Generate and test a key').click();
  const transfer = panel.locator('details').filter({ hasText: 'Sign OKB transfer' });
  await transfer.locator('summary').click();
  const network = transfer.getByRole('combobox');
  await expect(network).toHaveValue('1952');
  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  for (const chain of [1952, 196]) {
    await network.selectOption(String(chain));
    await transfer.getByLabel('Account contract').fill('0x' + '1'.repeat(40));
    await transfer.getByLabel('Recipient').fill('0x' + '2'.repeat(40));
    await transfer.getByLabel('Amount (OKB)').fill('0.000000000000000007');
    await transfer.getByLabel('Contract nonce').fill('0');
    await transfer.getByText('Expire in 15 minutes').click();
    await transfer.getByText('Review transfer').click();
    const sign = transfer.getByRole('button', { name: 'Sign OKB transfer' });
    await sign.click();
    if (chain === 196) {
      const dialog = page.getByRole('dialog');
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
    await expect(network).toHaveValue('1952');
  }
});

test('a PQ-only vault reopens after lock and checks the exact V4 file offline', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install();
  const panel = await pqPanel(page);
  await panel.getByText('Generate and test a key').click();
  const fingerprint = (await panel.locator('p[dir="ltr"]').first().innerText()).split(' · ')[1];
  await page.clock.fastForward(62000);
  await expect(pinScreen(page)).toBeVisible();
  await enterPin(page);
  await expect(panel).toBeVisible({ timeout: 15000 });
  await panel.getByLabel('Open a local key').selectOption({ index: 1 });
  await expect(panel.locator('p[dir="ltr"]').first()).toContainText(fingerprint);
  if (await page.evaluate(() => !document.querySelector('script[src*="@vite/client"]')))
    await page.context().setOffline(true);
  const v4 = panel.locator('details').filter({ hasText: 'V4 ·' });
  await v4.locator('summary').click();
  const sample = await createPortableBackupText([], null, randomBytes(24).toString('hex') + 'Z!');
  const file = {
    name: 'sample.xKey',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(sample),
  };
  const original = v4.locator('input[type=file]').first();
  await original.setInputFiles(file);
  const download = page.waitForEvent('download');
  await v4.getByText('Save signature').click();
  const sidecar = await download;
  await v4
    .locator('input[type=file]')
    .last()
    .setInputFiles(await sidecar.path());
  await v4.getByPlaceholder(/Trusted fingerprint/).fill(fingerprint);
  await v4.getByText('Verify backup signature').click();
  await expect(v4.getByText('File matches the trusted signer.')).toBeVisible();
  await original.setInputFiles({ ...file, buffer: Buffer.concat([file.buffer, Buffer.from('\n')]) });
  await expect(v4.getByText('File matches the trusted signer.')).toHaveCount(0);
  await v4.getByText('Verify backup signature').click();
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
  await page.getByTitle('More tools', { exact: true }).click();
  await page.getByRole('button', { name: /Advanced tools/i }).click();
  await page.getByRole('button', { name: /History & security/i }).click();
  const panel = page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
  await panel.getByText('Generate and test a key').click();
  await expect(panel.getByText('Save public key')).toBeVisible({ timeout: 15000 });
  await panel.getByText('Sign a test and verify locally').click();
  await expect(panel.getByRole('status')).toContainText('verified locally', { timeout: 15000 });
  expect(await walletSnapshot()).toEqual(before);
  await reload();
  expect(await walletSnapshot()).toEqual(before);
});
