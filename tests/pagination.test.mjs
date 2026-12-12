import test from 'node:test';
import assert from 'node:assert/strict';
import { pageSlice } from '../js/utils.js';
import { appCtx } from '../js/ui.js';
import { openInstallmentDetail } from '../js/forms.js';

test('pageSlice returns 10-row pages and clamps page number', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  assert.deepEqual(pageSlice(items, 1).items, items.slice(0, 10));
  assert.deepEqual(pageSlice(items, 2).items, items.slice(10, 20));
  assert.deepEqual(pageSlice(items, 99).items, items.slice(20));
  assert.equal(pageSlice(items, 99).page, 3);
  assert.equal(pageSlice(items, 0).page, 1);
});


test('openInstallmentDetail renders schedule + binds Bayar angsuran + pagination', () => {
  const oldState = appCtx.state;
  const oldDocument = globalThis.document;
  let payClick = null;
  let rendered = '';
  const pageButton = { dataset: { page: '2' }, onclick: null };
  const payButton = { dataset: { id: 'e1' }, addEventListener(type, fn) { if (type === 'click') payClick = fn; } };
  const box = {
    innerHTML: '',
    querySelectorAll(selector) {
      if (selector === '[data-action="inst-page"]') return [pageButton];
      return [];
    }
  };
  const content = {
    innerHTML: '',
    querySelector(selector) { return selector === '[data-action="pay-installment"]' ? payButton : null; },
    querySelectorAll() { return []; }
  };
  const sheet = { classList: { add() {}, remove() {} }, setAttribute() {} };

  globalThis.document = {
    querySelector(selector) {
      if (selector === '#sheet') return sheet;
      if (selector === '#sheet-content') return content;
      if (selector === '#sheet-close') return { focus() {} };
      return null;
    },
    body: { classList: { add() {}, remove() {} } }
  };
  appCtx.state = {
    user: { date_format: 'id' },
    pockets: [], transactions: [], creditCards: [{ id: 'c', name: 'Kartu' }],
    cardInstallments: [{
      id: 'i', credit_card_id: 'c', name: 'Cicilan', principal_amount: 12000n,
      monthly_amount: 1000n, total_amount: 12000n, fee_amount: 0n, tenor: 12, status: 'active'
    }],
    cardInstallmentEntries: Array.from({ length: 12 }, (_, i) => ({
      id: 'e' + (i + 1), installment_id: 'i', sequence: i + 1,
      due_date: '2026-01-01', amount: 1000n, principal_amount: 1000n
    }))
  };

  // Intercept only the schedule container; other sheet controls are optional here.
  content.querySelector = (selector) => {
    if (selector === '#installment-schedule') return box;
    if (selector === '[data-action="pay-installment"]') return payButton;
    return null;
  };

  try {
    openInstallmentDetail('i');
    rendered = box.innerHTML;
    assert.ok(rendered.includes('data-pay-entry="e1"'));
    assert.ok(rendered.includes('Angsuran 1 '));
    assert.ok(!rendered.includes('data-pay-entry="e11"'));
    assert.equal(typeof payClick, 'function');
    assert.equal(typeof pageButton.onclick, 'function');
    pageButton.onclick();
    rendered = box.innerHTML;
    assert.ok(rendered.includes('data-pay-entry="e11"'));
    assert.ok(!rendered.includes('data-pay-entry="e1"'));
  } finally {
    appCtx.state = oldState;
    globalThis.document = oldDocument;
  }
});
