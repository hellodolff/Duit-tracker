import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlySupabaseError } from '../js/db.js';

test('error rate limit email diterjemahkan menjadi petunjuk', () => {
  const msg = friendlySupabaseError(new Error('Email rate limit exceeded')).message;
  assert.match(msg, /Kuota email Supabase habis/);
  assert.match(msg, /2 email\/jam/);
});

test('error cooldown 60 detik diterjemahkan', () => {
  const msg = friendlySupabaseError(new Error('For security purposes, you can only request this after 42 seconds')).message;
  assert.match(msg, /Tunggu sekitar 60 detik/);
});

test('error network tetap diterjemahkan', () => {
  const msg = friendlySupabaseError(new TypeError('Failed to fetch')).message;
  assert.match(msg, /Tidak dapat menghubungi Supabase/);
});

test('error check constraint menampilkan nama constraint dan petunjuk migrasi', () => {
  const msg = friendlySupabaseError(new Error(
    'new row for relation "transactions" violates check constraint "transactions_type_check"'
  )).message;
  assert.match(msg, /transactions_type_check/);
  assert.match(msg, /fix-transactions\.sql/);
});

test('error check constraint lain tetap menyebut nama constraint', () => {
  const msg = friendlySupabaseError(new Error(
    'new row for relation "credit_cards" violates check constraint "credit_cards_statement_day_check"'
  )).message;
  assert.match(msg, /credit_cards_statement_day_check/);
  assert.doesNotMatch(msg, /fix-transactions\.sql/);
});

test('error kolom wajib kosong diterjemahkan', () => {
  const msg = friendlySupabaseError(new Error(
    'null value in column "pocket_id" of relation "transactions" violates not-null constraint'
  )).message;
  assert.match(msg, /pocket_id/);
  assert.match(msg, /Kolom wajib/);
});

test('error permission denied memberi petunjuk fix-permissions', () => {
  const msg = friendlySupabaseError(new Error('permission denied for table profiles')).message;
  assert.match(msg, /fix-permissions\.sql/);
});

test('error biasa tidak diubah', () => {
  const original = new Error('Email atau kata sandi salah.');
  assert.equal(friendlySupabaseError(original), original);
});
