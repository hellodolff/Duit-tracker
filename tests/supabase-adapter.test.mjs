// Supabase PostgrestBuilder adalah thenable, bukan Promise: tidak punya .catch().
// Adapter harus memakai try/catch agar tidak error saat auth diaktifkan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseDB } from '../js/db.js';

function thenable(value) {
  return {
    then(onFulfilled, onRejected) {
      return Promise.resolve(value).then(onFulfilled, onRejected);
    },
    select() { return this; },
    eq() { return this; },
    maybeSingle() { return this; }
  };
}

globalThis.supabase = {
  createClient() {
    return {
      from() {
        const result = thenable({ data: [{ id: 'tx-1', amount: '125000' }], error: null });
        result.maybeSingle = () => thenable({ data: { id: 'tx-1', amount: '125000' }, error: null });
        return result;
      },
      rpc() {
        return thenable({ error: null });
      }
    };
  }
};

test('adapter Supabase bekerja pada builder tanpa method catch', async () => {
  const db = createSupabaseDB();

  const rows = await db.getAll('transactions');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 125000n);

  const row = await db.get('transactions', 'tx-1');
  assert.equal(row.id, 'tx-1');

  await db.commit({ puts: { transactions: [{ id: 'tx-1', amount: 5000n }] } });
});
