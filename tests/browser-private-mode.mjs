// Menguji mode pribadi: login disembunyikan, aplikasi langsung dipakai.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const errors = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
await context.addInitScript(() => {
  try {
    localStorage.setItem('ruang-uang-auth-enabled', '0');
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

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.hero-amount');
  assert.equal(await page.locator('#auth-form').count(), 0);
  assert.equal(await page.locator('#bottom-nav').isVisible(), true);
  log('login disembunyikan', 'ok');

  await page.waitForSelector('#sheet.is-open');
  await page.locator('#sheet input[name="name"]').fill('Dompet Pribadi');
  await submitSheet();
  await page.waitForSelector('.hero-amount');
  log('onboarding kantong pertama', 'ok');

  await page.locator('#fab').click();
  await page.locator('#sheet [data-action="add-income"]').click();
  await page.locator('#sheet input[name="amount"]').fill('1250000');
  await submitSheet();
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp1.250.000');
  log('transaksi langsung dipakai tanpa login', 'ok');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.hero-amount');
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp1.250.000');
  assert.equal(await page.locator('#auth-form').count(), 0);
  log('data persisten setelah reload', 'ok');

  await page.locator('[data-nav="profile"]').click();
  assert.equal(await page.locator('[data-action="logout"]').count(), 0);
  assert.match(await page.locator('.auth-note').last().innerText(), /Mode pribadi/);
  log('menu keluar disembunyikan', 'ok');

  log('browser errors', errors.length ? errors.join(' | ') : 'none');
  assert.deepEqual(errors, []);
  console.log('\nPRIVATE MODE TEST PASSED');
} catch (err) {
  console.error('\nPRIVATE MODE TEST FAILED');
  console.error(err.message);
  console.error('URL:', page.url());
  try { console.error('SHEET:', (await page.locator('#sheet').innerText()).slice(0, 600)); } catch {}
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
