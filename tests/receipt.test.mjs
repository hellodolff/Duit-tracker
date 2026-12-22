import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReceipt } from '../js/receipt.js';

test('normalizeReceipt memetakan hasil Gemini ke field form', () => {
  assert.deepEqual(
    normalizeReceipt({ amount: 450680, date: '2026-12-17', merchant: '  Samudra Sukses Mandiri  ', category: 'Belanja' }),
    { amount: '450680', date: '2026-12-17', note: 'Samudra Sukses Mandiri', category: 'Belanja' }
  );
});

test('normalizeReceipt menerima nominal berupa string bertitik', () => {
  const receipt = normalizeReceipt({ amount: 'Rp 450.680', date: '2026-12-17', merchant: 'Toko' });
  assert.equal(receipt.amount, '450680');
});

test('normalizeReceipt menolak nominal kosong atau nol', () => {
  assert.equal(normalizeReceipt({ amount: 0 }), null);
  assert.equal(normalizeReceipt({ amount: '' }), null);
  assert.equal(normalizeReceipt({}), null);
  assert.equal(normalizeReceipt(null), null);
});

test('normalizeReceipt mengabaikan tanggal salah format', () => {
  const receipt = normalizeReceipt({ amount: 12500, date: '17/12/2026', merchant: 'Warung' });
  assert.equal(receipt.date, '');
  assert.equal(receipt.note, 'Warung');
  assert.equal(receipt.category, '');
});

test('normalizeReceipt memotong nama merchant panjang ke 80 karakter', () => {
  const receipt = normalizeReceipt({ amount: 1000, merchant: 'A'.repeat(120) });
  assert.equal(receipt.note.length, 80);
});
