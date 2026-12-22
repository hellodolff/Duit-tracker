// Isi dua nilai di bawah untuk mengaktifkan Supabase saat login dipakai.
// Kosongkan keduanya untuk memakai mode lokal (IndexedDB + auth lokal).
export const SUPABASE_URL = 'https://skkhcxlxckjevtezsuuz.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_IdB5wrrosksdT2YhXk3w9Q_iReO0c55';

// Mode pribadi: login disembunyikan dan aplikasi langsung memakai satu profil lokal.
// Ubah ke true saat mau publish/publikasi dengan login.
const FILE_AUTH_ENABLED = true;

const search = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const stored = (key) => {
  try {
    return typeof window !== 'undefined' && typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const authOverride = search.has('auth') ? search.get('auth') === '1' : stored('ruang-uang-auth-enabled');
export const AUTH_ENABLED = authOverride === null ? FILE_AUTH_ENABLED : authOverride === '1' || authOverride === true;

const forceLocal = search.get('local') === '1' || stored('ruang-uang-force-local') === '1';
export const MODE = !forceLocal && AUTH_ENABLED && SUPABASE_URL && SUPABASE_ANON_KEY ? 'supabase' : 'local';

export const APP_NAME = 'Duit Tracker';
export const APP_VERSION = '1.7.0';
export const CURRENCY = 'IDR';
export const UNITS_SCALE = 1000000n; // 6 desimal untuk unit investasi
export const PBKDF2_ITERATIONS = 120000;

// Harga pasar opsional untuk investasi (crypto + saham/ETF IDX).
// Dipakai saat refresh manual dan auto-refresh (hanya ketika halaman Investasi terbuka).
export const PRICE_REFRESH_MS = 60000;
export const COINGECKO_SIMPLE_PRICE_URL = 'https://api.coingecko.com/api/v3/simple/price';
// Endpoint proxy saham/ETF (Supabase Edge Function). Kosongkan jika belum di-deploy.
export const STOCK_PRICE_PROXY_URL = SUPABASE_URL
  ? `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/price-quote`
  : '';
// Edge Function pembaca struk (Gemini). Kosongkan jika belum di-deploy.
export const RECEIPT_SCAN_URL = SUPABASE_URL
  ? `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/receipt-scan`
  : '';
