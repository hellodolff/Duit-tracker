// Scan struk dengan respons Gemini di-stub, supaya alur UI bisa diuji tanpa API asli.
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
  if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

const log = (label, value) => console.log(`${label}: ${value}`);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const RECEIPT = { amount: 450680, date: '2026-12-17', merchant: 'Samudra Sukses Mandiri', category: 'Belanja' };
let respond = { status: 200, body: RECEIPT };
let lastRequest = null;

await page.route('**/functions/v1/receipt-scan', async (route) => {
  lastRequest = route.request().postDataJSON();
  await route.fulfill({ status: respond.status, contentType: 'application/json', body: JSON.stringify(respond.body) });
});

async function submitSheet() {
  await page.locator('#sheet button[type="submit"]').click();
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'), null, { timeout: 10000 });
}

async function uploadReceipt() {
  await page.locator('#sheet input[data-scan-file]').setInputFiles({ name: 'struk.png', mimeType: 'image/png', buffer: PNG });
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('[data-action="auth-mode"][data-mode="signup"]').click();
  await page.locator('#auth-form input[name="name"]').fill('Budi Santoso');
  await page.locator('#auth-form input[name="email"]').fill(`budi${Date.now()}@contoh.com`);
  await page.locator('#auth-form input[name="password"]').fill('rahasia123');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.waitForSelector('#sheet.is-open');
  await page.locator('#sheet input[name="name"]').fill('Dompet Utama');
  await submitSheet();
  await page.waitForSelector('.hero-amount');

  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-income"]').click();
  assert.equal(await page.locator('#sheet [data-scan-receipt]').count(), 0);
  await page.locator('#sheet input[name="amount"]').fill('1000000');
  await submitSheet();
  log('form pemasukan tanpa scan', 'ok');

  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-expense"]').click();
  await page.waitForSelector('#sheet [data-scan-receipt]');
  await uploadReceipt();
  await page.waitForFunction(() => document.querySelector('#sheet input[name="amount"]').value === 'Rp450.680');
  assert.equal(await page.locator('#sheet input[name="date"]').inputValue(), '2026-12-17');
  assert.equal(await page.locator('#sheet input[name="note"]').inputValue(), 'Samudra Sukses Mandiri');
  assert.equal(await page.locator('#sheet select[name="category_id"]').inputValue(), 'shopping');
  assert.equal(lastRequest.mimeType, 'image/jpeg');
  assert.ok(lastRequest.image.length > 0);
  assert.ok(lastRequest.categories.includes('Belanja'));
  await page.waitForSelector('#sheet .receipt-msg.ok');
  log('scan struk mengisi pengeluaran', 'ok');
  await submitSheet();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp549.320');
  log('simpan hasil scan', 'ok');

  respond = { status: 422, body: { error: 'Nominal tidak terbaca. Foto terlalu buram atau bukan struk. Coba foto ulang, atau isi manual.' } };
  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-expense"]').click();
  await uploadReceipt();
  await page.waitForSelector('#sheet .receipt-msg.bad');
  assert.match(await page.locator('#sheet .receipt-msg.bad').innerText(), /Nominal tidak terbaca/);
  assert.equal(await page.locator('#sheet input[name="amount"]').inputValue(), '');
  assert.equal(await page.locator('#sheet [data-scan-receipt]').isEnabled(), true);
  log('gagal baca menampilkan pesan', 'ok');
  await page.locator('#sheet-close').click();

  await page.locator('[data-nav="money"]').click();
  await page.locator('.segmented [data-action="money-tab"][data-tab="cards"]').click();
  await page.locator('[data-action="add-card"]').first().click();
  await page.locator('#sheet input[name="name"]').fill('BCA Mastercard');
  await page.locator('#sheet input[name="last4"]').fill('4242');
  await page.locator('#sheet input[name="amount"]').fill('10000000');
  await submitSheet();
  await page.waitForSelector('[data-card-id]');

  await page.locator('[data-card-id]').first().click();
  await page.locator('#sheet [data-action="card-charge"]').click();
  await page.waitForSelector('#sheet [data-scan-receipt]');
  await page.locator('#sheet [data-kind="card_refund"]').click();
  assert.equal(await page.locator('#sheet [data-scan-receipt]').isVisible(), false);
  await page.locator('#sheet [data-kind="card_charge"]').click();
  assert.equal(await page.locator('#sheet [data-scan-receipt]').isVisible(), true);
  respond = { status: 200, body: RECEIPT };
  await uploadReceipt();
  await page.waitForFunction(() => document.querySelector('#sheet input[name="amount"]').value === 'Rp450.680');
  assert.equal(await page.locator('#sheet input[name="date"]').inputValue(), '2026-12-17');
  assert.equal(await page.locator('#sheet input[name="note"]').inputValue(), 'Samudra Sukses Mandiri');
  assert.equal(await page.locator('#sheet select[name="category_id"]').inputValue(), 'shopping');
  await page.waitForSelector('#sheet .receipt-msg.ok');
  await submitSheet();
  assert.equal((await page.locator('[data-testid="total-card-bill"]').innerText()).trim(), 'Rp450.680');
  log('scan struk mengisi belanja kartu', 'ok');

  await page.locator('[data-card-id]').first().click();
  await page.locator('#sheet [data-action="card-refund"]').click();
  assert.equal(await page.locator('#sheet [data-scan-receipt]').count(), 0);
  log('refund tanpa scan', 'ok');

  assert.deepEqual(errors, []);
  log('errors', 0);
} finally {
  await browser.close();
}
