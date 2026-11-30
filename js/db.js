import { DB_STORES } from './constants.js';
import { computePocketBalances } from './finance.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, MODE } from './config.js';

const DB_NAME = 'ruang-uang';
const DB_VERSION = 1;

const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const txDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
});

function normalizeRow(table, row) {
  if (!row) return row;
  const moneyFields = new Set(['amount', 'principal', 'target_amount', 'balance', 'price', 'current_price', 'avg_cost', 'realized_pl']);
  const result = { ...row };
  for (const key of Object.keys(result)) {
    if (moneyFields.has(key) && result[key] !== null && result[key] !== undefined && typeof result[key] !== 'bigint') {
      result[key] = BigInt(Math.round(Number(result[key])));
    }
    if (key === 'units_scaled' && result[key] !== null && result[key] !== undefined && typeof result[key] !== 'bigint') {
      result[key] = BigInt(Math.round(Number(result[key])));
    }
  }
  return result;
}

export function createLocalDB() {
  let dbPromise;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of DB_STORES) {
            const store = db.objectStoreNames.contains(name)
              ? req.transaction.objectStore(name)
              : db.createObjectStore(name, { keyPath: 'id' });
            if (!store.indexNames.contains('user_id')) store.createIndex('user_id', 'user_id');
            if (!store.indexNames.contains('date')) store.createIndex('date', 'date');
            if (!store.indexNames.contains('email') && name === 'profiles') store.createIndex('email', 'email', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  return {
    mode: 'local',
    getClient() { return null; },
    async init() { await open(); },
    async getAll(table) {
      const db = await open();
      const rows = await request(db.transaction(table, 'readonly').objectStore(table).getAll());
      return rows.map((r) => normalizeRow(table, r));
    },
    async get(table, id) {
      const db = await open();
      const row = await request(db.transaction(table, 'readonly').objectStore(table).get(id));
      return normalizeRow(table, row);
    },
    async commit(changes = {}) {
      const db = await open();
      const tx = db.transaction(DB_STORES, 'readwrite');
      for (const [table, ids] of Object.entries(changes.deletes || {})) {
        const store = tx.objectStore(table);
        for (const id of ids) store.delete(id);
      }
      for (const [table, rows] of Object.entries(changes.puts || {})) {
        const store = tx.objectStore(table);
        for (const row of rows) store.put(row);
      }
      if (changes.recalc) {
        const pockets = await request(tx.objectStore('pockets').getAll());
        const transactions = await request(tx.objectStore('transactions').getAll());
        const balances = computePocketBalances(pockets, transactions);
        for (const pocket of pockets) {
          const next = balances.get(pocket.id) ?? 0n;
          if (next !== BigInt(pocket.balance ?? 0)) {
            tx.objectStore('pockets').put({ ...pocket, balance: next, updated_at: new Date().toISOString() });
          }
        }
      }
      await txDone(tx);
    },
    async clearAll() {
      const db = await open();
      const tx = db.transaction(DB_STORES, 'readwrite');
      for (const name of DB_STORES) tx.objectStore(name).clear();
      await txDone(tx);
    }
  };
}

export function friendlySupabaseError(err) {
  const message = String(err?.message || err || '');

  if (/email rate limit exceeded|over_email_send_rate_limit/i.test(message)) {
    return new Error(
      'Kuota email Supabase habis. SMTP bawaan hanya mengirim 2 email/jam untuk seluruh project. Tunggu sekitar 1 jam, atau pasang custom SMTP / matikan Confirm email untuk pengujian.'
    );
  }
  if (/for security purposes|after \d+ seconds|seconds before/i.test(message)) {
    return new Error('Terlalu cepat mengirim ulang email untuk akun ini. Tunggu sekitar 60 detik sebelum mencoba lagi.');
  }
  if (/email_address_not_authorized|not authorized/i.test(message)) {
    return new Error('Email belum diizinkan. SMTP bawaan Supabase hanya mengirim ke email anggota organization kamu. Gunakan custom SMTP atau matikan Confirm email.');
  }
  if (/request rate limit reached|over_request_rate_limit/i.test(message)) {
    return new Error('Terlalu banyak percobaan dari IP ini. Tunggu beberapa menit sebelum mencoba lagi.');
  }
  if (/failed to fetch|networkerror|load failed|timeout|connection|fetch failed/i.test(message)) {
    return new Error(
      'Tidak dapat menghubungi Supabase. Periksa koneksi internet, SUPABASE_URL/SUPABASE_ANON_KEY, dan daftar origin yang diizinkan di Supabase (sertakan http://localhost:4173, IP LAN, dan capacitor://localhost untuk iOS).'
    );
  }
  return err instanceof Error ? err : new Error(message);
}

export function createSupabaseDB() {
  let client;
  let authReady = false;

  async function ensure() {
    if (client) return client;
    const url = SUPABASE_URL.replace(/\/$/, '');
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('SUPABASE_URL tidak valid. Periksa js/config.js.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('SUPABASE_URL harus memakai https://.');
    }
    const createClient = globalThis.supabase?.createClient;
    if (typeof createClient !== 'function') {
      throw new Error('Klien Supabase belum termuat. Muat ulang halaman.');
    }
    client = createClient(url, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
    return client;
  }

  return {
    mode: 'supabase',
    getClient() { return client; },
    async init() { await ensure(); authReady = true; },
    get isReady() { return authReady; },
    async getAll(table) {
      const sb = await ensure();
      try {
        const { data, error } = await sb.from(table).select('*');
        if (error) throw error;
        return (data || []).map((r) => normalizeRow(table, r));
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    },
    async get(table, id) {
      const sb = await ensure();
      try {
        const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle();
        if (error) throw error;
        return normalizeRow(table, data);
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    },
    async commit(changes = {}) {
      const sb = await ensure();
      const payload = {
        puts: Object.fromEntries(Object.entries(changes.puts || {}).map(([table, rows]) => [table, rows.map((r) => serializeRow(r))])),
        deletes: changes.deletes || {}
      };
      try {
        const { error } = await sb.rpc('apply_financial_changes', { p_changes: payload });
        if (error) throw error;
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    },
    async clearAll() { throw new Error('Penghapasan seluruh data tidak tersedia pada mode Supabase.'); }
  };
}

function serializeRow(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === 'bigint' ? value.toString() : value;
  }
  return out;
}

export const db = MODE === 'supabase' ? createSupabaseDB() : createLocalDB();
