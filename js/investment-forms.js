import { db } from './db.js';
import { appCtx, iconBox, sectionHead } from './ui.js';
import { INVESTMENT_TYPES, AUTO_PRICE_MARKETS, MARKET_BY_INVESTMENT_TYPE } from './constants.js';
import { UNITS_SCALE } from './config.js';
import {
  uuid, nowISO, escapeHtml, icon, formatIDR, formatUnits, parseRupiah, parseUnits,
  roundDiv, formatDate, formatDateTime, dateKey, dayLabel, openSheet, closeSheet, confirmDialog, toast, refreshIcons, pageSlice, pagerHtml
} from './utils.js';
import {
  projectedBalances, replayInvestments, investmentMetrics, computePocketBalances, availableBalances
} from './finance.js';
import { normalizeSymbol } from './prices.js';

const S = () => appCtx.state;
const user = () => S().user;
const dateValue = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
const isoFromDate = (value) => new Date(`${value}T12:00:00`).toISOString();

function field(label, control, hint = '') {
  return `<div class="field"><label>${escapeHtml(label)}</label>${control}${hint ? `<div class="row-sub">${escapeHtml(hint)}</div>` : ''}</div>`;
}

function moneyInput(value = '', name = 'price') {
  return `<input class="input input-money" name="${name}" inputmode="numeric" autocomplete="off" placeholder="0" value="${value ? formatIDR(value) : ''}">`;
}

function pocketOptions(selected = '') {
  const available = availableBalances(
    computePocketBalances(S().pockets, S().transactions), S().goalAllocations
  );
  return `<select class="select" name="pocket_id">
    ${S().pockets.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.name)} · tersedia ${formatIDR(available.get(p.id) || 0n)}</option>`).join('')}
  </select>`;
}

function bindForm(content, handler) {
  const form = content.querySelector('form');
  const error = content.querySelector('[data-error]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (error) error.textContent = '';
    const button = form.querySelector('button[type="submit"]');
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = 'Menyimpan...'; }
    try {
      await handler(new FormData(form));
    } catch (err) {
      if (error) error.textContent = err.message || 'Terjadi kesalahan.';
      else toast(err.message || 'Terjadi kesalahan.', 'error');
    } finally {
      if (button) { button.disabled = false; button.textContent = label; }
    }
  });
  content.querySelectorAll('.input-money').forEach((input) => {
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '');
      input.value = digits ? formatIDR(digits) : '';
    });
  });
  refreshIcons(content);
}

async function done(message) {
  closeSheet();
  await appCtx.refresh();
  toast(message, 'success');
}

function positionOf(investmentId) {
  const map = replayInvestments(S().investmentTx);
  return map.get(investmentId) || { unitsScaled: 0n, costBasis: 0n, realized: 0n, avgCost: 0n };
}

export function openInvestmentForm(id = null) {
  const item = id ? S().investments.find((i) => i.id === id) : null;
  const market = item?.market || MARKET_BY_INVESTMENT_TYPE[item?.type] || 'manual';
  const html = `
    <div class="sheet-head"><div><h2>${item ? 'Ubah aset' : 'Tambah aset investasi'}</h2><p>Crypto dan saham/ETF bisa memakai harga otomatis. Aset lain tetap manual.</p></div></div>
    <form>
      ${field('Nama aset', `<input class="input" name="name" maxlength="60" required value="${escapeHtml(item?.name || '')}" placeholder="Contoh: BBCA / Bitcoin">`)}
      ${field('Jenis investasi', `<select class="select" name="type">${INVESTMENT_TYPES.map((t) => `<option value="${t.id}" ${t.id === (item?.type || 'stock') ? 'selected' : ''}>${t.name}</option>`).join('')}</select>`)}
      ${field('Sumber harga', `<select class="select" name="market">${Object.entries(AUTO_PRICE_MARKETS).map(([k, v]) => `<option value="${k}" ${k === market ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}</select>`, 'Pilih "Manual" untuk emas/properti/deposito.')}
      ${field('Simbol (untuk harga otomatis)', `<input class="input" name="symbol" maxlength="20" value="${escapeHtml(item?.symbol || '')}" placeholder="BTC / BBCA / RDNX">`, 'Crypto: BTC, ETH, SOL. Saham/ETF IDX: BBCA, TLKM, RDNX. Kosongkan jika manual.')}
      <label class="check-row"><input type="checkbox" name="auto_price" ${item?.auto_price ? 'checked' : ''}> <span>Perbarui harga otomatis saat halaman Investasi dibuka</span></label>
      ${field('Harga saat ini per unit (Rp)', moneyInput(item?.current_price || ''), 'Harga awal/manual. Harga otomatis akan memperbarui nilai ini.')}
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(item?.note || '')}" placeholder="Opsional">`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      const typeSel = content.querySelector('select[name="type"]');
      const marketSel = content.querySelector('select[name="market"]');
      const autoBox = content.querySelector('input[name="auto_price"]');
      const symbolInput = content.querySelector('input[name="symbol"]');
      const syncMarket = () => {
        const isAuto = marketSel.value !== 'manual';
        autoBox.disabled = !isAuto;
        if (!isAuto) autoBox.checked = false;
        symbolInput.placeholder = marketSel.value === 'crypto' ? 'BTC / ETH / SOL / ...' : marketSel.value === 'idx' ? 'BBCA / TLKM / RDNX (saham/ETF IDX)' : 'Kosongkan untuk manual';
      };
      // Saran market saat ganti jenis (hanya jika user belum set manual secara sadar pada aset baru).
      typeSel.addEventListener('change', () => {
        if (item) return;
        const suggested = MARKET_BY_INVESTMENT_TYPE[typeSel.value] || 'manual';
        marketSel.value = suggested;
        syncMarket();
      });
      typeSel.addEventListener('change', syncMarket);
      marketSel.addEventListener('change', syncMarket);
      syncMarket();

      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        const price = parseRupiah(data.get('price'));
        const type = data.get('type');
        const marketVal = data.get('market') || 'manual';
        const symbol = normalizeSymbol(data.get('symbol') || '');
        const autoPrice = data.get('auto_price') === 'on' && marketVal !== 'manual';
        if (!name) throw new Error('Nama aset wajib diisi.');
        if (price <= 0n) throw new Error('Harga saat ini harus lebih dari 0.');
        if (marketVal !== 'manual' && autoPrice && !symbol) throw new Error('Simbol wajib diisi untuk harga otomatis.');
        if (marketVal === 'crypto' && symbol && !/^[A-Z0-9-]{2,15}$/.test(symbol)) throw new Error('Simbol crypto tidak valid.');
        if (marketVal === 'idx' && symbol && !/^[A-Z0-9]{2,10}$/.test(symbol)) throw new Error('Simbol saham/ETF IDX tidak valid (contoh: BBCA).');
        const row = {
          id: item?.id || uuid(), user_id: user().id, name, type,
          symbol,
          market: AUTO_PRICE_MARKETS[marketVal] ? marketVal : 'manual',
          auto_price: autoPrice,
          current_price: price,
          price_source: item?.price_source || (autoPrice ? marketVal : 'manual'),
          last_price_at: item?.last_price_at || null,
          note: (data.get('note') || '').trim(),
          created_at: item?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { investments: [row] }, recalc: false });
        await done(item ? 'Aset diperbarui.' : 'Aset ditambahkan. Lanjutkan dengan pembelian.');
      });
    }
  });
}

export function openInvestmentTxForm(kind, investmentId) {
  const inv = S().investments.find((i) => i.id === investmentId);
  if (!inv) return;
  const position = positionOf(investmentId);
  const labels = { buy: 'Catat pembelian', sell: 'Catat penjualan', price: 'Perbarui harga' };
  let body = '';
  if (kind === 'price') {
    const auto = inv.auto_price && inv.market !== 'manual';
    body = `
      ${auto ? `<div class="row-sub" style="margin-bottom:10px">Aset ini memakai harga otomatis${inv.symbol ? ` (${escapeHtml(normalizeSymbol(inv.symbol))})` : ''}. Kamu tetap bisa set harga manual sekarang.</div>` : ''}
      ${field('Harga baru per unit (Rp)', moneyInput(inv.current_price))}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue()}">`)}
      ${field('Catatan', `<input class="input" name="note" maxlength="80" placeholder="Opsional">`)}`;
  } else {
    const isIdx = inv.market === 'idx';
    const unitLabel = isIdx ? 'Jumlah lot (1 lot = 100 lembar)' : 'Jumlah unit';
    const unitHint = isIdx ? 'Input lot. Sistem otomatis x100 lembar.' : 'Maksimal 6 desimal.';
    const available = isIdx ? `${formatUnits(position.unitsScaled / 100n)} lot (${formatUnits(position.unitsScaled)} lembar)` : `${formatUnits(position.unitsScaled)} unit`;
    const placeholder = kind === 'sell'
      ? (isIdx ? formatUnits(position.unitsScaled / 100n) : formatUnits(position.unitsScaled))
      : '0';
    body = `
      ${field(unitLabel, `<input class="input" name="units" inputmode="decimal" placeholder="${placeholder}" autocomplete="off">`, unitHint)}
      ${field(isIdx ? 'Harga per lembar (Rp)' : 'Harga per unit (Rp)', moneyInput(inv.current_price))}
      ${field(kind === 'buy' ? 'Wallet sumber' : 'Wallet penerima', pocketOptions(S().pockets[0]?.id))}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue()}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" placeholder="Opsional">`)}
      </div>
      <div class="row-sub">${kind === 'sell' ? `Tersedia: ${available} · Modal/unit: ${formatIDR(position.avgCost || 0n)}` : (isIdx ? 'Total = lot x 100 x harga per lembar.' : 'Total akan dihitung otomatis dari unit × harga.')}</div>`;
  }
  const html = `
    <div class="sheet-head"><div><h2>${labels[kind]}</h2><p>${escapeHtml(inv.name)}</p></div></div>
    <form>${body}<div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const date = isoFromDate(dateRaw);
        const note = (data.get('note') || '').trim();
        const price = parseRupiah(data.get('price'));
        if (price <= 0n) throw new Error('Harga per unit harus lebih dari 0.');
        const puts = { investments: [] };
        const txRow = {
          id: uuid(), user_id: user().id, investment_id: inv.id, type: kind,
          units_scaled: 0n, price, amount: 0n, date, note,
          created_at: nowISO(), updated_at: nowISO()
        };
        if (kind === 'price') {
          puts.investments.push({ ...inv, current_price: price, price_source: 'manual', last_price_at: nowISO(), note: note || inv.note, updated_at: nowISO() });
        } else {
          let units = parseUnits(data.get('units'));
          if (!units || units <= 0n) throw new Error(inv.market === 'idx' ? 'Jumlah lot harus lebih dari 0.' : 'Jumlah unit harus lebih dari 0 (maksimal 6 desimal).');
          if (inv.market === 'idx') units = units * 100n;
          if (kind === 'sell' && units > position.unitsScaled) throw new Error(inv.market === 'idx'
            ? `Lot tersedia hanya ${formatUnits(position.unitsScaled / 100n)} lot.`
            : `Unit tersedia hanya ${formatUnits(position.unitsScaled)}.`);
          const amount = roundDiv(units * price, UNITS_SCALE);
          if (amount <= 0n) throw new Error('Nominal transaksi terlalu kecil.');
          const pocketId = data.get('pocket_id');
          if (!pocketId) throw new Error('Pilih wallet.');
          txRow.units_scaled = units;
          txRow.amount = amount;
          const ledger = {
            id: uuid(), user_id: user().id, type: kind === 'buy' ? 'invest_buy' : 'invest_sell',
            amount, category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: null,
            date, note: `${kind === 'buy' ? 'Beli' : 'Jual'} ${inv.name}`, ref_id: txRow.id,
            created_at: nowISO(), updated_at: nowISO()
          };
          projectedBalances(S().pockets, S().transactions, ledger, {
            allowNegative: !!user().allow_negative, allocations: S().goalAllocations
          });
          txRow.ledger_id = ledger.id;
          puts.transactions = [ledger];
          puts.investments.push({ ...inv, current_price: price, updated_at: nowISO() });
        }
        puts.investment_transactions = [txRow];
        await db.commit({ puts, recalc: true });
        await done(kind === 'price' ? 'Harga diperbarui.' : kind === 'buy' ? 'Pembelian tercatat.' : 'Penjualan tercatat.');
      });
    }
  });
}

export function openInvestmentDetail(id) {
  const inv = S().investments.find((i) => i.id === id);
  if (!inv) return;
  const position = positionOf(inv.id);
  const metrics = investmentMetrics(position, inv.current_price);
  const history = S().investmentTx.filter((t) => t.investment_id === inv.id).sort((a, b) => b.date.localeCompare(a.date));
  let page = 1;
  const type = INVESTMENT_TYPES.find((t) => t.id === inv.type);
  const auto = inv.auto_price && inv.market !== 'manual';
  const html = `
    <div class="sheet-head"><div><h2>${escapeHtml(inv.name)}</h2><p>${type?.name || 'Investasi'}${inv.symbol ? ` · ${escapeHtml(normalizeSymbol(inv.symbol))}` : ''}${inv.note ? ` · ${escapeHtml(inv.note)}` : ''}</p></div></div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">Nilai pasar</div><div class="stat-value">${formatIDR(metrics.marketValue)}</div></div>
      <div class="stat-card"><div class="stat-label">Modal saat ini</div><div class="stat-value">${formatIDR(metrics.costBasis)}</div></div>
      <div class="stat-card"><div class="stat-label">Unrealized P/L</div><div class="stat-value ${metrics.unrealized >= 0n ? 'text-success' : 'text-danger'}">${formatIDR(metrics.unrealized)}</div></div>
      <div class="stat-card"><div class="stat-label">Realized P/L</div><div class="stat-value ${metrics.realized >= 0n ? 'text-success' : 'text-danger'}">${formatIDR(metrics.realized)}</div></div>
    </div>
    <div class="card card-pad">
      <div class="row-sub">Unit dimiliki</div><div style="font-weight:650">${formatUnits(metrics.unitsScaled)} unit</div>
      <div class="row-sub mt-8">Harga per unit</div><div style="font-weight:650">${formatIDR(inv.current_price)}</div>
      <div class="row-sub mt-8">Harga otomatis</div><div style="font-weight:650">${auto ? `Aktif (${inv.market === 'crypto' ? 'Crypto' : 'Saham/ETF IDX'})` : 'Manual'}</div>
      <div class="row-sub mt-8">Update terakhir</div><div style="font-weight:650">${inv.last_price_at ? escapeHtml(formatDateTime(inv.last_price_at)) : 'Belum pernah'}</div>
      <div class="row-sub mt-8">Return</div><div style="font-weight:650" class="${metrics.returnPct >= 0 ? 'text-success' : 'text-danger'}">${metrics.returnPct.toFixed(1)}%</div>
    </div>
    <div class="form-actions cols-3">
      <button class="btn btn-primary" data-action="invest-buy" data-id="${inv.id}">${icon('plus')} Beli</button>
      <button class="btn btn-ghost" data-action="invest-sell" data-id="${inv.id}">${icon('arrow-up-right')} Jual</button>
      <button class="btn btn-ghost" data-action="invest-price" data-id="${inv.id}">${icon('refresh-cw')} Harga</button>
    </div>
    <div class="form-actions">
      <button class="btn btn-outline" data-action="invest-edit" data-id="${inv.id}">${icon('pencil')} Ubah aset</button>
      <button class="btn btn-danger" data-action="invest-delete" data-id="${inv.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionHead('Riwayat transaksi')}
    <div id="invest-tx-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#invest-tx-list');
        const pg = pageSlice(history, page, 10);
        page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((t) => `
      <div class="list-row">
        ${iconBox(t.type === 'buy' ? 'arrow-down-left' : t.type === 'sell' ? 'arrow-up-right' : 'refresh-cw', t.type === 'buy' ? 'success' : t.type === 'sell' ? 'danger' : '')}
        <div class="row-main"><div class="row-title">${t.type === 'buy' ? 'Pembelian' : t.type === 'sell' ? 'Penjualan' : 'Update harga'}</div>
        <div class="row-sub">${formatDate(t.date, user().date_format)}${t.units_scaled ? ` · ${formatUnits(t.units_scaled)} unit` : ''}</div></div>
        <div class="row-end"><div class="row-amount">${t.amount ? formatIDR(t.amount) : '-'}</div><div class="row-sub">${formatIDR(t.price)}/unit</div></div>
      </div>`).join('') : '<div class="empty"><p>Belum ada transaksi pada aset ini.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'invest-tx-page')}`;
        box.querySelectorAll('[data-action="invest-tx-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="invest-buy"]').onclick = () => openInvestmentTxForm('buy', inv.id);
      content.querySelector('[data-action="invest-sell"]').onclick = () => openInvestmentTxForm('sell', inv.id);
      content.querySelector('[data-action="invest-price"]').onclick = () => openInvestmentTxForm('price', inv.id);
      content.querySelector('[data-action="invest-edit"]').onclick = () => openInvestmentForm(inv.id);
      content.querySelector('[data-action="invest-delete"]').onclick = async () => {
        const ok = await confirmDialog(`Hapus aset "${inv.name}" beserta seluruh riwayat transaksinya?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        const txIds = history.map((t) => t.ledger_id).filter(Boolean);
        await db.commit({
          deletes: { investments: [inv.id], investment_transactions: history.map((t) => t.id), transactions: txIds },
          recalc: true
        });
        await done('Aset dihapus.');
      };
    }
  });
}
