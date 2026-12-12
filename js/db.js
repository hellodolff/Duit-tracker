import { DB_STORES } from './constants.js';
import { computePocketBalances, computeFeeRateBps } from './finance.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, MODE } from './config.js';
import { uuid } from './utils.js';

const DB_NAME = 'ruang-uang';
const DB_VERSION = 6;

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
  const moneyFields = new Set([
    'amount', 'principal', 'target_amount', 'balance', 'price', 'current_price', 'avg_cost',
    'realized_pl', 'limit_amount', 'principal_amount', 'monthly_amount', 'total_amount', 'fee_amount'
  ]);
  const boolFields = new Set(['auto_price']);
  const result = { ...row };
  for (const key of Object.keys(result)) {
    if (moneyFields.has(key) && result[key] !== null && result[key] !== undefined && typeof result[key] !== 'bigint') {
      result[key] = BigInt(Math.round(Number(result[key])));
    }
    if (key === 'units_scaled' && result[key] !== null && result[key] !== undefined && typeof result[key] !== 'bigint') {
      result[key] = BigInt(Math.round(Number(result[key])));
    }
    if (boolFields.has(key) && result[key] !== null && result[key] !== undefined) {
      result[key] = result[key] === true || result[key] === 1 || result[key] === '1';
    }
  }
  // Default market fields for legacy investment rows.
  if (table === 'investments') {
    result.symbol = (result.symbol || '').toString();
    result.market = result.market || 'manual';
    result.auto_price = !!result.auto_price;
    result.price_source = result.price_source || 'manual';
    result.last_price_at = result.last_price_at || null;
  }
  return result;
}

// Versi lama menyimpan target tabungan di kantong/wallet yang sama.
// Saat naik ke versi 2, target itu dipindahkan menjadi kantong dan saldo wallet
// yang sudah ada dialokasikan ke kantong tersebut agar progres lama tidak hilang.
function migrateLegacyTargets(tx) {
  const pockets = tx.objectStore('pockets');
  const goals = tx.objectStore('savings_goals');
  const allocations = tx.objectStore('goal_allocations');
  const pocketsReq = pockets.getAll();
  const transactionsReq = tx.objectStore('transactions').getAll();
  let pocketRows = null;
  let transactionRows = null;

  // Saldo dihitung dari ledger agar alokasi hasil migrasi tidak melebihi kas sebenarnya.
  const migrate = () => {
    if (pocketRows === null || transactionRows === null) return;
    const balances = computePocketBalances(pocketRows, transactionRows);
    const now = new Date().toISOString();
    for (const pocket of pocketRows) {
      const balance = balances.get(pocket.id) ?? 0n;
      const target = BigInt(pocket.target_amount ?? 0);
      if (target <= 0n) {
        if (balance !== BigInt(pocket.balance ?? 0)) {
          pockets.put({ ...pocket, balance, updated_at: now });
        }
        continue;
      }
      const goalId = uuid();
      goals.put({
        id: goalId,
        user_id: pocket.user_id,
        name: pocket.name,
        color: pocket.color || '#16A36A',
        icon: pocket.icon && pocket.icon !== 'wallet' ? pocket.icon : 'piggy-bank',
        target_amount: target,
        target_date: null,
        note: 'Dimigrasikan dari kantong lama',
        created_at: pocket.created_at || now,
        updated_at: now
      });
      if (balance > 0n) {
        allocations.put({
          id: uuid(),
          user_id: pocket.user_id,
          goal_id: goalId,
          wallet_id: pocket.id,
          amount: balance,
          direction: 'deposit',
          date: pocket.created_at || now,
          note: 'Saldo awal dimigrasikan',
          created_at: now,
          updated_at: now
        });
      }
      pockets.put({ ...pocket, balance, target_amount: 0, updated_at: now });
    }
  };

  pocketsReq.onsuccess = () => { pocketRows = pocketsReq.result; migrate(); };
  transactionsReq.onsuccess = () => { transactionRows = transactionsReq.result; migrate(); };
}

export function createLocalDB() {
  let dbPromise;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = req.result;
          const tx = req.transaction;
          for (const name of DB_STORES) {
            const store = db.objectStoreNames.contains(name)
              ? tx.objectStore(name)
              : db.createObjectStore(name, { keyPath: 'id' });
            if (!store.indexNames.contains('user_id')) store.createIndex('user_id', 'user_id');
            if (!store.indexNames.contains('date')) store.createIndex('date', 'date');
            if (!store.indexNames.contains('email') && name === 'profiles') store.createIndex('email', 'email', { unique: false });
            if (!store.indexNames.contains('goal_id') && name === 'goal_allocations') store.createIndex('goal_id', 'goal_id');
            if (!store.indexNames.contains('wallet_id') && name === 'goal_allocations') store.createIndex('wallet_id', 'wallet_id');
            if (!store.indexNames.contains('credit_card_id') && name === 'transactions') store.createIndex('credit_card_id', 'credit_card_id');
            if (!store.indexNames.contains('ref_id') && name === 'transactions') store.createIndex('ref_id', 'ref_id');
            if (!store.indexNames.contains('credit_card_id') && name === 'card_installments') store.createIndex('credit_card_id', 'credit_card_id');
            if (!store.indexNames.contains('installment_id') && name === 'card_installment_entries') store.createIndex('installment_id', 'installment_id');
          }
          if (event.oldVersion < 2) migrateLegacyTargets(tx);
          if (event.oldVersion >= 4 && event.oldVersion < 5 && db.objectStoreNames.contains('card_installments')) {
            // v5: simpan bunga cicilan sebagai persen integer bps. Backfill dari data lama.
            const store = tx.objectStore('card_installments');
            const backfill = store.getAll();
            backfill.onsuccess = () => {
              for (const item of backfill.result) {
                if (item.fee_rate_bps !== undefined) continue;
                const rate = computeFeeRateBps(item.principal_amount || 0n, item.fee_amount || 0n);
                store.put({ ...item, fee_rate_bps: Number(rate) });
              }
            };
          }
          if (event.oldVersion < 6 && db.objectStoreNames.contains('investments')) {
            // v6: metadata harga otomatis (crypto / saham & ETF IDX).
            const store = tx.objectStore('investments');
            const backfill = store.getAll();
            backfill.onsuccess = () => {
              for (const item of backfill.result) {
                if (item.market !== undefined) continue;
                store.put({
                  ...item,
                  symbol: item.symbol || '',
                  market: 'manual',
                  auto_price: false,
                  price_source: item.price_source || 'manual',
                  last_price_at: item.last_price_at || null
                });
              }
            };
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
    async update(table, id, patch) {
      const db = await open();
      const tx = db.transaction(table, 'readwrite');
      const store = tx.objectStore(table);
      const current = await request(store.get(id));
      if (!current) { await txDone(tx); return false; }
      await request(store.put({ ...current, ...patch }));
      await txDone(tx);
      return true;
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
  if (/duplicate key value|23505/i.test(message)) {
    return new Error('Data dengan nama yang sama sudah ada. Gunakan nama lain lalu simpan lagi.');
  }
  if (/violates foreign key constraint|23503/i.test(message)) {
    return new Error('Data terkait tidak ditemukan atau sudah dihapus. Muat ulang aplikasi lalu coba lagi.');
  }
  if (/violates check constraint|23514/i.test(message)) {
    const relation = message.match(/relation "([^"]+)"/i)?.[1];
    const constraint = message.match(/constraint "([^"]+)"/i)?.[1];
    const where = [relation, constraint].filter(Boolean).join(' · ');
    const migration = constraint === 'transactions_type_check' || constraint === 'transactions_card_shape_check'
      ? ' Jalankan supabase/fix-transactions.sql di Supabase SQL Editor, lalu muat ulang aplikasi.'
      : '';
    return new Error(
      `Data ditolak aturan database${where ? ` (${where})` : ''}. Periksa jenis transaksi, wallet, dan nominalnya.${migration}`
    );
  }
  if (/null value in column|23502/i.test(message)) {
    const column = message.match(/column "([^"]+)"/i)?.[1];
    return new Error(`Kolom wajib masih kosong${column ? `: ${column}` : ''}. Lengkapi data lalu simpan lagi.`);
  }
  if (/invalid input syntax|22P02/i.test(message)) {
    return new Error('Format data tidak valid. Periksa tanggal, nominal, dan pilihan yang diisi.');
  }
  if (/permission denied|42501/i.test(message)) {
    return new Error('Akses tabel ditolak. Jalankan supabase/fix-permissions.sql lalu muat ulang aplikasi.');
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
    async update(table, id, patch) {
      const sb = await ensure();
      try {
        const { error } = await sb.from(table).update(patch).eq('id', id);
        if (error) throw error;
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    },
    async commit(changes = {}) {
      const sb = await ensure();
      const payload = {
        puts: Object.fromEntries(Object.entries(changes.puts || {}).map(([table, rows]) => [table, rows.map((r) => serializeRow(r, table))])),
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

const CARD_LEDGER_TYPES = new Set([
  'card_charge', 'card_refund', 'card_payment', 'card_installment_charge', 'card_installment_payment'
]);

function serializeRow(row, table = '') {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === 'bigint' ? value.toString() : value;
  }
  // Jaga bentuk transaksi agar cocok dengan transactions_card_shape_check,
  // termasuk saat mengubah baris lama yang masih menyimpan kolom tidak relevan.
  if (table === 'transactions') {
    if (!CARD_LEDGER_TYPES.has(out.type)) {
      out.credit_card_id = null;
      if (out.type !== 'transfer') out.to_pocket_id = null;
    } else if (['card_charge', 'card_refund', 'card_installment_charge'].includes(out.type)) {
      out.pocket_id = null;
    }
  }
  return out;
}

export const db = MODE === 'supabase' ? createSupabaseDB() : createLocalDB();
