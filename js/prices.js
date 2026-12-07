import { SUPABASE_ANON_KEY, STOCK_PRICE_PROXY_URL, PRICE_REFRESH_MS } from './config.js';
import { CRYPTO_SYMBOL_TO_ID } from './constants.js';
import { nowISO, toast } from './utils.js';
import { db } from './db.js';

const FETCH_TIMEOUT_MS = 12000;

function withTimeout(promise, ms = FETCH_TIMEOUT_MS) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Permintaan harga timeout.')), ms))
  ]);
}

export function normalizeSymbol(symbol = '') {
  return String(symbol || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function cryptoIdForSymbol(symbol = '') {
  const s = normalizeSymbol(symbol);
  if (!s) return '';
  // Izinkan user memasukkan CoinGecko ID langsung (mis. "bitcoin") atau simbol (BTC).
  if (CRYPTO_SYMBOL_TO_ID[s]) return CRYPTO_SYMBOL_TO_ID[s];
  if (/^[a-z0-9-]+$/.test(symbol.trim())) return symbol.trim().toLowerCase();
  return s.toLowerCase();
}

export function parseDecimalToBigInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return null;
  const [whole, frac = ''] = raw.split('.');
  // Simpan sebagai integer Rupiah (tanpa desimal). Bulatkan setengah ke atas.
  const fracPadded = (frac + '000000').slice(0, 6); // 6 digit untuk pembulatan
  const rounded = BigInt(whole || '0') * 1000000n + BigInt(fracPadded || '0');
  // rounded adalah nilai * 1e6; bagi 1e6 untuk dapat Rupiah integer.
  const rupiah = (rounded + 500000n) / 1000000n;
  return rupiah > 0n ? rupiah : null;
}

async function fetchJson(url, options = {}) {
  const res = await withTimeout(fetch(url, options));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data?.error || data?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchCryptoPrices(symbols = []) {
  const map = new Map();
  const ids = [];
  const idToSymbol = new Map();
  for (const symbol of symbols) {
    const s = normalizeSymbol(symbol);
    const id = cryptoIdForSymbol(s);
    if (!s || !id) continue;
    ids.push(id);
    // Satu id bisa dipakai beberapa simbol; pakai simbol pertama.
    if (!idToSymbol.has(id)) idToSymbol.set(id, s);
  }
  const uniqueIds = [...new Set(ids)];
  if (!uniqueIds.length) return map;

  // CoinGecko: /simple/price?ids=bitcoin,ethereum&vs_currencies=idr
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(uniqueIds.join(','))}&vs_currencies=idr`;
  const data = await fetchJson(url, { headers: { accept: 'application/json' } });
  for (const id of uniqueIds) {
    const price = parseDecimalToBigInt(data?.[id]?.idr);
    const symbol = idToSymbol.get(id);
    if (symbol && price) {
      map.set(symbol, { price, source: 'coingecko', currency: 'IDR' });
    }
  }
  return map;
}

export async function fetchIdxPrices(symbols = []) {
  const map = new Map();
  const clean = [...new Set(symbols.map(normalizeSymbol).filter(Boolean))];
  if (!clean.length) return map;
  if (!STOCK_PRICE_PROXY_URL) {
    throw new Error('Proxy harga saham/ETF belum dikonfigurasi. Isi endpoint proxy atau deploy function price-quote.');
  }
  const url = `${STOCK_PRICE_PROXY_URL}?symbols=${encodeURIComponent(clean.join(','))}`;
  const data = await fetchJson(url, {
    headers: {
      accept: 'application/json',
      ...(SUPABASE_ANON_KEY ? { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {})
    }
  });
  const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
  for (const q of quotes) {
    const symbol = normalizeSymbol(q.symbol);
    const price = parseDecimalToBigInt(q.price_idr ?? q.price);
    if (symbol && price) {
      map.set(symbol, { price, source: q.source || 'idx-proxy', currency: 'IDR', name: q.name || '' });
    }
  }
  // Jika proxy mengembalikan error per simbol, abaikan simbol itu.
  return map;
}

export async function refreshInvestmentPrices(investments = [], { silent = false } = {}) {
  const auto = (investments || []).filter((inv) => inv.auto_price && inv.market !== 'manual' && normalizeSymbol(inv.symbol));
  if (!auto.length) {
    if (!silent) toast('Tidak ada aset dengan harga otomatis.', 'info');
    return { updated: 0, failed: 0, skipped: 0 };
  }

  const cryptoSymbols = auto.filter((i) => i.market === 'crypto').map((i) => i.symbol);
  const idxSymbols = auto.filter((i) => i.market === 'idx').map((i) => i.symbol);

  let updated = 0;
  let failed = 0;
  const putsInvestments = [];
  const putsPriceTx = [];
  const errors = [];

  const now = nowISO();

  if (cryptoSymbols.length) {
    try {
      const prices = await fetchCryptoPrices(cryptoSymbols);
      for (const inv of auto.filter((i) => i.market === 'crypto')) {
        const quote = prices.get(normalizeSymbol(inv.symbol));
        if (!quote?.price) { failed++; continue; }
        if (BigInt(inv.current_price) === quote.price) {
          // Tetap catat waktu cek agar user tahu harga sudah dicek.
          putsInvestments.push({ ...inv, last_price_at: now, price_source: quote.source, updated_at: now });
          continue;
        }
        putsInvestments.push({
          ...inv,
          current_price: quote.price,
          last_price_at: now,
          price_source: quote.source,
          updated_at: now
        });
        putsPriceTx.push(makePriceTx(inv, quote.price, quote.source));
        updated++;
      }
    } catch (err) {
      failed += cryptoSymbols.length;
      errors.push(`Crypto: ${err.message}`);
    }
  }

  if (idxSymbols.length) {
    try {
      const prices = await fetchIdxPrices(idxSymbols);
      for (const inv of auto.filter((i) => i.market === 'idx')) {
        const quote = prices.get(normalizeSymbol(inv.symbol));
        if (!quote?.price) { failed++; continue; }
        if (BigInt(inv.current_price) === quote.price) {
          putsInvestments.push({ ...inv, last_price_at: now, price_source: quote.source, updated_at: now });
          continue;
        }
        putsInvestments.push({
          ...inv,
          current_price: quote.price,
          last_price_at: now,
          price_source: quote.source,
          updated_at: now
        });
        putsPriceTx.push(makePriceTx(inv, quote.price, quote.source));
        updated++;
      }
    } catch (err) {
      failed += idxSymbols.length;
      errors.push(`Saham/ETF: ${err.message}`);
    }
  }

  if (putsInvestments.length || putsPriceTx.length) {
    const payload = { puts: { investments: putsInvestments } };
    if (putsPriceTx.length) payload.puts.investment_transactions = putsPriceTx;
    await db.commit(payload);
  }

  if (!silent) {
    if (errors.length && updated === 0) {
      toast(`Gagal memperbarui harga. ${errors.join(' ')}`, 'error');
    } else if (errors.length) {
      toast(`${updated} harga diperbarui, sebagian gagal. ${errors.join(' ')}`, 'warning');
    } else if (updated === 0) {
      toast('Harga sudah terbaru.', 'success');
    } else {
      toast(`${updated} harga aset diperbarui.`, 'success');
    }
  }

  return { updated, failed, errors };
}

function makePriceTx(inv, price, source) {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `price_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    user_id: inv.user_id,
    investment_id: inv.id,
    type: 'price',
    units_scaled: 0n,
    price,
    amount: 0n,
    date: nowISO(),
    note: `Auto update (${source})`,
    created_at: nowISO(),
    updated_at: nowISO()
  };
}

export function startAutoPriceRefresh(getInvestments, onTick) {
  let timer = null;
  let running = false;

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  const tick = async () => {
    if (running) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const list = (getInvestments() || []).filter((i) => i.auto_price && i.market !== 'manual' && normalizeSymbol(i.symbol));
    if (!list.length) return;
    running = true;
    try {
      const result = await refreshInvestmentPrices(list, { silent: true });
      if ((result.updated || 0) > 0 || (result.errors || []).length > 0) {
        await onTick?.(result);
      }
    } catch {
      // diam: auto-refresh tidak boleh mengganggu UI.
    } finally {
      running = false;
    }
  };

  const start = () => {
    stop();
    timer = setInterval(tick, PRICE_REFRESH_MS);
    // Refresh pertama setelah jeda singkat agar render selesai.
    setTimeout(tick, 1500);
  };

  const onVisibility = () => {
    if (document.visibilityState === 'visible') tick();
  };
  document.addEventListener('visibilitychange', onVisibility);

  start();
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}