// Mensimulasikan WKWebView yang tidak mengekspos crypto.subtle.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.APP_URL || 'http://localhost:4173';
const errors = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });

await context.addInitScript(() => {
  Object.defineProperty(Crypto.prototype, 'subtle', { configurable: true, get: () => undefined });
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
  await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('is-open'), null, { timeout: 30000 });
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  assert.equal(await page.evaluate(() => typeof crypto.subtle), 'undefined');
  log('crypto.subtle unavailable', 'simulated');

  const email = `native${Date.now()}@contoh.com`;

  await page.locator('[data-action="auth-mode"][data-mode="signup"]').click();
  await page.locator('#auth-form input[name="name"]').fill('Pengguna Native');
  await page.locator('#auth-form input[name="email"]').fill(email);
  await page.locator('#auth-form input[name="password"]').fill('rahasia123');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.waitForSelector('#sheet.is-open', { timeout: 30000 });
  await page.locator('#sheet input[name="name"]').fill('Dompet Native');
  await submitSheet();
  await page.waitForSelector('.hero-amount');
  log('signup with JS PBKDF2 fallback', 'ok');

  await page.locator('[data-nav="profile"]').click();
  await page.locator('[data-action="logout"]').click();
  await page.locator('[data-action="confirm-yes"]').click();
  await page.waitForSelector('#auth-form');

  await page.locator('[data-action="auth-mode"][data-mode="signin"]').click();
  await page.locator('#auth-form input[name="email"]').fill(email);
  await page.locator('#auth-form input[name="password"]').fill('rahasia123');
  await page.locator('#auth-form button[type="submit"]').click();
  await page.waitForSelector('#bottom-nav:not([hidden])', { timeout: 30000 });
  await page.locator('[data-nav="home"]').click();
  await page.waitForSelector('.hero-amount', { timeout: 30000 });
  assert.equal((await page.locator('.hero-amount').innerText()).trim(), 'Rp0');
  log('sign in with same fallback hash', 'ok');

  log('browser errors', errors.length ? errors.join(' | ') : 'none');
  assert.deepEqual(errors, []);
  console.log('\nNATIVE FALLBACK TEST PASSED');
} catch (err) {
  console.error('\nNATIVE FALLBACK TEST FAILED');
  console.error(err.message);
  console.error('URL:', page.url());
  try { console.error('SHEET:', (await page.locator('#sheet').innerText()).slice(0, 600)); } catch {}
  try { console.error('AUTH ERROR:', await page.locator('#auth-form [data-error]').innerText()); } catch {}
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
