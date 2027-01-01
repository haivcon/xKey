import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/locales/en.ts';
import { fingerprint } from '../src/features/pq/protocol.ts';
import { originalAddress } from '../src/features/pq/accountLink.ts';
import { recordActivity } from '../src/companion/history.ts';
import { v2 } from '../src/features/pq/v2.ts';
import { keccak256 } from 'ethers';
const identities = ['33','55'].map(byte => ({scheme:'SLH-DSA-SHA2-128s', publicKey:'0x'+byte.repeat(32)}));
const accounts = identities.map(id => originalAddress(id));
const { account: code } = JSON.parse(readFileSync(new URL('../src/features/pq/bytecode.json', import.meta.url)));
const runtime = '0x' + code.creation.slice(code.creation.indexOf('fe6080') + 2);
assert.equal(keccak256(runtime), code.runtime);
import { chromium, expect } from '@playwright/test';
import { build } from 'vite';
import tailwind from '@tailwindcss/vite';

const source = (name) => readFileSync(new URL(`../src/components/${name}.tsx`, import.meta.url), 'utf8');
async function checkContracts() {
const panels = source('XLayerPQ') + source('PQCold');
assert.ok(en.pqUi?.menu, 'PQ task menu missing');
for (const key of ['basic', 'frame', 'proofOnly', 'exportOnly', 'noUpdate', 'setup', 'daily', 'advanced', 'changeKey', 'localOnly', 'mlNote', 'slhNote',
  'scanRequest', 'reviewRequest', 'scanReturn', 'signedReturn', 'openExisting']) {
  assert.ok(en.pqUi[key], `Missing guidance: ${key}`);
}
assert.match(panels, /keys.length > 0 && action\('open', true\)/);
assert.match(panels, /disabled=\{!pending\}/);
assert.match(panels, /disabled=\{!scheme\}/);
assert.doesNotMatch(panels, /(?:pick|setSelected|setScheme)\((?:keys|schemes)\[0\]/);
assert.match(panels, /navigate\('menu'\)[\s\S]*?pqUi.changeKey/);
assert.match(panels, /pqUi.setup[\s\S]*?action\('backup'\)[\s\S]*?action\('proof'\)/);
assert.match(panels, /pqUi.daily[\s\S]*?action\('sync'[\s\S]*?action\('public'\)[\s\S]*?action\('attest'\)/);
assert.match(panels, /<details>[\s\S]*?pqUi.advanced[\s\S]*?action\('transfer'\)[\s\S]*?<\/details>/);
assert.match(panels, /state \? 'pqUi.reviewRequest' : 'pqUi.scanRequest'/);
assert.match(panels, /task === 'sync' && !proofReady/);
const locales = 'en vi ar de es fr hi id ja ko pt ru th tr zh'.split(' ');
for (const lang of locales) {
  const { default: dict } = await import(`../src/locales/${lang}.ts`);
  for (const section of ['pqUi', 'pq', 'activation', 'journey']) {
    for (const [key, text] of Object.entries(en[section])) {
      const value = dict[section]?.[key];
      const id = `${lang}.${section}.${key}`;
      assert.ok(value?.trim(), id);
      if (lang !== 'en' && section === 'pqUi') assert.notEqual(value, text, id);
      const vars = (s) => (s.match(/\{\w+\}/g) || []).sort();
      assert.deepEqual(vars(value), vars(text), id);
    }
  }
  for (const [, section, key] of (panels + source('PQReview') + source('qr/PQFrames')).matchAll(
    /'([a-zA-Z]+)\.(\w+)'/g
  )) {
    if (section === 'backup' || section === 'qrcode') continue;
    assert.ok(dict[section]?.[key], `${lang}.${section}.${key}`);
  }
}
assert.doesNotMatch(panels, /<ActivationSteps|<select\b/);
assert.match(panels, /keys.filter\(\(k\) => k !== selected\)/);
assert.match(panels, /fingerprint\(identity\)/);
assert.match(source('PQSelector'), /type="radio"/);
console.log(
  `PQ UI: ${locales.length} locales, ${Object.keys(en.pqUi).length} task strings each; selector contracts OK`
);

}

// No server, disk build, persistent profile or Playwright runner artifacts.
// Use Companion's HTML (including CSP) and a virtual entry for the wallet-only panel.
const accountEntry = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { Preferences } from '@capacitor/preferences';
  import { ThemeProvider } from '/src/contexts/ThemeContext';
  import { LanguageProvider } from '/src/contexts/LanguageContext';
  import HomeHeader from '/src/components/HomeHeader';
  import { useT } from '/src/contexts/LanguageContext';
  import { Capacitor } from '@capacitor/core';
  if (location.search === '?native') Capacitor.isNativePlatform = () => true;
  function Home() {
    const t = useT();
    const wallets = [{name:'Synthetic A'}, {name:'Synthetic B'}];
    return <><HomeHeader t={t} brandReminders />{wallets.map(w=><p key={w.name}>{w.name}</p>)}</>;
  }
  import { AccountManager } from '/src/components/AccountManager';
  import XLayerPQ from '/src/components/XLayerPQ';
  import { ConfirmProvider } from '/src/contexts/ConfirmContext';
  import '/src/index.css';
  const lang = navigator.language.split('-')[0];
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const identity = {scheme:'SLH-DSA-SHA2-128s', publicKey:'0x'+'33'.repeat(32)};
  Promise.all([
    Preferences.set({key:'xkey_language', value:lang}),
    Preferences.set({key:'xkey_theme', value:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'})
  ]).then(() => createRoot(document.querySelector('main')).render(
    <ThemeProvider><LanguageProvider>
      {['?native','?home'].includes(location.search) ? <Home/> : location.search === '?picker' ? <ConfirmProvider>
        <XLayerPQ standalone vault={'44'.repeat(32)} decoy={false} lockKey="fixture" />
      </ConfirmProvider> : <AccountManager identity={identity} selected="fixture" vault={'44'.repeat(32)} decoy={false} go={()=>{}} />}
    </LanguageProvider></ThemeProvider>
  ));`;
const { output } = await build({
  define: { 'import.meta.env.VITE_XKEY_COMPANION': '"true"' },
  configFile: false, envFile: false, publicDir: false, logLevel: 'error',
  plugins: [tailwind(), {
    name: 'account-fixture', enforce: 'pre',
    transform(source, id) {
      if (id.endsWith('/XLayerPQ.tsx')) return source
        .replace("'../features/pq/keyStore'", "'fixture-store'")
        .replace("'../workers/pq.worker?worker&inline'", "'fixture-worker'");
    },
    resolveId(id) {
      if (id === 'fixture.jsx') return '/fixture.jsx';
      if (['fixture-store','fixture-worker'].includes(id)) return id;
    },
    load(id) {
      if (id === '/fixture.jsx') return accountEntry;
      if (id === 'fixture-store') return `
        export const listKeys = async () => ['A','B'];
        export const readKey = async (_, key) => key;
        export function addKey() { throw Error('read only'); }`;
      if (id === 'fixture-worker') return `export default class {
        postMessage({op, sealed}) {
          if (op !== 'open') throw Error('open only');
          this.onmessage({data:{identity:${JSON.stringify(identities)}[['A','B'].indexOf(sealed)]}});
        }
        terminate() {}
      }`;
    },
  }],
  build: { write: false, minify: false, cssCodeSplit: true,
    rollupOptions: { input: ['companion/index.html', 'fixture.jsx'] } },
});
const assets = new Map(output.map(item => ['/' + item.fileName, item.code ?? item.source]));
const entry = output.find(item => item.isEntry && item.facadeModuleId.endsWith('/fixture.jsx'));
assets.set('/account', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  ${[...entry.viteMetadata.importedCss].map(css => `<link rel="stylesheet" href="/${css}">`).join('')}
  <main></main><script type="module" src="/${entry.fileName}"></script>`);
const origin = 'https://offline.invalid';
const hash = '0x' + 'ab'.repeat(32);
const common = { from: '0x' + '11'.repeat(20), to: '0x' + '22'.repeat(20),
  blockNumber: '0x2a', blockHash: '0x' + 'cd'.repeat(32) };
const chainId = '0xc4';
// Hosted Ubuntu runners provide Chrome, but npm ci does not download Chromium.
const browser = await chromium.launch(process.env.GITHUB_ACTIONS === 'true' ? { channel: 'chrome' } : {});
async function exercise(locale, isMobile, colorScheme) {
  const { default: dict } = await import(`../src/locales/${locale}.ts`);
  const context = await browser.newContext({ locale, isMobile, hasTouch: isMobile, colorScheme,
    viewport: isMobile ? { width: 360, height: 844 } : { width: 1366, height: 900 },
    serviceWorkers: 'block', offline: true });
  const errors = [];
  let status = null;
  let nonce = 0;
  const calls = [];
  try {
    await context.routeWebSocket('**/*', socket => { errors.push('socket'); void socket.close(); });
    await context.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname === '/companion/' ? '/companion/index.html' : url.pathname;
      if (url.origin === origin && path === '/logo.png') return route.fulfill({status:204});
      if (url.origin === origin && assets.has(path)) {
        const contentType = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html';
        return route.fulfill({ contentType, body: assets.get(path) });
      }
      if (['https://rpc.xlayer.tech/', 'https://xlayerrpc.okx.com/'].includes(req.url()) && req.method() === 'POST') {
        const { id, method, params } = req.postDataJSON();
        const block = '0x2a';
        const target = method === 'eth_call' ? params[0].to : params[0];
        const index = accounts.indexOf(target);
        const respond = result => route.fulfill({ headers: { 'access-control-allow-origin': origin },
          json: { jsonrpc: '2.0', id, result } });
        if (method === 'eth_blockNumber' && !params.length) return respond(block);
        if (index >= 0 && params[1] === block) {
          if (method === 'eth_getCode') return respond(runtime);
          if (method === 'eth_getBalance') return respond('0x100000000000000000');
          if (method === 'eth_call') {
            const name = v2.parseTransaction(params[0]).name;
            const values = { keyHash: fingerprint(identities[index]), scheme: 1, cachedKey: '0x',
              nonce, epoch: 0, messageNonce: 0 };
            if (Object.hasOwn(values, name)) return respond(v2.encodeFunctionResult(name,[values[name]]));
          }
        }
        const replies = {
          eth_chainId: chainId,
          eth_getTransactionReceipt: status && { ...common, transactionHash: hash, status,
            gasUsed: '0x5208', effectiveGasPrice: '0x3b9aca00', logs: [] },
          eth_getTransactionByHash: { ...common, hash, chainId, input: '0x', value: '0x0' },
        };
        if (Object.hasOwn(replies, method) && JSON.stringify(params) === JSON.stringify(method === 'eth_chainId' ? [] : [hash])) {
          calls.push(method);
          return route.fulfill({ headers: { 'access-control-allow-origin': origin },
            json: { jsonrpc: '2.0', id, result: replies[method] } });
        }
      }
      errors.push(url.hostname);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', err => errors.push(err.name));
    page.setDefaultTimeout(5000);
    const html = page.locator('html');
    async function layout() {
      await expect(html).toHaveCSS('direction', locale === 'ar' ? 'rtl' : 'ltr');
      await expect.poll(() => html.evaluate(el => el.classList.contains('dark'))).toBe(colorScheme === 'dark');
      assert.ok(await html.evaluate(el => el.scrollWidth <= innerWidth + 1), 'horizontal overflow');
    }
    await page.goto(origin + '/account?home');
    await expect(page.getByText('Synthetic B')).toBeVisible();
    await expect(page.locator('header a')).toHaveAttribute('href', `/companion/?theme=${colorScheme}#${locale}`);
    await layout();
    await page.goto(origin + '/account?native');
    await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}}));
    const launcher = page.locator('header [aria-haspopup="dialog"]');
    await launcher.click();
    const sheet = page.getByRole('dialog');
    const canonical = 'https://xkey.xlayer.my/companion/';
    await expect(sheet.getByRole('link')).toHaveAttribute('href',canonical);
    const image = sheet.locator('svg[role="img"]');
    await expect(image).toBeVisible();
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { QRCodeSVG } = await import('qrcode.react');
    const reference = renderToStaticMarkup(createElement(QRCodeSVG,{value:canonical,size:224,marginSize:4}));
    assert.equal(await image.locator('path').last().getAttribute('d'), [...reference.matchAll(/ d="([^"]+)"/g)].at(-1)[1]);
    await sheet.getByRole('button',{name:dict.common.copy,exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>window.copied)).toBe(canonical);
    await layout();
    await page.keyboard.press('Escape');
    await expect(launcher).toBeFocused();
    for (const [view,index] of Object.entries({activate:0,find:0,receive:1,send:1,sync:1,history:0,verify:2,unknown:0})) {
      await page.goto(`${origin}/companion/?view=${view}#${locale}`);
      await expect(page.locator('nav button').nth(index)).toHaveAttribute('aria-pressed','true');
      await expect(page.locator('header a[href="/"]')).toBeVisible();
      if (view==='history') await expect(page.locator('details').first()).toHaveJSProperty('open',true);
      await layout();
    }
    assert.equal(calls.length,0);
    await page.goto(`${origin}/companion/?tx=${hash}`);
    const slip = page.locator('.tx-slip');
    for (const state of ['pending', 'success', 'failed']) {
      if (state !== 'pending') {
        status = state === 'success' ? '0x1' : '0x0';
        calls.length = 0;
        await page.reload();
      }
      await expect(slip).toHaveAttribute('data-state', state);
      await expect(slip.locator('[aria-live]')).toHaveText(dict.slip[state]);
      await expect(html).toHaveAttribute('lang', locale);
      await expect(slip.getByText(hash, { exact: true })).toBeVisible();
      if (!status) {
        await expect(slip.locator('.tx-actions button.primary')).toBeEnabled();
        await expect(slip.getByText('JSON')).toHaveCount(0);
      } else {
        await expect(slip.getByText('#42')).toBeVisible();
        await expect(slip.getByText('0.000021 OKB')).toBeVisible();
        await expect(slip.getByText(common.from)).toBeVisible();
        await expect(slip.getByText('JSON')).toBeVisible();
        assert.ok(calls.includes('eth_getTransactionByHash'));
      }
      assert.ok(calls.includes('eth_getTransactionReceipt'));
      await layout();
    }
    await page.goto(origin + '/account');
    const button = name => page.getByRole('button', { name, exact: true });
    await expect(button(dict.journey.find)).toBeEnabled();
    for (const view of ['activate','receive','send','history']) {
      await expect(page.locator(`a[href*="view=${view}"]`)).toHaveAttribute('href',`/companion/?theme=${colorScheme}&view=${view}#${locale}`);
    }
    await expect(button(dict.journey.receive)).toBeDisabled();
    await layout();
    await button(dict.pq.next).click();
    await expect(page.getByText(dict.activation.backup, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(dict.activation.backup, { exact: true })).toBeVisible();
    await button(dict.journey.find).click();
    await expect(page.getByText(dict.journey.original, { exact: false })).toBeVisible();
    await expect(button(dict.journey.receive)).toBeDisabled();
    await layout();
    if (isMobile) {
      await page.goto(origin + '/account?picker');
      await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
      for (const width of [360, 390, 412, 480]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(page.getByText(dict.pqUi.basic, {exact:true})).toBeVisible();
        await layout();
        await page.locator('[data-task="open"]').click();
        await expect(page.locator('input:checked')).toHaveCount(0);
        await page.getByRole('radio').first().check();
        await button(dict.pq.choose).click();
        await expect(page.getByText(dict.activation.unknown, {exact:false}).first()).toBeVisible();
        await layout();
        await page.getByText(dict.pqUi.advanced, {exact:true}).click();
        await expect(page.locator('[data-task="attest"]')).toBeVisible();
        await layout();
        await button(dict.pqUi.changeKey).first().click();
      }
    }
    if (locale === 'en' && !isMobile && colorScheme === 'light') {
      await page.goto(origin + '/account?picker');
      await button(dict.companion.urlQr).click();
      await expect(sheet.getByRole('link')).toHaveAttribute('href',origin+'/companion/?theme=light#en');
      await sheet.getByRole('button',{name:dict.common.close}).click();
      const qr = page.locator('svg[width="360"]');
      for (const index of [0, 1, 0]) {
        await page.locator('[data-task="open"]').click();
        await expect(button(dict.pq.choose)).toBeDisabled();
        await expect(page.locator('input:checked')).toHaveCount(0);
        await page.getByRole('radio').nth(index).check();
        await button(dict.pq.choose).click();
        await expect(page.getByText(accounts[index], {exact:true})).toBeVisible();
        await expect(page.getByText(accounts[1-index])).toHaveCount(0);
        await expect(qr).toHaveCount(0);
        await button(dict.journey.find).click();
        await expect(qr).toBeVisible();
        await expect(button(dict.journey.receive)).toBeDisabled();
        await expect(page.getByText(dict.journey.unverified).first()).toBeVisible();
        await button(dict.pqUi.changeKey).click();
        await expect(qr).toHaveCount(0);
        await expect(page.getByText(accounts[index])).toHaveCount(0);
      }
      await page.addInitScript(sender => {
        const listeners = new Map();
        window.gas = sender;
        window.okxwallet = {
          on: (name, fn) => listeners.set(name, fn),
          removeListener: name => listeners.delete(name),
          request: async ({method}) => {
            if (method === 'eth_requestAccounts') return [window.gas];
            if (method === 'eth_chainId') return '0xc4';
            throw Error('unexpected provider call');
          },
        };
        window.changed = () => listeners.get('accountsChanged')();
      }, common.from);
      await page.goto(origin + '/companion/');
      const connect = page.locator('button.wallet');
      const prepare = page.locator('nav').getByText(dict.companion.prepare, {exact:true});
      const field = name => page.getByLabel(name, {exact:true});
      const account = field(dict.pq.account);
      const packet = page.locator('textarea[readonly]');
      await connect.click();
      await prepare.click();
      await account.fill(accounts[0]);
      await field(dict.pq.recipient).fill(common.to);
      await field(dict.pq.amount).fill('1');
      await button(dict.pq.review).click();
      const first = JSON.parse(await packet.inputValue());
      assert.equal(first.relay, common.from);
      await expect(qr.first()).toBeVisible();
      await page.clock.setFixedTime(new Date(Number(first.deadline)*1000));
      await expect(page.getByRole('timer')).toHaveText(dict.journey.expired);
      await expect(packet).toHaveCount(0);
      await expect(qr).toHaveCount(0);
      nonce++;
      await button(dict.journey.regenerate).click();
      const next = JSON.parse(await packet.inputValue());
      assert.equal(next.nonce, '1');
      assert.ok(Number(next.deadline) > Number(first.deadline));
      assert.deepEqual(next.action, first.action);
      await page.evaluate(() => window.changed());
      await expect(account).toHaveValue('');
      await expect(qr).toHaveCount(0);
      await expect(packet).toHaveCount(0);
      await connect.click();
      await account.fill(accounts[1]);
      await button(dict.activation.sync).click();
      await expect(qr.first()).toBeVisible();
      await page.evaluate(other => { window.gas = other; }, common.to);
      await connect.click();
      await expect(connect).toHaveAttribute('title', common.to);
      await expect(packet).toHaveCount(0);
      await expect(qr).toHaveCount(0);
      await expect(account).toHaveValue('');
      const saved = new Map();
      const storage = {getItem:k=>saved.get(k) ?? null, setItem:(k,v)=>saved.set(k,v)};
      for (const [i, address] of accounts.entries()) {
        assert.ok(recordActivity({sender:common.from, account:address, target:address,
          hash:i ? '0x'+'bc'.repeat(32) : hash, inputHash:keccak256('0x'), state:'submitted'}, storage));
      }
      await page.evaluate(entries => {
        for (const [key,value] of entries) localStorage.setItem(key,value);
      }, [...saved]);
      status = null;
      await page.reload();
      await prepare.click();
      await expect(account).toHaveValue('');
      await expect(qr).toHaveCount(0);
      await page.locator('summary').filter({hasText:dict.journey.activity}).click();
      const row = page.locator('details button').filter({hasText:accounts[0]});
      await expect(row).toHaveCount(0);
      await connect.click();
      await expect(row).toBeVisible();
      await expect(account).toHaveValue('');
      await row.click();
      await expect(account).toHaveValue(accounts[0]);
      await expect(slip).toHaveAttribute('data-state','pending');
      await expect(qr).toHaveCount(0);
      await button(dict.activation.sync).click();
      assert.equal(JSON.parse(await packet.inputValue()).account, accounts[0]);
      await expect(qr.first()).toBeVisible();
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error({ locale, isMobile, colorScheme, calls, errors });
    throw error;
  } finally {
    await context.close();
  }
}
try {
  for (const locale of ['vi', 'en', 'ar']) {
    for (const mobile of [false, true]) {
      for (const theme of ['light', 'dark']) await exercise(locale, mobile, theme);
    }
    console.log(`Offline ${locale}: desktop/mobile light/dark receipt + account OK`);
  }
} finally {
  await browser.close();
}
await checkContracts();

