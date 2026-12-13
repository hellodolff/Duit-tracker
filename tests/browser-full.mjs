import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const errors = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
await context.addInitScript(() => {
  try {
    localStorage.setItem('ruang-uang-auth-enabled', '1');
    localStorage.setItem('ruang-uang-force-local', '1');
  } catch {}
});
const page = await context.newPage();
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

const log = (label, value = 'ok') => console.log(`${label}: ${value}`);
const cash = async () => {
  await page.waitForFunction(() => document.querySelector('[data-nav="home"]')?.classList.contains('active'));
  return (await page.locator('.hero-amount').innerText()).trim();
};

async function submitSheet() {
  await page.locator('#sheet button[type="submit"]').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'));
  await page.waitForTimeout(250);
}
async function closeSheet() {
  await page.locator('#sheet-close').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'));
}
async function quick(action) {
  await page.locator('#fab').click();
  await page.locator(`#sheet [data-action="${action}"]`).click();
}
async function money(value) {
  await page.locator('#sheet input[name="amount"]').fill(value);
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('[data-action="auth-mode"][data-mode="signup"]').click();
  await page.locator('#auth-form input[name="name"]').fill('Siti Aminah');
  await page.locator('#auth-form input[name="email"]').fill(`siti${Date.now()}@contoh.com`);
  await page.locator('#auth-form input[name="password"]').fill('rahasia123');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.locator('#sheet input[name="name"]').fill('Dompet Utama');
  await submitSheet();
  log('signup');

  await quick('add-income');
  await money('1000000');
  await submitSheet();
  assert.equal(await cash(), 'Rp1.000.000');

  // Utang
  await quick('add-debt');
  await page.locator('#sheet input[name="lender_name"]').fill('Andi');
  await money('5000000');
  await submitSheet();
  assert.equal(await cash(), 'Rp6.000.000');
  log('debt disbursement adds cash without income');

  await page.locator('[data-nav="transactions"]').click();
  await page.locator('[data-action="open-debts"]').click();
  await page.locator('#sheet [data-debt-id]').first().click();
  await page.locator('#sheet [data-action="pay-debt"]').click();
  await money('1000000');
  await submitSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp5.000.000');
  log('debt payment reduces cash');

  await page.locator('[data-nav="transactions"]').click();
  await page.locator('[data-action="open-debts"]').click();
  await page.locator('#sheet [data-debt-id]').first().click();
  assert.match(await page.locator('#sheet').innerText(), /Rp4\.000\.000/);
  await closeSheet();
  log('remaining debt', 'Rp4.000.000');

  // Piutang
  await quick('add-receivable');
  await page.locator('#sheet input[name="borrower_name"]').fill('Budi');
  await money('2000000');
  await submitSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp3.000.000');
  log('receivable disbursement reduces cash');

  await page.locator('[data-nav="transactions"]').click();
  await page.locator('[data-action="open-receivables"]').click();
  await page.locator('#sheet [data-receivable-id]').first().click();
  await page.locator('#sheet [data-action="pay-receivable"]').click();
  await money('500000');
  await submitSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp3.500.000');
  log('receivable payment increases cash');

  // Investasi
  await page.locator('[data-nav="investments"]').click();
  await page.locator('[data-action="add-investment"]').first().click();
  await page.locator('#sheet input[name="name"]').fill('BBCA');
  await page.locator('#sheet input[name="price"]').fill('5000');
  await submitSheet();
  await page.locator('[data-investment-id]').first().click();
  await page.locator('#sheet [data-action="invest-buy"]').click();
  await page.locator('#sheet input[name="units"]').fill('100');
  await submitSheet();
  assert.equal(await page.locator('#investment-growth-chart').count(), 1);
  assert.match(await page.locator('.hero-amount').innerText(), /Rp500\.000/);
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp3.000.000');
  log('investment buy moves cash to asset');

  await page.locator('[data-nav="investments"]').click();
  await page.locator('[data-investment-id]').first().click();
  await page.locator('#sheet [data-action="invest-sell"]').click();
  await page.locator('#sheet input[name="units"]').fill('50');
  await page.locator('#sheet input[name="price"]').fill('6000');
  await submitSheet();
  log('investment sell recorded');

  await page.locator('[data-investment-id]').first().click();
  assert.match(await page.locator('#sheet').innerText(), /Rp50\.000/);
  await closeSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp3.300.000');
  log('investment sell returns cash, realized profit Rp50.000');

  // Edit transaksi
  await page.locator('[data-nav="transactions"]').click();
  const incomeRow = page.locator('[data-tx-id]').filter({ hasText: 'Pemasukan' }).first();
  await incomeRow.click();
  await page.locator('#sheet [data-action="edit-transaction"]').click();
  await money('1200000');
  await submitSheet();
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp3.500.000');
  log('edit recalculates balances');

  // Hapus transaksi
  await page.locator('[data-nav="transactions"]').click();
  await page.locator('[data-tx-id]').filter({ hasText: 'Pemasukan' }).first().click();
  await page.locator('#sheet [data-action="delete-transaction"]').click();
  await page.locator('#sheet [data-action="confirm-yes"]').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'));
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp2.300.000');
  log('delete recalculates balances');

  // Tema gelap
  await page.locator('[data-nav="profile"]').click();
  await page.locator('[data-action="open-theme"]').click();
  await page.locator('[data-theme-value="dark"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.locator('[data-nav="home"]').click();
  assert.equal(await cash(), 'Rp2.300.000');
  log('dark mode persists data');

  // Ekspor CSV
  await page.locator('[data-nav="profile"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-action="export-data"]').click()
  ]);
  assert.match(download.suggestedFilename(), /^ruang-uang-\d{4}-\d{2}-\d{2}\.csv$/);
  log('CSV export', download.suggestedFilename());

  // Filter & pencarian
  await page.locator('[data-nav="transactions"]').click();
  await page.locator('#tx-search').fill('BBCA');
  await page.waitForTimeout(300);
  assert.ok((await page.locator('#tx-list').innerText()).includes('BBCA'));
  log('search works');
  await page.locator('#tx-search').fill('');
  await page.locator('[data-action="tx-type"][data-type="expense"]').click();
  log('type filter works');

  await page.locator('[data-action="reset-filters"]').first().click();
  await page.locator('[data-filter="date_from"]').fill('2030-01-01');
  await page.waitForTimeout(350);
  assert.match(await page.locator('#tx-list').innerText(), /Tidak ada transaksi/);
  await page.locator('[data-action="reset-filters"]').first().click();
  log('date filter works');

  // Kategori kustom
  await page.locator('[data-nav="home"]').click();
  await quick('add-expense');
  await money('75000');
  await page.locator('#sheet [data-action="add-category"]').click();
  await page.locator('#sheet input[name="name"]').fill('Asuransi');
  await page.locator('#sheet button[type="submit"]').click();
  await page.waitForSelector('#sheet select[name="category_id"]');
  assert.ok((await page.locator('#sheet select[name="category_id"] option').allInnerTexts()).includes('Asuransi'));
  await page.locator('#sheet select[name="category_id"]').selectOption({ label: 'Asuransi' });
  await submitSheet();
  assert.equal(await cash(), 'Rp2.225.000');
  log('custom category');

  // Rentang custom
  await page.locator('[data-action="home-tab"][data-tab="analytics"]').click();
  await page.waitForSelector('#cashflow-chart');
  await page.locator('[data-action="set-range"][data-range="custom"]').click();
  await page.locator('#sheet input[name="from"]').fill('2026-01-01');
  await page.locator('#sheet input[name="to"]').fill('2026-12-31');
  await submitSheet();
  assert.ok(await page.locator('[data-action="set-range"][data-range="custom"]').getAttribute('class').then((c) => c.includes('active')));
  log('custom range');

  log('browser errors', errors.length ? errors.join(' | ') : 'none');
  assert.deepEqual(errors, []);
  console.log('\nFULL TEST PASSED');
} catch (err) {
  console.error('\nFULL TEST FAILED');
  console.error(err.message);
  console.error('URL:', page.url());
  try { console.error('ROOT:', (await page.locator('#root').innerText()).slice(0, 600)); } catch {}
  try { console.error('SHEET:', (await page.locator('#sheet').innerText()).slice(0, 600)); } catch {}
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
