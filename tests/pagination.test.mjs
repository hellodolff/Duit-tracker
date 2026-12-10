import test from 'node:test';
import assert from 'node:assert/strict';
import { pageSlice } from '../js/utils.js';

test('pageSlice returns 10-row pages and clamps page number', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  assert.deepEqual(pageSlice(items, 1).items, items.slice(0, 10));
  assert.deepEqual(pageSlice(items, 2).items, items.slice(10, 20));
  assert.deepEqual(pageSlice(items, 99).items, items.slice(20));
  assert.equal(pageSlice(items, 99).page, 3);
  assert.equal(pageSlice(items, 0).page, 1);
});
