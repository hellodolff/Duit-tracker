// Isi dua nilai di bawah untuk mengaktifkan mode Supabase.
// Kosongkan keduanya untuk memakai mode lokal (IndexedDB + auth lokal).
export const SUPABASE_URL = 'https://skkhcxlxckjevtezsuuz.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_IdB5wrrosksdT2YhXk3w9Q_iReO0c55';

export const MODE = SUPABASE_URL && SUPABASE_ANON_KEY ? 'supabase' : 'local';
export const APP_NAME = 'Duit Tracker';
export const APP_VERSION = '1.0.0';
export const CURRENCY = 'IDR';
export const UNITS_SCALE = 1000000n; // 6 desimal untuk unit investasi
export const PBKDF2_ITERATIONS = 120000;
