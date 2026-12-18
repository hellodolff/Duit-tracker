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
  assert.equal(await page.locator('.segmented [data-action="money-tab"]').count(), 3);
  assert.equal(await page.locator('#bottom-nav .nav-item').count(), 5);
  assert.equal((await page.locator('#bottom-nav .nav-item').nth(2).innerText()).trim(), 'Uang');
  log('uang page has wallet, kantong, and kartu tabs', 'ok');

  await page.locator('.segmented [data-action="money-tab"][data-tab="goals"]').click();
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
  await page.locator('.segmented [data-action="money-tab"][data-tab="wallet"]').click();
  assert.equal((await page.locator('[data-testid="total-cash"]').innerText()).trim(), 'Rp750.000');
  log('isi kantong does not change total cash', 'ok');

  await page.locator('.segmented [data-action="money-tab"][data-tab="goals"]').click();
  await page.locator('[data-goal-id]').first().click();
  await page.locator('#sheet [data-action="withdraw-goal"]').click();
  await fillMoney('50000');
  await submitSheet();
  assert.match(await page.locator('[data-goal-id]').first().innerText(), /Rp150\.000/);
  log('tarik dari kantong', 'ok');

  // Kartu kredit: kewajiban, bukan kas.
  await page.locator('.segmented [data-action="money-tab"][data-tab="cards"]').click();
  await page.locator('[data-action="add-card"]').first().click();
  await page.locator('#sheet input[name="name"]').fill('BCA Mastercard');
  await page.locator('#sheet input[name="last4"]').fill('4242');
  await page.locator('#sheet input[name="amount"]').fill('10000000');
  await submitSheet();
  await page.waitForSelector('[data-card-id]');
  assert.equal((await page.locator('[data-testid="total-card-bill"]').innerText()).trim(), 'Rp0');
  log('create credit card', 'ok');

  await page.locator('[data-card-id]').first().click();
  await page.locator('#sheet [data-action="card-charge"]').click();
  await fillMoney('300000');
  await submitSheet();
  assert.equal((await page.locator('[data-testid="total-cash"]').innerText()).trim(), 'Rp750.000');
  assert.equal((await page.locator('[data-testid="total-card-bill"]').innerText()).trim(), 'Rp300.000');
  log('card charge adds bill without changing cash', 'ok');

  await page.locator('[data-card-id]').first().click();
  await page.locator('#sheet [data-action="card-refund"]').click();
  await fillMoney('50000');
  await submitSheet();
  assert.equal((await page.locator('[data-testid="total-card-bill"]').innerText()).trim(), 'Rp250.000');
  log('card refund reduces bill', 'ok');

  await page.locator('[data-card-id]').first().click();
  await page.locator('#sheet [data-action="card-pay"]').click();
  await fillMoney('100000');
  await submitSheet();
  assert.equal((await page.locator('[data-testid="total-cash"]').innerText()).trim(), 'Rp650.000');
  assert.equal((await page.locator('[data-testid="total-card-bill"]').innerText()).trim(), 'Rp150.000');
  assert.match(await page.locator('[data-card-id]').first().innerText(), /Rp9\.850\.000/);
  log('card payment reduces cash and bill', 'ok');

  await page.locator('[data-nav="home"]').click();
  const navBefore = await page.locator('#bottom-nav').boundingBox();
  const isScrollable = await page.locator('.page').evaluate((el) => el.scrollHeight > el.clientHeight + 10);
  assert.equal(isScrollable, true);
  await page.locator('.page').evaluate((el) => el.scrollTo(0, 400));
  await page.waitForTimeout(150);
  const navAfter = await page.locator('#bottom-nav').boundingBox();
  assert.equal(Math.round(navAfter.y), Math.round(navBefore.y));
  log('bottom nav stays fixed while content scrolls', 'ok');

  await page.locator('[data-action="home-tab"][data-tab="analytics"]').click();
  await page.waitForSelector('#cashflow-chart');
  assert.equal(await page.locator('#cashflow-chart').count(), 1);
  assert.match(await page.locator('.hero-amount').innerText(), /Rp500\.000/);
  log('analytics charts and card liability in net worth', 'ok');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.hero-amount');
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp500.000');
  const heroSub = await page.locator('.hero-sub').innerText();
  assert.match(heroSub, /Total kas Rp650\.000/);
  assert.match(heroSub, /Di kantong Rp150\.000/);
  const expenseStat = page.locator('.stat-grid .stat-card').filter({ hasText: 'Pengeluaran' }).first();
  assert.match(await expenseStat.innerText(), /Rp500\.000/);
  assert.match(await page.locator('.hero-foot').innerText(), /Rp500\.000/);
  const expenseSplit = await expenseStat.locator('.stat-split').innerText();
  assert.match(expenseSplit, /Wallet Rp250\.000/);
  assert.match(expenseSplit, /Kartu kredit Rp250\.000/);
  log('home shows available cash and combined expense', 'ok');

  // Cicilan: pembelian baru, jadwal, pembayaran, dan pengaruh kas.
  await page.locator('[data-nav="money"]').click();
  await page.locator('.segmented [data-action="money-tab"][data-tab="cards"]').click();
  await page.waitForSelector('.credit-card');
  await page.locator('.credit-card').first().click();
  await page.locator('#sheet [data-action="card-installments"]').click();
  await page.locator('[data-action="new-installment"]').click();
  await page.locator('#sheet select[name="source_tx_id"]').selectOption('');
  await page.locator('#sheet input[name="name"]').fill('Belanja Handphone');
  await page.locator('#sheet input[name="principal_amount"]').fill('100000');
  await page.locator('#sheet input[name="tenor"]').fill('2');
  await page.locator('#sheet input[name="fee_rate"]').fill('0');
  await page.locator('#sheet input[name="monthly_amount"]').fill('50000');
  await page.locator('#sheet input[name="start_date"]').fill('2026-12-01');
  await submitSheet();

  await page.locator('[data-nav="money"]').click();
  await page.locator('.segmented [data-action="money-tab"][data-tab="cards"]').click();
  await page.waitForSelector('.credit-card');
  await page.locator('.credit-card').first().click();
  await page.locator('#sheet [data-action="card-installments"]').click();
  await page.waitForSelector('[data-installment-id]');
  await page.locator('[data-installment-id]').first().click();
  await page.waitForSelector('#sheet [data-action="pay-installment"]');
  await page.locator('#sheet [data-action="pay-installment"]').click();
  await fillMoney('50000');
  await page.locator('#sheet select[name="pocket_id"]').selectOption({ index: 1 });
  await page.locator('#sheet input[name="date"]').fill('2026-12-01');
  await page.locator('#sheet button[type="submit"]').click();
  await page.waitForSelector('#sheet [data-action="pay-installment"]', { timeout: 10000 });
  await page.locator('#sheet-close').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'), null, { timeout: 10000 });

  await page.locator('[data-nav="home"]').click();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp450.000');
  const expenseStatAfter = page.locator('.stat-grid .stat-card').filter({ hasText: 'Pengeluaran' }).first();
  assert.match(await expenseStatAfter.innerText(), /Rp600\.000/);
  const splitAfter = await expenseStatAfter.locator('.stat-split').innerText();
  assert.match(splitAfter, /Wallet Rp250\.000/);
  assert.match(splitAfter, /Kartu kredit Rp350\.000/);
  log('installment creates bill, payment reduces cash', 'ok');

  // Penyesuaian saldo wallet: menambah kas tanpa mengubah pemasukan/pengeluaran.
  await page.locator('[data-nav="money"]').click();
  await page.locator('.segmented [data-action="money-tab"][data-tab="wallet"]').click();
  await page.locator('[data-wallet-id]').first().click();
  await page.locator('#sheet [data-action="adjust-pocket"]').click();
  await page.locator('#sheet select[name="mode"]').selectOption('in');
  await fillMoney('25000');
  await submitSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp475.000');
  const incomeStat = page.locator('.stat-grid .stat-card').filter({ hasText: 'Pemasukan' }).first();
  assert.match(await incomeStat.innerText(), /Rp1\.000\.000/);
  log('wallet adjustment changes cash but not income', 'ok');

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
