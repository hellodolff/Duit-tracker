import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const errors = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
await context.addInitScript(() => {
  try {
    localStorage.setItem('ruang-uang-auth-enabled', '1');
    localStorage.setItem('ruang-uang-force-local', '1');
  } catch {}
});
const page = await context.newPage();

page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

const log = (label, value) => console.log(`${label}: ${value}`);

async function submitSheet() {
  await page.locator('#sheet button[type="submit"]').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'), null, { timeout: 10000 });
}

async function fillMoney(value) {
  const input = page.locator('#sheet input[name="amount"]');
  await input.fill(value);
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#auth-form');
  log('auth screen', 'ok');

  await page.locator('[data-action="auth-mode"][data-mode="signup"]').click();
  await page.locator('#auth-form input[name="name"]').fill('Budi Santoso');
  await page.locator('#auth-form input[name="email"]').fill(`budi${Date.now()}@contoh.com`);
  await page.locator('#auth-form input[name="password"]').fill('rahasia123');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.waitForSelector('#sheet.is-open');
  log('signup + onboarding', 'ok');

  await page.locator('#sheet input[name="name"]').fill('Dompet Utama');
  await submitSheet();
  await page.waitForSelector('.hero-amount');
  assert.match(await page.locator('.hero-amount').innerText(), /Rp0/);
  log('first pocket', 'ok');

  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-income"]').click();
  await fillMoney('1000000');
  await submitSheet();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp1.000.000');
  log('income', 'ok');

  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-expense"]').click();
  await fillMoney('250000');
  await submitSheet();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp750.000');
  log('expense', 'ok');

  await page.locator('[data-nav="money"]').click();
  await page.locator('[data-action="add-wallet"]').first().click();
  await page.locator('#sheet input[name="name"]').fill('Tabungan');
  await submitSheet();
  log('second wallet', 'ok');

  await page.locator('[data-action="transfer"]').first().click();
  await fillMoney('100000');
  const from = await page.locator('#sheet select[name="pocket_id"] option').filter({ hasText: 'Dompet Utama' }).getAttribute('value');
  const to = await page.locator('#sheet select[name="to_pocket_id"] option').filter({ hasText: 'Tabungan' }).getAttribute('value');
  await page.locator('#sheet select[name="pocket_id"]').selectOption(from);
  await page.locator('#sheet select[name="to_pocket_id"]').selectOption(to);
  await submitSheet();
  assert.equal((await page.locator('[data-testid="total-cash"]').innerText()).trim(), 'Rp750.000');
  log('transfer keeps total cash', 'ok');

  await page.waitForSelector('[data-action="money-tab"]');
  assert.equal(await page.locator('[data-action="money-tab"]').count(), 2);
  assert.equal(await page.locator('#bottom-nav .nav-item').count(), 5);
  assert.equal((await page.locator('#bottom-nav .nav-item').nth(2).innerText()).trim(), 'Uang');
  log('uang page has wallet and kantong tabs', 'ok');

  await page.locator('[data-action="money-tab"][data-tab="goals"]').click();
  await page.locator('[data-action="add-goal"]').first().click();
  await page.locator('#sheet input[name="name"]').fill('Dana Darurat');
  await fillMoney('500000');
  await submitSheet();
  await page.waitForSelector('[data-goal-id]');
  log('create kantong', 'ok');

  await page.locator('[data-goal-id]').first().click();
  await page.locator('#sheet [data-action="allocate-goal"]').click();
  await fillMoney('200000');
  await submitSheet();
  assert.match(await page.locator('[data-goal-id]').first().innerText(), /Rp200\.000/);
  await page.locator('[data-action="money-tab"][data-tab="wallet"]').click();
  assert.equal((await page.locator('[data-testid="total-cash"]').innerText()).trim(), 'Rp750.000');
  log('isi kantong does not change total cash', 'ok');

  await page.locator('[data-action="money-tab"][data-tab="goals"]').click();
  await page.locator('[data-goal-id]').first().click();
  await page.locator('#sheet [data-action="withdraw-goal"]').click();
  await fillMoney('50000');
  await submitSheet();
  assert.match(await page.locator('[data-goal-id]').first().innerText(), /Rp150\.000/);
  log('tarik dari kantong', 'ok');

  await page.locator('[data-nav="home"]').click();
  await page.locator('[data-action="home-tab"][data-tab="analytics"]').click();
  await page.waitForSelector('#cashflow-chart');
  assert.equal(await page.locator('#cashflow-chart').count(), 1);
  log('analytics charts', 'ok');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.hero-amount');
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp750.000');
  log('persistence after reload', 'ok');

  await page.locator('[data-nav="profile"]').click();
  await page.locator('[data-action="logout"]').click();
  await page.locator('[data-action="confirm-yes"]').click();
  await page.waitForSelector('#auth-form');
  log('logout', 'ok');

  const email = await page.locator('#auth-form input[name="email"]').getAttribute('placeholder');
  assert.ok(email);

  const sw = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const source = await (await fetch('./sw.js')).text();
    const cacheName = source.match(/const CACHE = '([^']+)'/)?.[1];
    const names = await caches.keys();
    const cache = await caches.open(cacheName);
    return { names, cacheName, count: (await cache.keys()).length };
  });
  assert.ok(sw.names.includes(sw.cacheName));
  assert.ok(sw.count >= 20);
  log('service worker offline cache', `${sw.count} files`);

  log('browser errors', errors.length ? errors.join(' | ') : 'none');
  assert.deepEqual(errors, []);
  console.log('\nSMOKE TEST PASSED');
} catch (err) {
  console.error('\nSMOKE TEST FAILED');
  console.error(err.message);
  console.error('URL:', page.url());
  try { console.error('SHEET:', (await page.locator('#sheet').innerText()).slice(0, 600)); } catch {}
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
