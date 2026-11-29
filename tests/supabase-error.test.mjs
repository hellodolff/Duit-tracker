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

test('error biasa tidak diubah', () => {
  const original = new Error('Email atau kata sandi salah.');
  assert.equal(friendlySupabaseError(original), original);
});
