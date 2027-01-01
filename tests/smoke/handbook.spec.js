import { expect, test } from '@playwright/test';
import { article, chapters, searchText } from '../../src/features/handbook/catalog.ts';
import { LANGUAGES, loadLocale } from '../../src/locales/index.ts';
import { guardRuntime, pinScreen, setupSecurityApp } from './fixtures/security-app.js';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('every guide and related link resolves without a fallback in all locales', async () => {
  for (const { code } of LANGUAGES) {
    const locale = await loadLocale(code);
    const translate = key => {
      const value = key.split('.').reduce((obj, part) => obj?.[part], locale);
      if (typeof value !== 'string' || !value.trim() || /[{}]/.test(value)) throw Error(code + ' ' + key);
      return value;
    };
    for (const id of chapters) {
      const topic = article(id, translate);
      for (const link of topic.related) expect(chapters).toContain(link);
    }
    expect(article('files', translate).content).toContain('.xkpq');
    expect(article('layer', translate).content).toContain('1952');
    expect(article('layer', translate).content).toContain('196');
    expect(article('pq', translate).content).toContain('SLH-DSA-SHA2-128s');
  }
  expect(searchText('Hậu lượng tử')).toBe('hau luong tu');
});

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

for (const [theme, code, query] of [['light', 'vi', 'hau luong tu'], ['dark', 'en', 'ML DSA'], ['light', 'ar', 'SLH']]) {
  test('offline handbook, search, navigation and bookmarks ' + code, async ({ page }) => {
    const check = await guardRuntime(page);
    await setupSecurityApp(page, { theme });
    await page.setViewportSize({ width: 360, height: 740 });
    await button(page, 'Settings').click();
    if (code !== 'en') {
      await page.getByRole('button', { name: /^Language / }).click();
      await page.getByText(LANGUAGES.find(item => item.code === code).nativeName, { exact: true }).click();
    }
    const { settings, handbook, common } = await loadLocale(code);
    await button(page, settings.tabInfo).click();
    const open = button(page, handbook.title);
    await expect(open).toBeVisible();
    await check();
    await page.context().setOffline(true);
    await open.click();
    const dialog = page.getByRole('dialog', { name: handbook.title });
    await expect(dialog.getByRole('listitem')).toHaveCount(chapters.length);
    const search = dialog.getByRole('searchbox');
    if (code === 'en') {
      test.setTimeout(90000);
      const session = await page.context().newCDPSession(page);
      const listeners = async () => {
        const counts = [];
        for (const expression of ['window', 'document']) {
          const { result } = await session.send('Runtime.evaluate', { expression });
          const { listeners } = await session.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
          counts.push(listeners.length);
        }
        return counts;
      };
      const initial = await listeners();
      for (let cycle = 0; cycle < 10; cycle++) {
        await search.fill(query);
        await button(dialog, common.close).click();
        await open.click();
        await expect(search).toHaveValue('');
      }
      expect(await listeners()).toEqual(initial);
    }
    await search.fill('zz-no-such-article');
    await expect(dialog.getByRole('status')).toHaveText(handbook.empty);
    await search.fill(query);
    await button(dialog, handbook.pq).click();
    await expect(dialog.getByRole('article')).toContainText('ML-DSA-65');
    await button(dialog, handbook.saved).click();
    await expect(button(dialog, handbook.saved)).toHaveAttribute('aria-pressed', 'true');
    await button(dialog, handbook.files).click();
    await expect(dialog.getByRole('article')).toContainText('.xksig');
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      el.querySelector('article').scrollWidth <= el.querySelector('article').clientWidth + 1)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(search).toHaveValue(query);
    await button(dialog, common.close).click();
    await open.click();
    await expect(search).toHaveValue('');
    await button(dialog, handbook.saved + ' · 1').click();
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await button(dialog, handbook.pq).click();
    await button(dialog, handbook.saved).click();
    await expect(button(dialog, handbook.saved)).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('CapacitorStorage.xkey_handbook_bookmarks'))).toBe('[]');
    await check();
  });
}

test('context help returns to the same PQ panel and cannot cover the idle lock', async ({ page }) => {
  const check = await guardRuntime(page);
  await page.clock.install();
  await setupSecurityApp(page);
  await page.getByRole('button', { name: /Offline PQ keys/i }).click();
  const panel = page.locator('fieldset').filter({ hasText: 'Offline PQ keys' });
  await panel.getByText('Choose an algorithm for a separate key.').click();
  const selector = panel.getByRole('radio', { name: /SLH-DSA/ });
  await selector.check();
  const help = panel.getByRole('button', { name: /xKey Handbook.*Post-quantum/ });
  await help.click();
  const dialog = page.getByRole('dialog', { name: 'xKey Handbook' });
  await button(dialog, 'Close').click();
  await expect(selector).toBeChecked();
  await help.click();
  await expect(dialog).toBeVisible();
  await page.clock.fastForward(62000);
  await expect(pinScreen(page)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await check();
});
