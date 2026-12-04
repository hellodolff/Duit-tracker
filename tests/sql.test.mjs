import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pgQuery from 'libpg-query';

const dir = new URL('../supabase/', import.meta.url);
const files = ['schema.sql', 'policies.sql', 'functions.sql', 'fix-permissions.sql', 'fix-transactions.sql'];

test('semua migrasi Supabase dapat di-parse Postgres', async () => {
  await pgQuery.loadModule();

  for (const file of files) {
    const sql = fs.readFileSync(new URL(file, dir), 'utf8');
    const ast = pgQuery.parseSync(sql);
    assert.ok(ast.stmts.length > 0, `${file} tidak memiliki statement`);

    for (const stmt of ast.stmts) {
      const start = Number(stmt.stmt_location);
      let text = sql.slice(start, start + Number(stmt.stmt_len)).trim();
      // Untuk DO, libpg-query kadang menunjuk tepat ke pembuka $$,
      // bukan ke kata "do". Lengkapi agar blok bisa di-parse utuh.
      if (/^\$[A-Za-z_]*\$/.test(text) && /\bdo\s*$/i.test(sql.slice(Math.max(0, start - 8), start))) {
        text = `do ${text}`;
      }
      if (text.includes('$$')) {
        assert.doesNotThrow(
          () => pgQuery.parsePlPgSQLSync(text),
          `${file}: blok PL/pgSQL tidak valid → ${text.slice(0, 100).replace(/\s+/g, ' ')}`
        );
      }
    }
  }
});

test('cabang non-kartu pada shape check hanya mengecualikan tipe kartu', () => {
  const read = (file) => fs.readFileSync(new URL(file, dir), 'utf8');
  for (const file of ['schema.sql', 'fix-transactions.sql']) {
    const sql = read(file);
    const shape = sql.match(/transactions_card_shape_check check \(([\s\S]*?)\) not valid;/)?.[1] || '';
    const tail = shape.match(/type not in \(([\s\S]*?)\)\s*and credit_card_id is null/)?.[1] || '';
    assert.ok(tail.includes("'card_charge'"), `${file}: cabang non-kartu tidak ditemukan`);
    for (const type of ['income', 'expense', 'transfer', 'adjustment_in', 'adjustment_out']) {
      assert.ok(
        !tail.includes(`'${type}'`),
        `${file}: '${type}' tidak boleh ada di daftar NOT IN cabang non-kartu`
      );
    }
  }
});

test('migrasi Supabase menyertakan tabel, RLS, dan RPC kartu kredit', () => {
  const read = (file) => fs.readFileSync(new URL(file, dir), 'utf8');
  const schema = read('schema.sql');
  const functions = read('functions.sql');
  assert.match(schema, /create table if not exists public\.credit_cards/);
  assert.match(schema, /credit_card_id uuid references public\.credit_cards/);
  assert.match(schema, /card_charge/);
  assert.match(schema, /card_refund/);
  assert.match(schema, /card_payment/);
  assert.match(schema, /card_installment_charge/);
  assert.match(schema, /card_installment_payment/);
  assert.match(schema, /create table if not exists public\.card_installments/);
  assert.match(schema, /create table if not exists public\.card_installment_entries/);
  assert.match(schema, /alter column pocket_id drop not null/);
  assert.match(read('policies.sql'), /public\.credit_cards enable row level security/);
  assert.match(read('policies.sql'), /public\.card_installments enable row level security/);
  assert.match(functions, /'credit_cards'/);
  assert.match(functions, /'card_payment'/);
  assert.match(functions, /'card_installments'/);
  assert.match(functions, /'card_installment_payment'/);
  assert.match(functions, /update public\.%I t set/);
  assert.match(read('fix-permissions.sql'), /'credit_cards'/);
  assert.match(read('fix-permissions.sql'), /'card_installments'/);
});

test('migrasi transaksi mendukung penyesuaian saldo dan normalisasi kartu', () => {
  const read = (file) => fs.readFileSync(new URL(file, dir), 'utf8');
  const schema = read('schema.sql');
  const functions = read('functions.sql');
  const fix = read('fix-transactions.sql');
  for (const sql of [schema, fix]) {
    assert.match(sql, /'adjustment_in'/);
    assert.match(sql, /'adjustment_out'/);
    assert.match(sql, /transactions_card_shape_check/);
    assert.match(sql, /set credit_card_id = null/);
  }
  assert.match(functions, /'adjustment_in'/);
  assert.match(functions, /'adjustment_out'/);
  assert.match(functions, /jsonb_set\(v_row, '\{credit_card_id\}'/);
});
