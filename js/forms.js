import { db } from './db.js';
import { appCtx, iconBox, signedAmount } from './ui.js';
import { applyReceipt, mountReceiptScan, receiptScanMarkup } from './receipt.js';
import {
  INCOME_CATEGORIES, EXPENSE_CATEGORIES, TX_TYPES, POCKET_COLORS, WALLET_ICONS,
  GOAL_COLORS, GOAL_ICONS, CARD_COLORS, CARD_ICONS
} from './constants.js';
import {
  uuid, nowISO, escapeHtml, icon, formatIDR, parseRupiah, formatDate, dayLabel,
  openSheet, closeSheet, confirmDialog, toast, refreshIcons, pageSlice, pagerHtml
} from './utils.js';
import {
  projectedBalances, debtRemaining, receivableRemaining, computePocketBalances,
  availableBalances, allocatedByWallet, goalBalances, goalPct, goalMonthlySuggestion,
  cardBalances, cardAvailableLimit, cardStatementSummary, installmentSummary,
  buildInstallmentSchedule, parsePercentBps, formatPercentBps, feeFromRateBps, computeFeeRateBps
} from './finance.js';

const S = () => appCtx.state;
const user = () => S().user;
const dateValue = (iso) => {
  if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return iso ? new Date(iso).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
};
const isoFromDate = (value) => new Date(`${value}T12:00:00`).toISOString();

function field(label, control, hint = '') {
  return `<div class="field"><label>${escapeHtml(label)}</label>${control}${hint ? `<div class="row-sub">${escapeHtml(hint)}</div>` : ''}</div>`;
}

function moneyInput(value = '', id = 'amount') {
  const amount = typeof value === 'string' ? parseRupiah(value) : BigInt(value || 0);
  return `<input class="input input-money" id="${id}" name="${id}" inputmode="numeric" autocomplete="off" placeholder="0" value="${amount ? formatIDR(amount) : ''}">`;
}

function walletAvailable() {
  const ledger = computePocketBalances(S().pockets, S().transactions);
  return availableBalances(ledger, S().goalAllocations);
}

function pocketOptions(selected = '', includePlaceholder = true) {
  const available = walletAvailable();
  return `<select class="select" name="pocket_id" id="pocket_id">
    ${includePlaceholder ? '<option value="">Pilih wallet</option>' : ''}
    ${S().pockets.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.name)} · tersedia ${formatIDR(available.get(p.id) || 0n)}</option>`).join('')}
  </select>`;
}

function cardOptions(selected = '') {
  const balances = cardBalances(S().creditCards, S().transactions);
  return `<select class="select" name="credit_card_id" id="credit_card_id">
    ${S().creditCards.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${escapeHtml(c.name)}${c.last4 ? ` ···· ${escapeHtml(c.last4)}` : ''} · tagihan ${formatIDR(balances.get(c.id) || 0n)}</option>`).join('')}
  </select>`;
}

function installmentSummaryState(asOf = new Date()) {
  return installmentSummary(
    S().cardInstallments, S().cardInstallmentEntries, S().transactions, asOf
  );
}

function installmentEntriesFor(installmentId) {
  return S().cardInstallmentEntries
    .filter((entry) => entry.installment_id === installmentId)
    .sort((a, b) => Number(a.sequence) - Number(b.sequence));
}

function hasInstallmentPayments(installmentId) {
  const entryIds = new Set(installmentEntriesFor(installmentId).map((entry) => entry.id));
  return S().transactions.some((tx) => tx.type === 'card_installment_payment' && entryIds.has(tx.ref_id));
}

function categoryOptions(type, selected = '') {
  const custom = S().categories.filter((c) => c.type === type);
  const base = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const all = [...base, ...custom.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))];
  return `<select class="select" name="category_id" id="category_id">
    ${all.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
    <option value="__new">+ Kategori baru…</option>
  </select>`;
}

function sheetHead(title, subtitle) {
  return `<div class="sheet-head"><div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p></div></div>`;
}

function bindForm(content, handler) {
  const form = content.querySelector('form');
  const error = content.querySelector('[data-error]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (error) error.textContent = '';
    const button = form.querySelector('button[type="submit"]');
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = 'Menyimpan…'; }
    try {
      await handler(new FormData(form), form);
    } catch (err) {
      if (error) error.textContent = err.message || 'Terjadi kesalahan.';
      else toast(err.message || 'Terjadi kesalahan.', 'error');
    } finally {
      if (button) { button.disabled = false; button.textContent = label; }
    }
  });
  content.querySelectorAll('.input-money').forEach((amount) => {
    amount.addEventListener('input', () => {
      const digits = amount.value.replace(/\D/g, '');
      amount.value = digits ? formatIDR(digits) : '';
    });
  });
  refreshIcons(content);
}

async function done(message = 'Tersimpan.') {
  closeSheet();
  await appCtx.refresh();
  toast(message, 'success');
}

function newId() { return uuid(); }

export function openSimpleTransaction(type, txId = null, preset = {}) {
  const tx = txId ? S().transactions.find((t) => t.id === txId) : null;
  const isIncome = type === 'income';
  const canScan = type === 'expense' && !tx;
  const amountValue = preset.amount ?? tx?.amount ?? '';
  const categoryId = preset.category_id || tx?.category_id || (isIncome ? 'salary' : 'food');
  const pocketId = preset.pocket_id || tx?.pocket_id || S().pockets[0]?.id;
  const dateValueRaw = preset.date || dateValue(tx?.date);
  const noteValue = preset.note ?? tx?.note ?? '';
  const html = `
    ${sheetHead(tx ? 'Ubah transaksi' : isIncome ? 'Tambah pemasukan' : 'Tambah pengeluaran', 'Nominal dalam Rupiah, tanpa desimal.')}
    ${canScan ? receiptScanMarkup() : ''}
    <form>
      ${field('Nominal (Rp)', moneyInput(amountValue))}
      ${field('Kategori', categoryOptions(type, categoryId))}
      ${field('Wallet', pocketOptions(pocketId))}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(dateValueRaw)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" placeholder="Opsional" value="${escapeHtml(noteValue)}">`)}
      </div>
      <button type="button" class="btn btn-outline btn-block mt-8" data-action="add-category" data-type="${type}">${icon('plus')} Kategori baru</button>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      if (canScan) mountReceiptScan(content, { onResult: (receipt) => applyReceipt(content.querySelector('form'), receipt) });
      content.querySelector('[data-action="add-category"]').onclick = () => {
        const values = Object.fromEntries(new FormData(content.querySelector('form')).entries());
        openCategoryForm(type, (id) => openSimpleTransaction(type, tx?.id || null, { ...values, category_id: id }));
      };
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        let categoryId = data.get('category_id');
        if (categoryId === '__new') throw new Error('Pilih kategori baru yang sudah dibuat.');
        const pocketId = data.get('pocket_id');
        if (!pocketId) throw new Error('Pilih wallet terlebih dahulu.');
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const candidate = {
          id: tx?.id || newId(), user_id: user().id, type, amount, category_id: categoryId,
          // Eksplisit null: transaksi non-kartu tidak boleh menyimpan credit_card_id.
          pocket_id: pocketId, to_pocket_id: null, credit_card_id: null, date: isoFromDate(dateRaw),
          note: (data.get('note') || '').trim(), ref_id: tx?.ref_id || null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, candidate, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { transactions: [candidate] }, recalc: true });
        await done(tx ? 'Transaksi diperbarui.' : 'Transaksi tersimpan.');
      });
    }
  });
}

export function openTransferForm(txId = null) {
  const tx = txId ? S().transactions.find((t) => t.id === txId) : null;
  const transfer = tx ? S().pocketTransfers.find((t) => t.transfer_id === tx.id) : null;
  const html = `
    ${sheetHead('Transfer antar-wallet', 'Saldo berpindah, total kas tidak berubah.')}
    <form>
      ${field('Nominal (Rp)', moneyInput(tx ? tx.amount : ''))}
      ${field('Dari wallet', pocketOptions(tx?.pocket_id, false))}
      ${field('Ke wallet', `<select class="select" name="to_pocket_id" id="to_pocket_id">
        ${S().pockets.map((p) => `<option value="${p.id}" ${p.id === tx?.to_pocket_id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
      </select>`)}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(tx?.date)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" placeholder="Opsional" value="${escapeHtml(tx?.note || '')}">`)}
      </div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Transfer</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const from = data.get('pocket_id');
        const to = data.get('to_pocket_id');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (!from || !to) throw new Error('Pilih kedua wallet.');
        if (from === to) throw new Error('Wallet sumber dan tujuan harus berbeda.');
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const candidate = {
          id: tx?.id || newId(), user_id: user().id, type: 'transfer', amount,
          category_id: null, pocket_id: from, to_pocket_id: to, credit_card_id: null,
          date: isoFromDate(dateRaw),
          note: (data.get('note') || '').trim(), ref_id: transfer?.id || null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, candidate, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null,
          allocations: S().goalAllocations
        });
        const transferRow = {
          id: transfer?.id || newId(), user_id: user().id, transfer_id: candidate.id,
          from_pocket_id: from, to_pocket_id: to, amount, date: candidate.date,
          note: candidate.note, created_at: transfer?.created_at || nowISO(), updated_at: nowISO()
        };
        candidate.ref_id = transferRow.id;
        await db.commit({
          puts: { transactions: [candidate], pocket_transfers: [transferRow] }, recalc: true
        });
        await done('Transfer berhasil.');
      });
    }
  });
}

export function openDebtForm(debtId = null) {
  const debt = debtId ? S().debts.find((d) => d.id === debtId) : null;
  const linked = debt ? S().transactions.find((t) => t.ref_id === debt.id && t.type === 'debt_disburse') : null;
  const html = `
    ${sheetHead(debt ? 'Ubah utang' : 'Catat utang baru', 'Uang pinjaman masuk ke wallet yang dipilih.')}
    <form>
      ${field('Nama pemberi pinjaman', `<input class="input" name="lender_name" maxlength="60" required value="${escapeHtml(debt?.lender_name || '')}" placeholder="Contoh: Andi">`)}
      ${field('Jumlah pinjaman (Rp)', moneyInput(debt ? debt.principal : ''))}
      ${field('Wallet penerima', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
      <div class="field-row">
        ${field('Tanggal pinjam', `<input class="input" type="date" name="date" value="${dateValue(debt?.date || linked?.date)}">`)}
        ${field('Jatuh tempo', `<input class="input" type="date" name="due_date" value="${debt?.due_date ? dateValue(debt.due_date) : ''}">`)}
      </div>
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(debt?.note || '')}" placeholder="Opsional">`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const lender = (data.get('lender_name') || '').trim();
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (!lender) throw new Error('Nama pemberi pinjaman wajib diisi.');
        if (amount <= 0n) throw new Error('Jumlah pinjaman harus lebih dari 0.');
        if (!pocketId) throw new Error('Pilih wallet penerima.');
        if (!dateRaw) throw new Error('Tanggal pinjam wajib diisi.');
        const paid = debt ? debtRemaining(debt, S().debtPayments.filter((p) => p.debt_id === debt.id)) : 0n;
        if (amount < paid) throw new Error('Jumlah tidak boleh lebih kecil dari cicilan yang sudah dibayar.');
        const row = {
          id: debt?.id || newId(), user_id: user().id, lender_name: lender, principal: amount,
          date: isoFromDate(dateRaw), due_date: data.get('due_date') ? isoFromDate(data.get('due_date')) : null,
          note: (data.get('note') || '').trim(), status: 'open',
          created_at: debt?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'debt_disburse', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: null,
          date: row.date, note: `Pinjaman dari ${lender}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { debts: [row], transactions: [tx] }, recalc: true });
        await done(debt ? 'Utang diperbarui.' : 'Utang tercatat.');
      });
    }
  });
}

export function openDebtPaymentForm(debtId, paymentId = null) {
  const debt = S().debts.find((d) => d.id === debtId);
  if (!debt) return;
  const payment = paymentId ? S().debtPayments.find((p) => p.id === paymentId) : null;
  const linked = payment ? S().transactions.find((t) => t.ref_id === payment.id && t.type === 'debt_payment') : null;
  const remaining = debtRemaining(debt, S().debtPayments.filter((p) => p.debt_id === debt.id && p.id !== paymentId));
  const html = `
    ${sheetHead('Bayar utang', `Sisa utang: ${formatIDR(remaining)}`)}
    <form>
      ${field('Nominal bayar (Rp)', moneyInput(payment ? payment.amount : ''))}
      ${field('Wallet sumber', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(payment?.date)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(payment?.note || '')}" placeholder="Opsional">`)}
      </div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (amount > remaining) throw new Error(`Nominal melebihi sisa utang (${formatIDR(remaining)}).`);
        if (!pocketId) throw new Error('Pilih wallet sumber.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const row = {
          id: payment?.id || newId(), user_id: user().id, debt_id: debt.id, amount,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          created_at: payment?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'debt_payment', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: null,
          date: row.date, note: `Pembayaran utang ke ${debt.lender_name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { debt_payments: [row], transactions: [tx] }, recalc: true });
        await done('Pembayaran tercatat.');
      });
    }
  });
}

export function openReceivableForm(receivableId = null) {
  const item = receivableId ? S().receivables.find((r) => r.id === receivableId) : null;
  const linked = item ? S().transactions.find((t) => t.ref_id === item.id && t.type === 'receivable_disburse') : null;
  const html = `
    ${sheetHead(item ? 'Ubah piutang' : 'Catat piutang baru', 'Uang yang kamu pinjamkan keluar dari wallet.')}
    <form>
      ${field('Nama peminjam', `<input class="input" name="borrower_name" maxlength="60" required value="${escapeHtml(item?.borrower_name || '')}" placeholder="Contoh: Budi">`)}
      ${field('Jumlah piutang (Rp)', moneyInput(item ? item.principal : ''))}
      ${field('Wallet sumber', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(item?.date || linked?.date)}">`)}
        ${field('Jatuh tempo', `<input class="input" type="date" name="due_date" value="${item?.due_date ? dateValue(item.due_date) : ''}">`)}
      </div>
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(item?.note || '')}" placeholder="Opsional">`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const name = (data.get('borrower_name') || '').trim();
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (!name) throw new Error('Nama peminjam wajib diisi.');
        if (amount <= 0n) throw new Error('Jumlah harus lebih dari 0.');
        if (!pocketId) throw new Error('Pilih wallet sumber.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const paid = item ? receivableRemaining(item, S().receivablePayments.filter((p) => p.receivable_id === item.id)) : 0n;
        if (amount < paid) throw new Error('Jumlah tidak boleh lebih kecil dari pembayaran yang sudah diterima.');
        const row = {
          id: item?.id || newId(), user_id: user().id, borrower_name: name, principal: amount,
          date: isoFromDate(dateRaw), due_date: data.get('due_date') ? isoFromDate(data.get('due_date')) : null,
          note: (data.get('note') || '').trim(), status: 'open',
          created_at: item?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'receivable_disburse', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: null,
          date: row.date, note: `Piutang dari ${name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { receivables: [row], transactions: [tx] }, recalc: true });
        await done(item ? 'Piutang diperbarui.' : 'Piutang tercatat.');
      });
    }
  });
}

export function openReceivablePaymentForm(receivableId, paymentId = null) {
  const item = S().receivables.find((r) => r.id === receivableId);
  if (!item) return;
  const payment = paymentId ? S().receivablePayments.find((p) => p.id === paymentId) : null;
  const linked = payment ? S().transactions.find((t) => t.ref_id === payment.id && t.type === 'receivable_payment') : null;
  const remaining = receivableRemaining(item, S().receivablePayments.filter((p) => p.receivable_id === item.id && p.id !== paymentId));
  const html = `
    ${sheetHead('Terima pembayaran', `Sisa piutang: ${formatIDR(remaining)}`)}
    <form>
      ${field('Nominal diterima (Rp)', moneyInput(payment ? payment.amount : ''))}
      ${field('Wallet tujuan', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(payment?.date)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(payment?.note || '')}" placeholder="Opsional">`)}
      </div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (amount > remaining) throw new Error(`Nominal melebihi sisa piutang (${formatIDR(remaining)}).`);
        if (!pocketId) throw new Error('Pilih wallet tujuan.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const row = {
          id: payment?.id || newId(), user_id: user().id, receivable_id: item.id, amount,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          created_at: payment?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'receivable_payment', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: null,
          date: row.date, note: `Penerimaan piutang dari ${item.borrower_name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { receivable_payments: [row], transactions: [tx] }, recalc: true });
        await done('Pembayaran diterima.');
      });
    }
  });
}

export function openPocketForm(pocketId = null) {
  const pocket = pocketId ? S().pockets.find((p) => p.id === pocketId) : null;
  const html = `
    ${sheetHead(pocket ? 'Ubah wallet' : 'Buat wallet baru', 'Wallet menyimpan uang yang benar-benar kamu miliki.')}
    <form>
      ${field('Nama wallet', `<input class="input" name="name" maxlength="40" required value="${escapeHtml(pocket?.name || '')}" placeholder="Contoh: Rekening BCA">`)}
      <div class="field"><label>Warna</label>
        <div class="type-picker">${POCKET_COLORS.map((c) => `
          <button type="button" class="type-option color-option ${c === (pocket?.color || POCKET_COLORS[0]) ? 'active' : ''}" data-color="${c}" style="height:44px">
            <span style="width:22px;height:22px;border-radius:8px;background:${c};display:block"></span>
          </button>`).join('')}</div>
      </div>
      ${field('Ikon', `<select class="select" name="icon">${WALLET_ICONS.map((ic) => `<option value="${ic}" ${ic === (pocket?.icon || 'wallet') ? 'selected' : ''}>${ic.replace(/-/g, ' ')}</option>`).join('')}</select>`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      let color = pocket?.color || POCKET_COLORS[0];
      content.querySelectorAll('.color-option').forEach((btn) => {
        btn.onclick = () => {
          color = btn.dataset.color;
          content.querySelectorAll('.color-option').forEach((b) => b.classList.toggle('active', b === btn));
        };
      });
      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        if (!name) throw new Error('Nama wallet wajib diisi.');
        const existingWithName = S().pockets.find((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== pocket?.id);
        if (existingWithName) throw new Error('Nama wallet sudah digunakan.');
        const row = {
          id: pocket?.id || newId(), user_id: user().id, name, color, icon: data.get('icon') || 'wallet',
          target_amount: 0n, balance: pocket?.balance || 0n,
          created_at: pocket?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { pockets: [row] }, recalc: false });
        await done(pocket ? 'Wallet diperbarui.' : 'Wallet dibuat.');
      });
    }
  });
}

export function openGoalForm(goalId = null) {
  const goal = goalId ? S().goals.find((g) => g.id === goalId) : null;
  const html = `
    ${sheetHead(goal ? 'Ubah kantong' : 'Buat kantong baru', 'Kantong adalah rencana dana masa depan, bukan saldo kas terpisah.')}
    <form>
      ${field('Nama kantong', `<input class="input" name="name" maxlength="40" required value="${escapeHtml(goal?.name || '')}" placeholder="Contoh: Dana Darurat">`)}
      ${field('Target dana (Rp)', moneyInput(goal?.target_amount || ''))}
      ${field('Target tanggal (opsional)', `<input class="input" type="date" name="target_date" value="${goal?.target_date ? dateValue(goal.target_date) : ''}">`)}
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(goal?.note || '')}" placeholder="Opsional">`)}
      <div class="field"><label>Warna</label>
        <div class="type-picker">${GOAL_COLORS.map((c) => `
          <button type="button" class="type-option color-option ${c === (goal?.color || GOAL_COLORS[0]) ? 'active' : ''}" data-color="${c}" style="height:44px">
            <span style="width:22px;height:22px;border-radius:8px;background:${c};display:block"></span>
          </button>`).join('')}</div>
      </div>
      ${field('Ikon', `<select class="select" name="icon">${GOAL_ICONS.map((ic) => `<option value="${ic}" ${ic === (goal?.icon || 'piggy-bank') ? 'selected' : ''}>${ic.replace(/-/g, ' ')}</option>`).join('')}</select>`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      let color = goal?.color || GOAL_COLORS[0];
      content.querySelectorAll('.color-option').forEach((btn) => {
        btn.onclick = () => {
          color = btn.dataset.color;
          content.querySelectorAll('.color-option').forEach((b) => b.classList.toggle('active', b === btn));
        };
      });
      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        const target = parseRupiah(data.get('amount'));
        if (!name) throw new Error('Nama kantong wajib diisi.');
        if (target <= 0n) throw new Error('Target dana harus lebih dari 0.');
        const existingWithName = S().goals.find((g) => g.name.toLowerCase() === name.toLowerCase() && g.id !== goal?.id);
        if (existingWithName) throw new Error('Nama kantong sudah digunakan.');
        const targetRaw = data.get('target_date');
        const row = {
          id: goal?.id || newId(), user_id: user().id, name, color,
          icon: data.get('icon') || 'piggy-bank', target_amount: target,
          target_date: targetRaw ? isoFromDate(targetRaw) : null,
          note: (data.get('note') || '').trim(),
          created_at: goal?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { savings_goals: [row] }, recalc: false });
        await done(goal ? 'Kantong diperbarui.' : 'Kantong dibuat.');
      });
    }
  });
}

export function openGoalAllocationForm(goalId, direction = 'deposit', allocationId = null) {
  const goal = S().goals.find((g) => g.id === goalId);
  if (!goal) return;
  const allocation = allocationId ? S().goalAllocations.find((a) => a.id === allocationId) : null;
  const others = S().goalAllocations.filter((a) => a.id !== allocationId);
  const ledger = computePocketBalances(S().pockets, S().transactions);
  const available = availableBalances(ledger, others);
  const allocated = allocatedByWallet(others);
  const goals = goalBalances(S().goals, others);
  const goalBalance = goals.get(goal.id) || 0n;
  const isWithdraw = direction === 'withdraw';
  const options = S().pockets.map((wallet) => {
    const amount = isWithdraw ? (allocated.get(wallet.id) || 0n) : (available.get(wallet.id) || 0n);
    return { wallet, amount };
  }).filter(({ wallet, amount }) => amount > 0n || wallet.id === allocation?.wallet_id);
  if (!options.length) {
    toast(isWithdraw ? 'Belum ada dana kantong yang bisa ditarik.' : 'Belum ada dana tersedia di wallet.', 'error');
    return;
  }
  const selectedWallet = allocation?.wallet_id || options[0]?.wallet.id || '';
  const html = `
    ${sheetHead(isWithdraw ? 'Tarik dari kantong' : 'Isi kantong', `${escapeHtml(goal.name)} · ${isWithdraw ? 'dana kembali ke wallet' : 'dana tetap di wallet'}`)}
    <form>
      ${field('Nominal (Rp)', moneyInput(allocation ? allocation.amount : ''))}
      ${field(isWithdraw ? 'Kembalikan ke wallet' : 'Sumber wallet', `<select class="select" name="wallet_id" id="wallet_id">
        ${options.length ? options.map(({ wallet, amount }) => `<option value="${wallet.id}" ${wallet.id === selectedWallet ? 'selected' : ''}>${escapeHtml(wallet.name)} · ${isWithdraw ? 'terisi' : 'tersedia'} ${formatIDR(amount)}</option>`).join('') : '<option value="">Tidak ada wallet yang memenuhi</option>'}
      </select>`)}
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(allocation?.date)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(allocation?.note || '')}" placeholder="Opsional">`)}
      </div>
      <div class="row-sub">${isWithdraw ? `Saldo kantong saat ini ${formatIDR(goalBalance)}.` : `Dana tersedia dihitung setelah alokasi kantong lain.`}</div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        ${allocation ? `<button type="button" class="btn btn-danger" data-action="delete-allocation">Hapus</button>` : '<button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>'}
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      content.querySelector('[data-action="delete-allocation"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Hapus catatan isi/tarik kantong ini?', { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await db.commit({ deletes: { goal_allocations: [allocation.id] }, recalc: false });
        await done('Catatan kantong dihapus.');
      });
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const walletId = data.get('wallet_id');
        const dateRaw = data.get('date');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (!walletId) throw new Error('Pilih wallet.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        if (isWithdraw) {
          if (amount > goalBalance) throw new Error(`Nominal melebihi saldo kantong (${formatIDR(goalBalance)}).`);
          const fromWallet = allocated.get(walletId) || 0n;
          if (amount > fromWallet) throw new Error(`Nominal melebihi dana kantong di wallet ini (${formatIDR(fromWallet)}).`);
        } else {
          const left = available.get(walletId) || 0n;
          if (amount > left) throw new Error(`Dana tersedia di wallet ini hanya ${formatIDR(left)}.`);
        }
        const row = {
          id: allocation?.id || newId(), user_id: user().id, goal_id: goal.id,
          wallet_id: walletId, amount, direction: isWithdraw ? 'withdraw' : 'deposit',
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          created_at: allocation?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { goal_allocations: [row] }, recalc: false });
        await done(isWithdraw ? 'Dana ditarik dari kantong.' : 'Kantong diisi.');
      });
    }
  });
}

export function openCategoryForm(type, onCreated) {
  const html = `
    ${sheetHead('Kategori baru', type === 'income' ? 'Untuk pemasukan.' : 'Untuk pengeluaran.')}
    <form>
      ${field('Nama kategori', `<input class="input" name="name" maxlength="30" required placeholder="Contoh: Asuransi">`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        if (!name) throw new Error('Nama kategori wajib diisi.');
        const id = uuid();
        await db.commit({
          puts: { categories: [{ id, user_id: user().id, type, name, icon: 'circle-ellipsis', created_at: nowISO(), updated_at: nowISO() }] }
        });
        await appCtx.refresh();
        closeSheet();
        onCreated?.(id);
        toast('Kategori ditambahkan.', 'success');
      });
    }
  });
}

export function openTransactionDetail(txId) {
  const tx = S().transactions.find((t) => t.id === txId);
  if (!tx) return;
  const meta = TX_TYPES[tx.type] || { label: tx.type, icon: 'receipt' };
  const from = S().pockets.find((p) => p.id === tx.pocket_id);
  const to = S().pockets.find((p) => p.id === tx.to_pocket_id);
  const card = S().creditCards.find((c) => c.id === tx.credit_card_id);
  const amount = signedAmount(tx);
  const installment = tx.ref_id
    ? S().cardInstallments.find((item) => item.id === tx.ref_id)
      || S().cardInstallments.find((item) => S().cardInstallmentEntries.some((entry) => entry.id === tx.ref_id && entry.installment_id === item.id))
    : null;
  const canEdit = [
    'income', 'expense', 'transfer', 'debt_disburse', 'debt_payment',
    'receivable_disburse', 'receivable_payment', 'card_charge', 'card_refund', 'card_payment',
    'card_installment_payment', 'adjustment_in', 'adjustment_out'
  ].includes(tx.type);
  const isInstallmentLedger = tx.type === 'card_installment_charge' || tx.type === 'card_installment_payment';
  const html = `
    ${sheetHead(meta.label, formatDate(tx.date, user().date_format))}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div style="font-size:28px;font-weight:700" class="${amount.cls} tabular">${amount.text}</div>
      <div class="row-sub mt-8">${escapeHtml(tx.note || 'Tanpa catatan')}</div>
    </div>
    <div class="card">
      ${from ? `<div class="list-row"><div class="row-main"><div class="row-sub">Wallet ${tx.to_pocket_id ? 'sumber' : ''}</div><div class="row-title">${escapeHtml(from.name)}</div></div></div>` : ''}
      ${to ? `<div class="list-row"><div class="row-main"><div class="row-sub">Wallet tujuan</div><div class="row-title">${escapeHtml(to.name)}</div></div></div>` : ''}
      ${card ? `<div class="list-row"><div class="row-main"><div class="row-sub">Kartu</div><div class="row-title">${escapeHtml(card.name)}${card.last4 ? ` ···· ${escapeHtml(card.last4)}` : ''}</div></div></div>` : ''}
      ${installment ? `<div class="list-row clickable" data-open-installment="${installment.id}" role="button" tabindex="0"><div class="row-main"><div class="row-sub">Cicilan</div><div class="row-title">${escapeHtml(installment.name)}</div></div><span class="row-chevron">${icon('chevron-right')}</span></div>` : ''}
      <div class="list-row"><div class="row-main"><div class="row-sub">Jenis</div><div class="row-title">${escapeHtml(meta.label)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Dicatat</div><div class="row-title">${formatDate(tx.created_at, user().date_format)}</div></div></div>
    </div>
    <div class="form-actions">
      ${canEdit ? `<button class="btn btn-ghost" data-action="edit-transaction" data-id="${tx.id}">${icon('pencil')} Ubah</button>` : '<span></span>'}
      ${isInstallmentLedger
        ? `<span class="row-sub" style="align-self:center">Kelola dari detail cicilan.</span>`
        : `<button class="btn btn-danger" data-action="delete-transaction" data-id="${tx.id}">${icon('trash-2')} Hapus</button>`}
    </div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelector('[data-action="edit-transaction"]')?.addEventListener('click', () => editTransaction(tx));
      content.querySelector('[data-open-installment]')?.addEventListener('click', () => openInstallmentDetail(installment.id));
      content.querySelector('[data-action="delete-transaction"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Transaksi ini akan dihapus permanen beserta data terkait. Lanjutkan?', { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await deleteTransactionCascade(tx);
        await done('Transaksi dihapus.');
      });
    }
  });
}

function editTransaction(tx) {
  if (tx.type === 'income' || tx.type === 'expense') return openSimpleTransaction(tx.type, tx.id);
  if (tx.type === 'transfer') return openTransferForm(tx.id);
  if (tx.type === 'debt_disburse') {
    const debt = S().debts.find((d) => d.id === tx.ref_id);
    return debt ? openDebtForm(debt.id) : null;
  }
  if (tx.type === 'debt_payment') {
    const payment = S().debtPayments.find((p) => p.id === tx.ref_id);
    return payment ? openDebtPaymentForm(payment.debt_id, payment.id) : null;
  }
  if (tx.type === 'receivable_disburse') {
    const item = S().receivables.find((r) => r.id === tx.ref_id);
    return item ? openReceivableForm(item.id) : null;
  }
  if (tx.type === 'receivable_payment') {
    const payment = S().receivablePayments.find((p) => p.id === tx.ref_id);
    return payment ? openReceivablePaymentForm(payment.receivable_id, payment.id) : null;
  }
  if (tx.type === 'card_charge' || tx.type === 'card_refund') {
    return openCardChargeForm(tx.credit_card_id, tx.id, tx.type);
  }
  if (tx.type === 'card_payment') {
    return openCardPaymentForm(tx.credit_card_id, tx.id);
  }
  if (tx.type === 'card_installment_payment') {
    return openInstallmentPaymentForm(tx.ref_id, tx.id);
  }
  if (tx.type === 'adjustment_in' || tx.type === 'adjustment_out') {
    return openWalletAdjustmentForm(tx.pocket_id, tx.id);
  }
  return null;
}

async function deleteTransactionCascade(tx) {
  if (tx.type === 'card_installment_charge') {
    throw new Error('Transaksi belanja cicilan hanya bisa dihapus dari detail cicilan.');
  }
  const deletes = { transactions: [tx.id] };
  if (tx.type === 'transfer' && tx.ref_id) deletes.pocket_transfers = [tx.ref_id];
  if (tx.type === 'debt_payment' && tx.ref_id) deletes.debt_payments = [tx.ref_id];
  if (tx.type === 'debt_disburse' && tx.ref_id) deletes.debts = [tx.ref_id];
  if (tx.type === 'receivable_payment' && tx.ref_id) deletes.receivable_payments = [tx.ref_id];
  if (tx.type === 'receivable_disburse' && tx.ref_id) deletes.receivables = [tx.ref_id];
  if (tx.type === 'invest_buy' || tx.type === 'invest_sell' || tx.type === 'invest_price') {
    if (tx.ref_id) deletes.investment_transactions = [tx.ref_id];
  }
  await db.commit({ deletes, recalc: true });
}

export function openPocketDetail(pocketId) {
  const pocket = S().pockets.find((p) => p.id === pocketId);
  if (!pocket) return;
  const ledger = computePocketBalances(S().pockets, S().transactions);
  const balance = ledger.get(pocket.id) || 0n;
  const allocated = allocatedByWallet(S().goalAllocations).get(pocket.id) || 0n;
  const available = balance - allocated;
  const all = S().transactions
    .filter((t) => t.pocket_id === pocket.id || t.to_pocket_id === pocket.id)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  let page = 1;
  const html = `
    ${sheetHead(pocket.name, 'Detail wallet')}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">Saldo wallet</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(balance)}</div>
    </div>
    <div class="card">
      <div class="list-row"><div class="row-main"><div class="row-sub">Dana tersedia</div><div class="row-title tabular">${formatIDR(available)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Dialokasikan ke kantong</div><div class="row-title tabular">${formatIDR(allocated)}</div></div></div>
    </div>
    <div class="form-actions cols-3">
      <button class="btn btn-ghost" data-action="edit-pocket" data-id="${pocket.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-primary" data-action="transfer" data-id="${pocket.id}">${icon('arrow-left-right')} Transfer</button>
      <button class="btn btn-danger" data-action="delete-pocket" data-id="${pocket.id}">${icon('trash-2')} Hapus</button>
    </div>
    <button class="btn btn-outline btn-block" style="margin-top:10px" data-action="adjust-pocket" data-id="${pocket.id}">${icon('scale')} Sesuaikan saldo</button>
    ${sectionTitleHtml('Transaksi terbaru')}
    <div id="pocket-tx-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#pocket-tx-list');
        const pg = pageSlice(all, page, 10);
        page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((t) => transactionRow(t)).join('') : '<div class="empty"><p>Belum ada transaksi pada wallet ini.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'pocket-tx-page')}`;
        box.querySelectorAll('[data-tx-id]').forEach((row) => row.onclick = () => openTransactionDetail(row.dataset.txId));
        box.querySelectorAll('[data-action="pocket-tx-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
      content.querySelectorAll('[data-action="edit-pocket"]').forEach((b) => b.onclick = () => openPocketForm(pocket.id));
      content.querySelectorAll('[data-action="transfer"]').forEach((b) => b.onclick = () => openTransferForm());
      content.querySelector('[data-action="adjust-pocket"]')?.addEventListener('click', () => openWalletAdjustmentForm(pocket.id));
      content.querySelector('[data-action="delete-pocket"]').onclick = async () => {
        const used = S().transactions.some((t) => t.pocket_id === pocket.id || t.to_pocket_id === pocket.id);
        if (used) {
          toast('Wallet tidak bisa dihapus karena masih memiliki transaksi.', 'error');
          return;
        }
        const allocations = S().goalAllocations.filter((a) => a.wallet_id === pocket.id);
        if (allocations.length) {
          toast('Tarik dulu dana kantong dari wallet ini sebelum menghapus.', 'error');
          return;
        }
        const ok = await confirmDialog(`Hapus wallet "${pocket.name}"?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await db.commit({ deletes: { pockets: [pocket.id] }, recalc: true });
        await done('Wallet dihapus.');
      };
    }
  });
}

// Penyesuaian saldo wallet: mengubah saldo kas tanpa menyentuh pemasukan/pengeluaran.
// Tipe ledger `adjustment_in` / `adjustment_out` hanya dihitung di cashDelta.
export function openWalletAdjustmentForm(pocketId, txId = null) {
  const pocket = S().pockets.find((p) => p.id === pocketId);
  if (!pocket) return;
  const tx = txId ? S().transactions.find((t) => t.id === txId) : null;
  // Saat mengubah, hitung saldo tanpa transaksi ini agar delta tidak dihitung dua kali.
  const ledger = computePocketBalances(
    S().pockets, S().transactions.filter((t) => t.id !== tx?.id)
  );
  const balance = ledger.get(pocket.id) || 0n;
  const reserved = allocatedByWallet(S().goalAllocations).get(pocket.id) || 0n;
  const initialMode = tx ? (tx.type === 'adjustment_out' ? 'out' : 'in') : 'set';
  const html = `
    ${sheetHead(tx ? 'Ubah penyesuaian saldo' : 'Sesuaikan saldo', `${pocket.name} · ${tx ? 'saldo sebelum penyesuaian' : 'saldo saat ini'} ${formatIDR(balance)}`)}
    <form>
      ${field('Mode', `<select class="select" name="mode" id="adjust-mode">
        <option value="set" ${initialMode === 'set' ? 'selected' : ''}>Set saldo baru</option>
        <option value="in" ${initialMode === 'in' ? 'selected' : ''}>Tambah saldo</option>
        <option value="out" ${initialMode === 'out' ? 'selected' : ''}>Kurangi saldo</option>
      </select>`)}
      ${field('Nominal (Rp)', moneyInput(tx?.amount ?? ''), 'Mode "Set saldo baru": isi saldo akhir yang diinginkan.')}
      <div class="card card-pad" style="margin-bottom:14px">
        <div class="list-row" style="border:0;padding:0;min-height:0">
          <div class="row-main"><div class="row-sub">Penyesuaian</div></div>
          <div class="row-end"><div class="row-amount" id="adjust-delta">${formatIDR(0n)}</div></div>
        </div>
        <div class="list-row" style="border:0;padding:0;min-height:0;margin-top:8px">
          <div class="row-main"><div class="row-sub">Saldo setelah</div></div>
          <div class="row-end"><div class="row-amount" id="adjust-preview">${formatIDR(balance)}</div></div>
        </div>
        ${reserved > 0n ? `<div class="row-sub mt-8">Dana yang sudah dialokasikan ke kantong: ${formatIDR(reserved)}.</div>` : ''}
      </div>
      <div class="field-row">
        ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(tx?.date)}">`)}
        ${field('Catatan', `<input class="input" name="note" maxlength="80" placeholder="Opsional" value="${escapeHtml(tx?.note || '')}">`)}
      </div>
      <div class="row-sub">Penyesuaian hanya mengubah saldo wallet. Nilai ini tidak dihitung sebagai pemasukan atau pengeluaran.</div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      const form = content.querySelector('form');
      const modeInput = form.querySelector('select[name="mode"]');
      const amountInput = form.querySelector('input[name="amount"]');
      const deltaEl = content.querySelector('#adjust-delta');
      const previewEl = content.querySelector('#adjust-preview');
      const calc = () => {
        const amount = parseRupiah(amountInput.value);
        const mode = modeInput.value;
        const delta = mode === 'set' ? amount - balance : mode === 'out' ? -amount : amount;
        return { delta, next: balance + delta };
      };
      const updatePreview = () => {
        const { delta, next } = calc();
        deltaEl.textContent = `${delta > 0n ? '+' : ''}${formatIDR(delta)}`;
        deltaEl.classList.toggle('text-success', delta > 0n);
        deltaEl.classList.toggle('text-danger', delta < 0n);
        previewEl.textContent = formatIDR(next);
        previewEl.classList.toggle('text-danger', next < 0n);
      };
      amountInput.addEventListener('input', updatePreview);
      modeInput.addEventListener('change', updatePreview);
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const mode = data.get('mode') || 'set';
        if (mode !== 'set' && amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const delta = mode === 'set' ? amount - balance : mode === 'out' ? -amount : amount;
        if (delta === 0n) throw new Error('Saldo sudah sama, tidak ada yang perlu disesuaikan.');
        const next = balance + delta;
        if (next < reserved && !user().allow_negative) {
          throw new Error(`Saldo tidak boleh di bawah dana kantong (${formatIDR(reserved)}).`);
        }
        const candidate = {
          id: tx?.id || newId(), user_id: user().id,
          type: delta > 0n ? 'adjustment_in' : 'adjustment_out',
          amount: delta > 0n ? delta : -delta,
          category_id: null, pocket_id: pocket.id, to_pocket_id: null, credit_card_id: null,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          ref_id: null, created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, candidate, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { transactions: [candidate] }, recalc: true });
        await done(tx ? 'Penyesuaian saldo diperbarui.' : 'Saldo wallet disesuaikan.');
      });
    }
  });
}

export function openGoalDetail(goalId) {
  const goal = S().goals.find((g) => g.id === goalId);
  if (!goal) return;
  const balance = goalBalances(S().goals, S().goalAllocations).get(goal.id) || 0n;
  const target = BigInt(goal.target_amount || 0);
  const pct = goalPct(balance, target);
  const monthly = goalMonthlySuggestion(goal, balance);
  const allocations = S().goalAllocations
    .filter((a) => a.goal_id === goal.id)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  let page = 1;
  const walletName = (id) => S().pockets.find((p) => p.id === id)?.name || 'Wallet';
  const html = `
    ${sheetHead(goal.name, goal.note || 'Detail kantong')}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">Terkumpul</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(balance)}</div>
      <div class="progress"><span style="width:${pct}%;background:${escapeHtml(goal.color)}"></span></div>
      <div class="progress-label"><span>${pct}%</span><span class="tabular">${formatIDR(target)}</span></div>
    </div>
    <div class="card">
      <div class="list-row"><div class="row-main"><div class="row-sub">Sisa target</div><div class="row-title tabular">${formatIDR(target > balance ? target - balance : 0n)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Target tanggal</div><div class="row-title">${goal.target_date ? formatDate(goal.target_date, user().date_format) : 'Tanpa tenggat'}</div></div></div>
      ${monthly > 0n ? `<div class="list-row"><div class="row-main"><div class="row-sub">Saran setoran per bulan</div><div class="row-title tabular">${formatIDR(monthly)}</div></div></div>` : ''}
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" data-action="allocate-goal" data-id="${goal.id}">${icon('plus')} Isi kantong</button>
      <button class="btn btn-outline" data-action="withdraw-goal" data-id="${goal.id}">${icon('arrow-up-right')} Tarik dana</button>
      <button class="btn btn-ghost" data-action="edit-goal" data-id="${goal.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-danger" data-action="delete-goal" data-id="${goal.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Riwayat kantong')}
    <div id="goal-alloc-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#goal-alloc-list');
        const pg = pageSlice(allocations, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((a) => `
      <div class="list-row">
        ${iconBox(a.direction === 'withdraw' ? 'arrow-up-right' : 'arrow-down-left', a.direction === 'withdraw' ? 'warning' : 'success')}
        <div class="row-main">
          <div class="row-title">${a.direction === 'withdraw' ? 'Tarik' : 'Isi'} · ${formatIDR(a.amount)}</div>
          <div class="row-sub">${escapeHtml(walletName(a.wallet_id))} · ${formatDate(a.date, user().date_format)}${a.note ? ` · ${escapeHtml(a.note)}` : ''}</div>
        </div>
        <button class="icon-btn plain" data-edit-allocation="${a.id}" aria-label="Ubah catatan kantong">${icon('pencil')}</button>
      </div>`).join('') : '<div class="empty"><p>Belum ada dana yang diisi ke kantong ini.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'goal-alloc-page')}`;
        box.querySelectorAll('[data-edit-allocation]').forEach((b) => {
          b.onclick = () => {
            const allocation = S().goalAllocations.find((a) => a.id === b.dataset.editAllocation);
            if (allocation) {
              openGoalAllocationForm(goal.id, allocation.direction === 'withdraw' ? 'withdraw' : 'deposit', allocation.id);
            }
          };
        });
        box.querySelectorAll('[data-action="goal-alloc-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="allocate-goal"]').onclick = () => openGoalAllocationForm(goal.id, 'deposit');
      content.querySelector('[data-action="withdraw-goal"]').onclick = () => openGoalAllocationForm(goal.id, 'withdraw');
      content.querySelector('[data-action="edit-goal"]').onclick = () => openGoalForm(goal.id);
      content.querySelector('[data-action="delete-goal"]').onclick = async () => {
        const linked = S().goalAllocations.filter((a) => a.goal_id === goal.id);
        const message = linked.length
          ? `Hapus kantong "${goal.name}"? Dana yang sudah diisi akan kembali menjadi dana tersedia di wallet.`
          : `Hapus kantong "${goal.name}"?`;
        const ok = await confirmDialog(message, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await db.commit({
          deletes: { savings_goals: [goal.id], goal_allocations: linked.map((a) => a.id) },
          recalc: false
        });
        await done('Kantong dihapus.');
      };
    }
  });
}

function sectionTitleHtml(title) {
  return `<div class="section-head"><h2 class="section-title">${escapeHtml(title)}</h2></div>`;
}

export function transactionRow(tx, { showBalance = false } = {}) {
  const meta = TX_TYPES[tx.type] || { label: tx.type, icon: 'receipt', tone: '' };
  const card = S().creditCards.find((c) => c.id === tx.credit_card_id);
  const amount = signedAmount(tx);
  return `
    <div class="list-row clickable" data-tx-id="${tx.id}" role="button" tabindex="0">
      ${iconBox(meta.icon, meta.tone)}
      <div class="row-main">
        <div class="row-title">${escapeHtml(tx.note || meta.label)}</div>
        <div class="row-sub">${escapeHtml(meta.label)}${card ? ` · ${escapeHtml(card.name)}` : ''} · ${dayLabel(tx.date)}</div>
      </div>
      <div class="row-end"><div class="row-amount ${amount.cls}">${amount.text}</div>
      ${showBalance ? '<div class="row-sub">Saldo</div>' : ''}</div>
      <span class="row-chevron">${icon('chevron-right')}</span>
    </div>`;
}

export function openDebtDetail(debtId) {
  const debt = S().debts.find((d) => d.id === debtId);
  if (!debt) return;
  const payments = S().debtPayments.filter((p) => p.debt_id === debt.id).sort((a, b) => b.date.localeCompare(a.date));
  let page = 1;
  const remaining = debtRemaining(debt, payments);
  const paid = BigInt(debt.principal) - remaining;
  const pct = Math.round((Number(paid) / Number(debt.principal)) * 100);
  const html = `
    ${sheetHead(debt.lender_name, `Detail utang · ${remaining === 0n ? 'Lunas' : 'Berjalan'}`)}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">Sisa utang</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(remaining)}</div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="progress-label"><span>${pct}% terbayar</span><span>${formatIDR(paid)} / ${formatIDR(debt.principal)}</span></div>
    </div>
    <div class="form-actions cols-3">
      <button class="btn btn-primary" data-action="pay-debt" data-id="${debt.id}">${icon('plus')} Bayar</button>
      <button class="btn btn-ghost" data-action="edit-debt" data-id="${debt.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-danger" data-action="delete-debt" data-id="${debt.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Riwayat pembayaran')}
    <div id="debt-pay-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#debt-pay-list');
        const pg = pageSlice(payments, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((p) => `
      <div class="list-row">${iconBox('circle-check-big', 'warning')}
        <div class="row-main"><div class="row-title">${formatIDR(p.amount)}</div><div class="row-sub">${formatDate(p.date, user().date_format)}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div></div>
        <button class="icon-btn plain" data-edit-payment="${p.id}" aria-label="Ubah pembayaran">${icon('pencil')}</button>
      </div>`).join('') : '<div class="empty"><p>Belum ada pembayaran.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'debt-pay-page')}`;
        box.querySelectorAll('[data-edit-payment]').forEach((b) => b.onclick = () => openDebtPaymentForm(debt.id, b.dataset.editPayment));
        box.querySelectorAll('[data-action="debt-pay-page"]').forEach((btn)=>{btn.onclick=()=>{page=Number(btn.dataset.page);renderList();};});
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="pay-debt"]').onclick = () => openDebtPaymentForm(debt.id);
      content.querySelector('[data-action="edit-debt"]').onclick = () => openDebtForm(debt.id);
      content.querySelector('[data-action="delete-debt"]').onclick = async () => {
        const ok = await confirmDialog(`Hapus utang kepada "${debt.lender_name}" beserta seluruh cicilannya?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        const txIds = S().transactions.filter((t) => t.ref_id === debt.id || payments.some((p) => p.id === t.ref_id)).map((t) => t.id);
        await db.commit({
          deletes: {
            debts: [debt.id], debt_payments: payments.map((p) => p.id), transactions: txIds
          }, recalc: true
        });
        await done('Utang dihapus.');
      };
    }
  });
}

export function openReceivableDetail(receivableId) {
  const item = S().receivables.find((r) => r.id === receivableId);
  if (!item) return;
  const payments = S().receivablePayments.filter((p) => p.receivable_id === item.id).sort((a, b) => b.date.localeCompare(a.date));
  let page = 1;
  const remaining = receivableRemaining(item, payments);
  const paid = BigInt(item.principal) - remaining;
  const pct = Math.round((Number(paid) / Number(item.principal)) * 100);
  const html = `
    ${sheetHead(item.borrower_name, `Detail piutang · ${remaining === 0n ? 'Lunas' : 'Berjalan'}`)}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">Sisa piutang</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(remaining)}</div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="progress-label"><span>${pct}% diterima</span><span>${formatIDR(paid)} / ${formatIDR(item.principal)}</span></div>
    </div>
    <div class="form-actions cols-3">
      <button class="btn btn-primary" data-action="pay-receivable" data-id="${item.id}">${icon('plus')} Terima</button>
      <button class="btn btn-ghost" data-action="edit-receivable" data-id="${item.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-danger" data-action="delete-receivable" data-id="${item.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Riwayat pembayaran')}
    <div id="recv-pay-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#recv-pay-list');
        const pg = pageSlice(payments, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((p) => `
      <div class="list-row">${iconBox('circle-check-big', 'violet')}
        <div class="row-main"><div class="row-title">${formatIDR(p.amount)}</div><div class="row-sub">${formatDate(p.date, user().date_format)}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div></div>
        <button class="icon-btn plain" data-edit-payment="${p.id}" aria-label="Ubah pembayaran">${icon('pencil')}</button>
      </div>`).join('') : '<div class="empty"><p>Belum ada pembayaran diterima.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'recv-pay-page')}`;
        box.querySelectorAll('[data-edit-payment]').forEach((b) => b.onclick = () => openReceivablePaymentForm(item.id, b.dataset.editPayment));
        box.querySelectorAll('[data-action="recv-pay-page"]').forEach((btn)=>{btn.onclick=()=>{page=Number(btn.dataset.page);renderList();};});
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="pay-receivable"]').onclick = () => openReceivablePaymentForm(item.id);
      content.querySelector('[data-action="edit-receivable"]').onclick = () => openReceivableForm(item.id);
      content.querySelector('[data-action="delete-receivable"]').onclick = async () => {
        const ok = await confirmDialog(`Hapus piutang dari "${item.borrower_name}" beserta seluruh pembayarannya?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        const txIds = S().transactions.filter((t) => t.ref_id === item.id || payments.some((p) => p.id === t.ref_id)).map((t) => t.id);
        await db.commit({
          deletes: {
            receivables: [item.id], receivable_payments: payments.map((p) => p.id), transactions: txIds
          }, recalc: true
        });
        await done('Piutang dihapus.');
      };
    }
  });
}

export function openCardForm(cardId = null) {
  const card = cardId ? S().creditCards.find((c) => c.id === cardId) : null;
  const html = `
    ${sheetHead(card ? 'Ubah kartu kredit' : 'Tambah kartu kredit', 'Kartu kredit adalah kewajiban, bukan saldo kas.')}
    <form>
      ${field('Nama kartu', `<input class="input" name="name" maxlength="40" required value="${escapeHtml(card?.name || '')}" placeholder="Contoh: BCA Mastercard">`)}
      <div class="field-row">
        ${field('Penerbit', `<input class="input" name="issuer" maxlength="30" value="${escapeHtml(card?.issuer || '')}" placeholder="BCA">`)}
        ${field('4 digit terakhir', `<input class="input" name="last4" inputmode="numeric" maxlength="4" value="${escapeHtml(card?.last4 || '')}" placeholder="4242">`)}
      </div>
      ${field('Limit kartu (Rp)', moneyInput(card?.limit_amount || ''))}
      <div class="field-row">
        ${field('Tanggal cetak tagihan', `<input class="input" name="statement_day" type="number" min="1" max="28" value="${card?.statement_day || ''}" placeholder="1-28">`)}
        ${field('Tanggal jatuh tempo', `<input class="input" name="due_day" type="number" min="1" max="28" value="${card?.due_day || ''}" placeholder="1-28">`)}
      </div>
      <div class="field"><label>Warna</label>
        <div class="type-picker">${CARD_COLORS.map((c) => `
          <button type="button" class="type-option color-option ${c === (card?.color || CARD_COLORS[0]) ? 'active' : ''}" data-color="${c}" style="height:44px">
            <span style="width:22px;height:22px;border-radius:8px;background:${c};display:block"></span>
          </button>`).join('')}</div>
      </div>
      ${field('Ikon', `<select class="select" name="icon">${CARD_ICONS.map((ic) => `<option value="${ic}" ${ic === (card?.icon || 'credit-card') ? 'selected' : ''}>${ic.replace(/-/g, ' ')}</option>`).join('')}</select>`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      let color = card?.color || CARD_COLORS[0];
      content.querySelectorAll('.color-option').forEach((btn) => {
        btn.onclick = () => {
          color = btn.dataset.color;
          content.querySelectorAll('.color-option').forEach((b) => b.classList.toggle('active', b === btn));
        };
      });
      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        const issuer = (data.get('issuer') || '').trim();
        const last4 = (data.get('last4') || '').replace(/\D/g, '');
        const limit = parseRupiah(data.get('amount'));
        const statementDay = Number(data.get('statement_day') || 0);
        const dueDay = Number(data.get('due_day') || 0);
        if (!name) throw new Error('Nama kartu wajib diisi.');
        if (name.length > 40) throw new Error('Nama kartu terlalu panjang.');
        if (last4 && last4.length !== 4) throw new Error('4 digit terakhir harus tepat 4 angka.');
        if (limit <= 0n) throw new Error('Limit kartu harus lebih dari 0.');
        if (statementDay && (statementDay < 1 || statementDay > 28)) throw new Error('Tanggal cetak tagihan harus 1-28.');
        if (dueDay && (dueDay < 1 || dueDay > 28)) throw new Error('Tanggal jatuh tempo harus 1-28.');
        const duplicate = S().creditCards.find((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== card?.id);
        if (duplicate) throw new Error('Nama kartu sudah digunakan.');
        const bill = card ? (cardBalances(S().creditCards, S().transactions).get(card.id) || 0n) : 0n;
        const installmentPrincipal = card
          ? (installmentSummaryState().byCard.get(card.id)?.remainingPrincipal || 0n)
          : 0n;
        const used = (bill > 0n ? bill : 0n) + installmentPrincipal;
        if (limit < used) {
          throw new Error(`Limit tidak boleh lebih kecil dari tagihan dan sisa pokok cicilan (${formatIDR(used)}).`);
        }
        const row = {
          id: card?.id || newId(), user_id: user().id, name, issuer, last4,
          limit_amount: limit, statement_day: statementDay || null, due_day: dueDay || null,
          color, icon: data.get('icon') || 'credit-card',
          created_at: card?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { credit_cards: [row] } });
        await done(card ? 'Kartu diperbarui.' : 'Kartu ditambahkan.');
      });
    }
  });
}

export function openCardChargeForm(cardId, txId = null, type = 'card_charge') {
  const tx = txId ? S().transactions.find((t) => t.id === txId) : null;
  const isRefund = type === 'card_refund';
  const selectedCard = tx?.credit_card_id || cardId || S().creditCards[0]?.id || '';
  if (!S().creditCards.length) {
    toast('Tambahkan kartu kredit terlebih dahulu.', 'error');
    return;
  }
  const canScan = !tx && !isRefund;
  const html = `
    ${sheetHead(
      isRefund ? 'Catat refund kartu' : 'Catat belanja kartu',
      isRefund ? 'Refund mengurangi tagihan kartu tanpa menambah kas.' : 'Belanja kartu menambah tagihan, bukan mengurangi kas.'
    )}
    ${canScan ? receiptScanMarkup() : ''}
    <form>
      ${field('Kartu', cardOptions(selectedCard))}
      ${field('Nominal (Rp)', moneyInput(tx?.amount || ''))}
      <div class="field">
        <label>Jenis</label>
        <div class="segmented">
          <button type="button" class="card-kind ${isRefund ? '' : 'active'}" data-kind="card_charge">Belanja</button>
          <button type="button" class="card-kind ${isRefund ? 'active' : ''}" data-kind="card_refund">Refund</button>
        </div>
      </div>
      ${isRefund ? '' : field('Kategori', categoryOptions('expense', tx?.category_id || 'shopping'))}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(tx?.date)}" required>`)}
      ${field('Keterangan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(tx?.note || '')}" placeholder="Opsional">`)}
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      if (canScan) mountReceiptScan(content, { onResult: (receipt) => applyReceipt(content.querySelector('form'), receipt) });
      let selectedType = type;
      const titleEl = content.querySelector('.sheet-head h2');
      const descEl = content.querySelector('.sheet-head p');
      content.querySelectorAll('.card-kind').forEach((btn) => {
        btn.onclick = () => {
          selectedType = btn.dataset.kind;
          content.querySelectorAll('.card-kind').forEach((b) => b.classList.toggle('active', b === btn));
          const scanButton = content.querySelector('[data-scan-receipt]');
          if (scanButton) scanButton.style.display = selectedType === 'card_refund' ? 'none' : '';
          if (titleEl) titleEl.textContent = selectedType === 'card_refund' ? 'Catat refund kartu' : 'Catat belanja kartu';
          if (descEl) {
            descEl.textContent = selectedType === 'card_refund'
              ? 'Refund mengurangi tagihan kartu tanpa menambah kas.'
              : 'Belanja kartu menambah tagihan, bukan mengurangi kas.';
          }
        };
      });
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const cardIdValue = data.get('credit_card_id');
        const dateRaw = data.get('date');
        const card = S().creditCards.find((c) => c.id === cardIdValue);
        if (!card) throw new Error('Pilih kartu terlebih dahulu.');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const existingBill = tx
          ? (cardBalances(S().creditCards, S().transactions.filter((t) => t.id !== tx.id)).get(card.id) || 0n)
          : (cardBalances(S().creditCards, S().transactions).get(card.id) || 0n);
        if (selectedType === 'card_refund' && amount > existingBill) {
          throw new Error(`Refund melebihi tagihan berjalan (${formatIDR(existingBill)}).`);
        }
        if (selectedType === 'card_charge') {
          const installmentPrincipal = installmentSummaryState().byCard.get(card.id)?.remainingPrincipal || 0n;
          const available = cardAvailableLimit(card, existingBill, installmentPrincipal);
          if (amount > available) {
            throw new Error(`Melebihi limit kartu. Sisa limit ${formatIDR(available)}.`);
          }
        }
        const row = {
          id: tx?.id || newId(), user_id: user().id, type: selectedType, amount,
          category_id: selectedType === 'card_charge' ? (data.get('category_id') || 'shopping') : null,
          pocket_id: null, to_pocket_id: null, credit_card_id: card.id,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(), ref_id: null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { transactions: [row] } });
        await done(selectedType === 'card_refund' ? 'Refund kartu dicatat.' : 'Belanja kartu dicatat.');
      });
    }
  });
}

export function openCardPaymentForm(cardId, txId = null) {
  const tx = txId ? S().transactions.find((t) => t.id === txId) : null;
  const card = S().creditCards.find((c) => c.id === (tx?.credit_card_id || cardId));
  if (!card) return;
  const summary = cardStatementSummary(card, S().transactions.filter((t) => t.id !== tx?.id), {
    installments: S().cardInstallments, entries: S().cardInstallmentEntries
  });
  const bill = summary.regular + summary.due;
  if (bill <= 0n && !tx) {
    toast('Belum ada tagihan kartu yang perlu dibayar.', 'error');
    return;
  }
  const dueText = summary.cycle
    ? `Tercetak ${formatIDR(summary.remainingPrinted)} · JT ${formatDate(summary.cycle.dueDate)}.`
    : '';
  const html = `
    ${sheetHead('Bayar tagihan kartu', `Tagihan berjalan ${escapeHtml(card.name)} ${formatIDR(bill)}. ${dueText}`)}
    <form>
      ${field('Nominal (Rp)', moneyInput(tx ? tx.amount : bill))}
      ${field('Dari wallet', pocketOptions(tx?.pocket_id || S().pockets[0]?.id))}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(tx?.date)}" required>`)}
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(tx?.note || '')}" placeholder="Opsional">`)}
      <div class="row-sub">Kas wallet berkurang saat pembayaran dicatat. Tagihan kartu ikut turun. Pembayaran cicilan dilakukan lewat detail cicilan.</div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Bayar</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (!pocketId) throw new Error('Pilih wallet sumber.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        if (amount > bill) throw new Error(`Nominal melebihi total tagihan (${formatIDR(bill)}).`);
        const row = {
          id: tx?.id || newId(), user_id: user().id, type: 'card_payment', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, credit_card_id: card.id,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(), ref_id: null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, row, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { transactions: [row] }, recalc: true });
        await done('Pembayaran kartu dicatat.');
      });
    }
  });
}

export function openInstallmentList(cardId) {
  const card = S().creditCards.find((c) => c.id === cardId);
  if (!card) return;
  const summary = installmentSummaryState();
  const rollup = summary.byCard.get(card.id) || { due: 0n, remaining: 0n, remainingPrincipal: 0n, activeCount: 0 };
  const cardSummary = cardStatementSummary(card, S().transactions, {
    installments: S().cardInstallments, entries: S().cardInstallmentEntries
  });
  const items = S().cardInstallments
    .filter((item) => item.credit_card_id === card.id)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const rows = items.map((item) => {
    const state = summary.byInstallment.get(item.id);
    const pct = state && state.totalAmount > 0n
      ? Math.min(100, Number((state.paidAmount * 100n) / state.totalAmount))
      : 0;
    const status = item.status === 'cancelled' ? 'Dihentikan' : state?.completed ? 'Lunas' : 'Berjalan';
    return `<div class="list-row clickable" data-installment-id="${item.id}" role="button" tabindex="0">
      ${iconBox('calendar-clock', item.status === 'cancelled' ? 'danger' : state?.completed ? 'success' : 'primary')}
      <div class="row-main">
        <div class="row-title">${escapeHtml(item.name)}</div>
        <div class="row-sub">${formatIDR(item.monthly_amount)}/bulan · ${state?.paidCount || 0}/${item.tenor} · ${status}</div>
        <div class="progress" style="margin-top:6px"><span style="width:${pct}%"></span></div>
        <div class="progress-label"><span>${formatIDR(state?.remainingAmount || 0n)} tersisa</span><span>${formatIDR(state?.totalAmount || 0n)}</span></div>
      </div>
      <span class="row-chevron">${icon('chevron-right')}</span>
    </div>`;
  }).join('');
  const html = `
    ${sheetHead('Cicilan kartu', `${card.name} · sisa ${formatIDR(rollup.remaining)}`)}
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('calendar-clock')} Cicilan aktif</div><div class="stat-value">${rollup.activeCount}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('receipt')} Jatuh tempo</div><div class="stat-value">${formatIDR(rollup.due)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('wallet-cards')} Sisa cicilan</div><div class="stat-value">${formatIDR(rollup.remaining)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('circle-check-big')} Limit tersedia</div><div class="stat-value">${formatIDR(cardAvailableLimit(card, cardSummary.regularPositive, rollup.remainingPrincipal))}</div></div>
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" data-action="new-installment" data-id="${card.id}">${icon('plus')} Cicilan baru</button>
      <button class="btn btn-ghost" data-action="close-sheet">Tutup</button>
    </div>
    <div class="card card-pad" style="margin-top:12px">
      <div class="row-sub">Pilih transaksi kartu yang sudah ada di form cicilan untuk mengubahnya menjadi cicilan tanpa menghitung tagihan dua kali.</div>
    </div>
    ${sectionTitleHtml('Daftar cicilan')}
    <div class="card">${rows || '<div class="empty"><p>Belum ada cicilan pada kartu ini.</p></div>'}</div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelector('[data-action="new-installment"]').onclick = () => openInstallmentForm(card.id);
      content.querySelectorAll('[data-installment-id]').forEach((row) => {
        row.onclick = () => openInstallmentDetail(row.dataset.installmentId);
      });
    }
  });
}

export function openInstallmentForm(cardId, installmentId = null, sourceTxId = null) {
  const card = S().creditCards.find((c) => c.id === (cardId || S().creditCards[0]?.id));
  if (!card) {
    toast('Tambahkan kartu kredit terlebih dahulu.', 'error');
    return;
  }
  const existing = installmentId ? S().cardInstallments.find((item) => item.id === installmentId) : null;
  if (existing && hasInstallmentPayments(existing.id)) {
    toast('Cicilan yang sudah memiliki pembayaran tidak bisa diubah.', 'error');
    return;
  }
  if (existing?.status === 'cancelled') {
    toast('Cicilan yang sudah dihentikan tidak bisa diubah.', 'error');
    return;
  }

  const sourceTxs = S().transactions
    .filter((tx) => tx.type === 'card_charge' && tx.credit_card_id === card.id)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  const initialSourceId = sourceTxId || '';
  const initialSource = sourceTxs.find((tx) => tx.id === initialSourceId) || null;
  const initialPrincipal = existing?.principal_amount ?? initialSource?.amount ?? '';
  const initialTenor = existing?.tenor ?? 12;
  const initialMonthly = existing?.monthly_amount ?? '';
  const initialFeeRateBps = existing
    ? (existing.fee_rate_bps !== undefined && existing.fee_rate_bps !== null
      ? BigInt(existing.fee_rate_bps)
      : computeFeeRateBps(existing.principal_amount || 0n, existing.fee_amount || 0n))
    : 0n;
  const initialStart = dateValue(existing?.start_date || initialSource?.date);
  const initialName = existing?.name || '';
  const lockedPrincipal = !!existing?.converted || !!initialSource;

  const sourceField = existing ? '' : field('Sumber', `<select class="select" name="source_tx_id" id="source_tx_id">
    <option value="">Belanja baru (tanpa transaksi lama)</option>
    ${sourceTxs.map((tx) => `<option value="${tx.id}" ${tx.id === initialSourceId ? 'selected' : ''}>${formatIDR(tx.amount)} · ${escapeHtml(tx.note || formatDate(tx.date, user().date_format))}</option>`).join('')}
  </select>`);

  const html = `
    ${sheetHead(existing ? 'Ubah cicilan' : 'Cicilan baru', `${card.name} · angsuran masuk tagihan bulanan`)}
    <form>
      ${field('Nama cicilan', `<input class="input" name="name" maxlength="60" required value="${escapeHtml(initialName)}" placeholder="Contoh: iPhone 15">`)}
      ${sourceField}
      ${field('Total belanja (Rp)', `<input class="input input-money" name="principal_amount" id="principal_amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${initialPrincipal ? formatIDR(initialPrincipal) : ''}" ${lockedPrincipal ? 'disabled' : ''}>`, lockedPrincipal ? 'Mengikuti transaksi kartu yang sudah ada.' : '')}
      <div class="field-row">
        ${field('Tenor (bulan)', `<input class="input" type="number" name="tenor" id="tenor" min="1" max="120" value="${initialTenor}" required>`)}
        ${field('Tanggal mulai', `<input class="input" type="date" name="start_date" id="start_date" value="${initialStart}" required>`)}
      </div>
      <div class="field-row">
        ${field('Bunga/admin (%)', `<input class="input" type="text" name="fee_rate" id="fee_rate" inputmode="decimal" autocomplete="off" placeholder="0" value="${initialFeeRateBps ? formatPercentBps(initialFeeRateBps) : ''}">`, '% dari total belanja. Boleh desimal, mis. 2,5. Maksimal 100%. Kosongkan bila tanpa bunga.')}
        ${field('Angsuran per bulan (Rp)', `<input class="input input-money" name="monthly_amount" id="monthly_amount" inputmode="numeric" autocomplete="off" placeholder="0" value="${initialMonthly ? formatIDR(initialMonthly) : ''}">`, 'Otomatis dihitung dari total + bunga, bisa diedit manual.')}
      </div>
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(existing?.note || '')}" placeholder="Opsional">`)}
      <div class="card card-pad" data-preview></div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;

  openSheet(html, {
    onMount(content) {
      const sourceSelect = content.querySelector('#source_tx_id');
      const principalInput = content.querySelector('#principal_amount');
      const tenorInput = content.querySelector('#tenor');
      const feeRateInput = content.querySelector('#fee_rate');
      const monthlyInput = content.querySelector('#monthly_amount');
      const startInput = content.querySelector('#start_date');
      const nameInput = content.querySelector('input[name="name"]');
      const preview = content.querySelector('[data-preview]');

      const previewHtml = () => {
        const principal = sourceSelect?.value
          ? BigInt(S().transactions.find((tx) => tx.id === sourceSelect.value)?.amount || 0)
          : parseRupiah(principalInput.value);
        const tenor = Number(tenorInput.value || 0);
        const monthly = parseRupiah(monthlyInput.value);
        if (principal <= 0n || !tenor || monthly <= 0n) {
          preview.innerHTML = '<div class="row-sub">Isi total belanja, tenor, dan angsuran untuk melihat jadwal.</div>';
          return;
        }
        try {
          const bps = parsePercentBps(feeRateInput.value) ?? 0n;
          const fee = feeFromRateBps(principal, bps);
          const schedule = buildInstallmentSchedule({
            principal, tenor, monthly, startDate: isoFromDate(startInput.value), fee,
            statementDay: card.statement_day, dueDay: card.due_day
          });
          const first = schedule.entries[0];
          const last = schedule.entries[schedule.entries.length - 1];
          preview.innerHTML = `
            <div class="list-row"><div class="row-main"><div class="row-sub">Total pembayaran</div><div class="row-title tabular">${formatIDR(schedule.total)}</div></div></div>
            <div class="list-row"><div class="row-main"><div class="row-sub">Bunga/admin</div><div class="row-title tabular">${formatIDR(schedule.fee)}</div></div></div>
            <div class="list-row"><div class="row-main"><div class="row-sub">Angsuran pertama</div><div class="row-title tabular">${formatIDR(first.amount)} · ${formatDate(first.due_date, user().date_format)}</div></div></div>
            <div class="list-row"><div class="row-main"><div class="row-sub">Angsuran terakhir</div><div class="row-title tabular">${formatIDR(last.amount)} · ${formatDate(last.due_date, user().date_format)}</div></div></div>`;
        } catch (err) {
          preview.innerHTML = `<div class="row-sub">${escapeHtml(err.message)}</div>`;
        }
      };

      let monthlyManual = !!existing?.monthly_amount;
      const recalcMonthly = () => {
        const principal = sourceSelect?.value
          ? BigInt(S().transactions.find((tx) => tx.id === sourceSelect.value)?.amount || 0)
          : parseRupiah(principalInput.value);
        const tenor = Number(tenorInput.value || 0);
        const bps = parsePercentBps(feeRateInput.value) ?? 0n;
        const fee = feeFromRateBps(principal, bps);
        if (principal > 0n && tenor > 0 && !monthlyManual) {
          const total = principal + fee;
          monthlyInput.value = formatIDR(tenor === 1 ? total : total / BigInt(tenor));
        }
        previewHtml();
      };

      sourceSelect?.addEventListener('change', () => {
        const tx = S().transactions.find((item) => item.id === sourceSelect.value);
        if (tx) {
          principalInput.value = formatIDR(tx.amount);
          principalInput.disabled = true;
          startInput.value = dateValue(tx.date);
          if (!nameInput.value) nameInput.value = tx.note || 'Cicilan kartu';
        } else {
          principalInput.disabled = false;
        }
        recalcMonthly();
      });

      principalInput.addEventListener('input', recalcMonthly);
      tenorInput.addEventListener('input', recalcMonthly);
      feeRateInput.addEventListener('input', recalcMonthly);
      monthlyInput.addEventListener('input', () => { monthlyManual = true; previewHtml(); });
      startInput.addEventListener('change', previewHtml);

      if (initialSource) {
        principalInput.disabled = true;
        if (!initialName) nameInput.value = initialSource.note || 'Cicilan kartu';
      }
      if (!existing && !initialMonthly) recalcMonthly();
      else previewHtml();

      bindForm(content, async (data) => {
        const name = (data.get('name') || '').trim();
        const tenor = Number(data.get('tenor') || 0);
        const startRaw = data.get('start_date');
        if (!name) throw new Error('Nama cicilan wajib diisi.');
        if (!Number.isInteger(tenor) || tenor < 1 || tenor > 120) throw new Error('Tenor harus 1-120 bulan.');
        if (!startRaw) throw new Error('Tanggal mulai wajib diisi.');

        let sourceTx = existing
          ? S().transactions.find((tx) => tx.id === existing.source_transaction_id) || null
          : null;
        if (!existing) {
          const sourceId = data.get('source_tx_id');
          if (sourceId) {
            sourceTx = S().transactions.find((tx) => tx.id === sourceId) || null;
            if (!sourceTx || sourceTx.type !== 'card_charge' || sourceTx.credit_card_id !== card.id) {
              throw new Error('Transaksi sumber tidak valid.');
            }
          }
        }

        const principal = sourceTx?.type === 'card_charge'
          ? BigInt(sourceTx.amount)
          : existing
            ? (existing.converted ? BigInt(existing.principal_amount) : parseRupiah(data.get('principal_amount')))
            : parseRupiah(data.get('principal_amount'));
        if (principal <= 0n) throw new Error('Total belanja harus lebih dari 0.');
        const monthly = parseRupiah(data.get('monthly_amount'));
        const feeRateBps = parsePercentBps(data.get('fee_rate'));
        if (feeRateBps === null) throw new Error('Bunga/admin (%) tidak valid. Maksimal 100%.');
        const fee = feeFromRateBps(principal, feeRateBps);
        const schedule = buildInstallmentSchedule({
          principal, tenor, monthly, startDate: isoFromDate(startRaw), fee,
          statementDay: card.statement_day, dueDay: card.due_day
        });

        const bill = cardBalances(S().creditCards, S().transactions).get(card.id) || 0n;
        const regularAfter = sourceTx?.type === 'card_charge'
          ? bill - BigInt(sourceTx.amount)
          : bill;
        if (regularAfter < 0n) {
          throw new Error('Belanja ini sudah sebagian dibayar atau di-refund sehingga tidak bisa dijadikan cicilan.');
        }
        const summary = installmentSummaryState();
        const cardRollup = summary.byCard.get(card.id);
        let existingPrincipal = cardRollup?.remainingPrincipal || 0n;
        if (existing) {
          existingPrincipal -= summary.byInstallment.get(existing.id)?.remainingPrincipal || 0n;
        }
        const usedBefore = (regularAfter > 0n ? regularAfter : 0n) + existingPrincipal;
        const limit = BigInt(card.limit_amount || 0);
        if (usedBefore + principal > limit) {
          const available = limit - usedBefore > 0n ? limit - usedBefore : 0n;
          throw new Error(`Melebihi limit kartu. Limit tersedia ${formatIDR(available)}.`);
        }

        const installmentId = existing?.id || newId();
        const linkedTxId = sourceTx?.id || newId();
        const linkedTx = {
          id: linkedTxId,
          user_id: user().id,
          type: 'card_installment_charge',
          amount: principal,
          category_id: sourceTx?.category_id ?? null,
          pocket_id: null,
          to_pocket_id: null,
          credit_card_id: card.id,
          date: sourceTx?.date || isoFromDate(startRaw),
          note: sourceTx?.type === 'card_charge' && sourceTx.note ? sourceTx.note : `Cicilan ${name}`,
          ref_id: installmentId,
          created_at: sourceTx?.created_at || nowISO(),
          updated_at: nowISO()
        };
        const installmentRow = {
          id: installmentId,
          user_id: user().id,
          credit_card_id: card.id,
          name,
          principal_amount: principal,
          tenor,
          monthly_amount: monthly,
          total_amount: schedule.total,
          fee_amount: schedule.fee,
          fee_rate_bps: Number(feeRateBps),
          start_date: isoFromDate(startRaw),
          status: existing?.status || 'active',
          source_transaction_id: linkedTx.id,
          converted: existing ? !!existing.converted : !!sourceTx,
          note: (data.get('note') || '').trim(),
          created_at: existing?.created_at || nowISO(),
          updated_at: nowISO()
        };
        const entryRows = schedule.entries.map((entry) => ({
          id: newId(),
          user_id: user().id,
          installment_id: installmentId,
          sequence: entry.sequence,
          due_date: entry.due_date,
          amount: entry.amount,
          principal_amount: entry.principal_amount,
          created_at: nowISO(),
          updated_at: nowISO()
        }));
        const deletes = existing
          ? { card_installment_entries: installmentEntriesFor(existing.id).map((entry) => entry.id) }
          : {};
        await db.commit({
          puts: {
            transactions: [linkedTx],
            card_installments: [installmentRow],
            card_installment_entries: entryRows
          },
          deletes
        });
        await done(existing ? 'Cicilan diperbarui.' : 'Cicilan dibuat.');
      });
    }
  });
}

export function openInstallmentDetail(installmentId) {
  const installment = S().cardInstallments.find((item) => item.id === installmentId);
  if (!installment) return;
  const card = S().creditCards.find((c) => c.id === installment.credit_card_id);
  const summary = installmentSummaryState();
  const state = summary.byInstallment.get(installment.id);
  if (!state) return;
  let page = 1;
  const pct = state.totalAmount > 0n ? Math.min(100, Number((state.paidAmount * 100n) / state.totalAmount)) : 0;
  const nextEntry = state.entries.find((entry) => entry.remainingAmount > 0n);
  const hasPayments = hasInstallmentPayments(installment.id);
  const statusLabel = installment.status === 'cancelled'
    ? 'Dihentikan'
    : state.completed ? 'Lunas' : 'Berjalan';
  const scheduleRows = state.entries.map((entry) => {
    const isCancelled = installment.status === 'cancelled' && entry.remainingAmount > 0n;
    const paid = entry.remainingAmount === 0n;
    const status = isCancelled ? 'Dihentikan' : paid
      ? 'Lunas'
      : entry.paidAmount > 0n ? `Dibayar ${formatIDR(entry.paidAmount)}` : 'Belum dibayar';
    return `<div class="list-row">
      ${iconBox(paid ? 'circle-check-big' : isCancelled ? 'circle-slash' : 'clock', paid ? 'success' : isCancelled ? 'danger' : 'warning')}
      <div class="row-main">
        <div class="row-title">Angsuran ${entry.sequence} · ${formatIDR(entry.amount)}</div>
        <div class="row-sub">${formatDate(entry.due_date, user().date_format)} · ${status}</div>
      </div>
      ${!paid && !isCancelled && installment.status === 'active'
        ? `<button class="btn btn-outline" style="min-height:38px;padding:0 12px" data-pay-entry="${entry.id}">Bayar</button>`
        : ''}
    </div>`;
  });

  const html = `
    ${sheetHead(installment.name, `${card?.name || 'Kartu'} · ${statusLabel}`)}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">Sisa cicilan</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(state.remainingAmount)}</div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="progress-label"><span>${state.paidCount}/${installment.tenor} angsuran lunas</span><span>${formatIDR(state.paidAmount)} / ${formatIDR(state.totalAmount)}</span></div>
    </div>
    <div class="card">
      <div class="list-row"><div class="row-main"><div class="row-sub">Total belanja</div><div class="row-title tabular">${formatIDR(installment.principal_amount)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Total pembayaran</div><div class="row-title tabular">${formatIDR(state.totalAmount)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Bunga/admin</div><div class="row-title tabular">${formatIDR(installment.fee_amount || 0n)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Bunga/admin (%)</div><div class="row-title tabular">${formatPercentBps(installment.fee_rate_bps ?? computeFeeRateBps(installment.principal_amount || 0n, installment.fee_amount || 0n))}%</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Angsuran per bulan</div><div class="row-title tabular">${formatIDR(installment.monthly_amount)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Sisa pokok (mengurangi limit)</div><div class="row-title tabular">${formatIDR(state.remainingPrincipal)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Jatuh tempo berikutnya</div><div class="row-title">${state.nextDueDate ? formatDate(state.nextDueDate, user().date_format) : '—'}</div></div></div>
    </div>
    <div class="form-actions">
      ${installment.status === 'active' && nextEntry ? `<button class="btn btn-primary" data-action="pay-installment" data-id="${nextEntry.id}">${icon('circle-check-big')} Bayar angsuran</button>` : '<span></span>'}
      ${installment.status === 'active' && !hasPayments ? `<button class="btn btn-ghost" data-action="edit-installment" data-id="${installment.id}">${icon('pencil')} Ubah</button>` : ''}
    </div>
    ${installment.status === 'active' && hasPayments ? `<button class="btn btn-danger btn-block" style="margin-top:10px" data-action="cancel-installment" data-id="${installment.id}">${icon('circle-slash')} Hentikan cicilan</button>` : ''}
    <button class="btn btn-danger btn-block" style="margin-top:10px" data-action="delete-installment" data-id="${installment.id}">${icon('trash-2')} Hapus cicilan</button>
    ${sectionTitleHtml('Jadwal angsuran')}
    <div id="installment-schedule"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#installment-schedule');
        const pg = pageSlice(scheduleRows, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.join('') : '<div class="empty"><p>Belum ada jadwal cicilan.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'inst-page')}`;
        box.querySelectorAll('[data-pay-entry]').forEach((btn) => { btn.onclick = () => openInstallmentPaymentForm(btn.dataset.payEntry); });
        box.querySelectorAll('[data-action="inst-page"]').forEach((btn)=>{btn.onclick=()=>{page=Number(btn.dataset.page);renderList();};});
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="pay-installment"]')?.addEventListener('click', (event) => {
        openInstallmentPaymentForm(event.currentTarget.dataset.id);
      });
      content.querySelectorAll('[data-pay-entry]').forEach((button) => {
        button.onclick = () => openInstallmentPaymentForm(button.dataset.payEntry);
      });
      content.querySelector('[data-action="edit-installment"]')?.addEventListener('click', () => {
        openInstallmentForm(installment.credit_card_id, installment.id);
      });
      content.querySelector('[data-action="delete-installment"]')?.addEventListener('click', async () => {
        const entryIds = installmentEntriesFor(installment.id).map((entry) => entry.id);
        const paymentTxs = S().transactions.filter(
          (tx) => tx.type === 'card_installment_payment' && entryIds.includes(tx.ref_id)
        );
        const paidCount = paymentTxs.length;
        const ok = await confirmDialog(
          `Hapus cicilan "${installment.name}"? Jadwal + transaksi belanja cicilan dihapus/dikembalikan ke tagihan reguler.` +
            (paidCount
              ? ` ${paidCount} pembayaran angsuran ikut dihapus dan kas dihitung ulang (dana yang sudah dibayar kembali ke wallet).`
              : '') +
            ' Tindakan ini tidak bisa dibatalkan.',
          { danger: true, confirmLabel: 'Hapus' }
        );
        if (!ok) return;
        const linkedTx = S().transactions.find((tx) => tx.id === installment.source_transaction_id);
        const puts = {};
        const deletes = {
          card_installments: [installment.id],
          card_installment_entries: entryIds
        };
        // Buang pembayaran angsuran terkait; saldo wallet dihitung ulang.
        const txDeletes = paymentTxs.map((tx) => tx.id);
        if (linkedTx) {
          if (installment.converted) {
            // Kembalikan ke belanja kartu biasa (tagihan reguler) bila semula konversi.
            puts.transactions = [{ ...linkedTx, type: 'card_charge', ref_id: null, updated_at: nowISO() }];
          } else {
            txDeletes.push(linkedTx.id);
          }
        }
        if (txDeletes.length) deletes.transactions = txDeletes;
        await db.commit({ puts, deletes, recalc: true });
        await done('Cicilan dihapus.');
      });
      content.querySelector('[data-action="cancel-installment"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog(
          `Hentikan cicilan "${installment.name}"? Angsuran yang belum dibayar tidak akan ditagih lagi, tetapi riwayat pembayaran tetap disimpan.`,
          { danger: true, confirmLabel: 'Hentikan' }
        );
        if (!ok) return;
        await db.commit({
          puts: {
            card_installments: [{
              ...installment, status: 'cancelled', updated_at: nowISO()
            }]
          }
        });
        await done('Cicilan dihentikan.');
      });
    }
  });
}

export function openInstallmentPaymentForm(entryId, txId = null) {
  const entry = S().cardInstallmentEntries.find((item) => item.id === entryId);
  if (!entry) return;
  const installment = S().cardInstallments.find((item) => item.id === entry.installment_id);
  if (!installment) return;
  const tx = txId ? S().transactions.find((item) => item.id === txId) : null;
  const card = S().creditCards.find((c) => c.id === installment.credit_card_id);
  if (!card) return;
  const paid = S().transactions
    .filter((item) => item.type === 'card_installment_payment' && item.ref_id === entry.id && item.id !== txId)
    .reduce((sum, item) => sum + BigInt(item.amount), 0n);
  const remaining = BigInt(entry.amount) - paid;
  if (remaining <= 0n && !tx) {
    toast('Angsuran ini sudah lunas.', 'error');
    return;
  }
  const html = `
    ${sheetHead('Bayar angsuran', `${installment.name} · angsuran ${entry.sequence} · sisa ${formatIDR(remaining)}`)}
    <form>
      ${field('Nominal (Rp)', moneyInput(tx?.amount || remaining))}
      ${field('Dari wallet', pocketOptions(tx?.pocket_id || S().pockets[0]?.id))}
      ${field('Tanggal', `<input class="input" type="date" name="date" value="${dateValue(tx?.date)}" required>`)}
      ${field('Catatan', `<input class="input" name="note" maxlength="80" value="${escapeHtml(tx?.note || '')}" placeholder="Opsional">`)}
      <div class="row-sub">Kas wallet berkurang saat angsuran dibayar. Tagihan cicilan bulan ini ikut turun.</div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Bayar</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      bindForm(content, async (data) => {
        const amount = parseRupiah(data.get('amount'));
        const pocketId = data.get('pocket_id');
        const dateRaw = data.get('date');
        if (amount <= 0n) throw new Error('Nominal harus lebih dari 0.');
        if (amount > remaining) throw new Error(`Nominal melebihi sisa angsuran (${formatIDR(remaining)}).`);
        if (!pocketId) throw new Error('Pilih wallet sumber.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const row = {
          id: tx?.id || newId(),
          user_id: user().id,
          type: 'card_installment_payment',
          amount,
          category_id: null,
          pocket_id: pocketId,
          to_pocket_id: null,
          credit_card_id: card.id,
          date: isoFromDate(dateRaw),
          note: (data.get('note') || '').trim() || `Angsuran ${entry.sequence} ${installment.name}`,
          ref_id: entry.id,
          created_at: tx?.created_at || nowISO(),
          updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, row, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null,
          allocations: S().goalAllocations
        });
        await db.commit({ puts: { transactions: [row] }, recalc: true });
        await appCtx.refresh();
        closeSheet();
        toast('Pembayaran angsuran dicatat.', 'success');
        openInstallmentDetail(installment.id);
      });
    }
  });
}

export function openCardDetail(cardId) {
  const card = S().creditCards.find((c) => c.id === cardId);
  if (!card) return;
  const summary = installmentSummaryState();
  const rollup = summary.byCard.get(card.id) || {
    due: 0n, remaining: 0n, remainingPrincipal: 0n, activeCount: 0, nextDueDate: null
  };
  const cardSummary = cardStatementSummary(card, S().transactions, {
    installments: S().cardInstallments, entries: S().cardInstallmentEntries
  });
  const limit = BigInt(card.limit_amount || 0);
  const available = cardAvailableLimit(card, cardSummary.regularPositive, cardSummary.remainingPrincipal);
  const pct = limit > 0n ? Math.min(100, Number((cardSummary.usedLimit * 100n) / limit)) : 0;
  const cycle = cardSummary.cycle;
  const printedStatus = !cycle
    ? ''
    : cardSummary.printed === 0n
      ? 'Belum ada tagihan tercetak'
      : cardSummary.remainingPrinted === 0n
        ? `Tercetak ${formatIDR(cardSummary.printed)} · lunas`
        : `Tercetak ${formatIDR(cardSummary.printed)} · sisa ${formatIDR(cardSummary.remainingPrinted)}`;
  const periodText = cycle
    ? `${formatDate(cycle.periodStart)} – ${formatDate(cycle.periodEnd)}`
    : 'Siklus cetak belum diatur';
  const rows = S().transactions
    .filter((t) => t.credit_card_id === card.id)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  let page = 1;
  const relatedInstallments = S().cardInstallments.filter((item) => item.credit_card_id === card.id);
  const html = `
    ${sheetHead(card.name, card.issuer ? `${escapeHtml(card.issuer)}${card.last4 ? ` ···· ${escapeHtml(card.last4)}` : ''}` : 'Detail kartu kredit')}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div class="row-sub">${cycle ? 'Tagihan berjalan' : 'Tagihan reguler'}</div>
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(cardSummary.regular)}</div>
      <div class="row-sub" style="margin-top:4px">${printedStatus}${cycle ? ` · JT ${formatDate(cycle.dueDate)}` : ''}</div>
      <div class="progress"><span style="width:${pct}%;background:${escapeHtml(card.color)}"></span></div>
      <div class="progress-label"><span>Limit terpakai ${formatIDR(cardSummary.usedLimit)}</span><span>${pct}% dari ${formatIDR(limit)}</span></div>
    </div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('calendar-clock')} Belum ditagih</div><div class="stat-value">${formatIDR(cardSummary.unbilled)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('receipt')} Cicilan jatuh tempo</div><div class="stat-value">${formatIDR(cardSummary.due)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('calendar-clock')} Sisa cicilan</div><div class="stat-value">${formatIDR(cardSummary.remaining)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('wallet-cards')} Limit tersedia</div><div class="stat-value">${formatIDR(available)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Cicilan aktif</div><div class="stat-value">${rollup.activeCount}</div></div>
    </div>
    <div class="card">
      <div class="list-row"><div class="row-main"><div class="row-sub">Tanggal cetak tagihan</div><div class="row-title">${card.statement_day ? `Tanggal ${card.statement_day}` : 'Belum diatur'}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Jatuh tempo</div><div class="row-title">${card.due_day ? `Tanggal ${card.due_day}` : 'Belum diatur'}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Periode tagihan</div><div class="row-title">${periodText}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Harus dibayar</div><div class="row-title tabular">${formatIDR(cardSummary.billDue)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Total terutang</div><div class="row-title tabular">${formatIDR(cardSummary.total)}</div></div></div>
    </div>
    <div class="form-actions">
      <button class="btn btn-primary" data-action="card-charge" data-id="${card.id}">${icon('credit-card')} Belanja</button>
      <button class="btn btn-outline" data-action="card-refund" data-id="${card.id}">${icon('rotate-ccw')} Refund</button>
      <button class="btn btn-outline" data-action="card-pay" data-id="${card.id}">${icon('circle-check-big')} Bayar tagihan</button>
      <button class="btn btn-outline" data-action="card-installments" data-id="${card.id}">${icon('calendar-clock')} Cicilan</button>
    </div>
    <button class="btn btn-ghost btn-block" style="margin-top:10px" data-action="edit-card" data-id="${card.id}">${icon('pencil')} Ubah kartu</button>
    <button class="btn btn-danger btn-block" style="margin-top:10px" data-action="delete-card" data-id="${card.id}">${icon('trash-2')} Hapus kartu</button>
    ${sectionTitleHtml('Transaksi kartu')}
    <div id="card-tx-list"></div>`;
  openSheet(html, {
    onMount(content) {
      const renderList = () => {
        const box = content.querySelector('#card-tx-list');
        const pg = pageSlice(rows, page, 10);
        page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.length ? pg.items.map((t) => transactionRow(t)).join('') : '<div class="empty"><p>Belum ada transaksi pada kartu ini.</p></div>'}</div>${pagerHtml(pg.page, pg.total, 10, 'card-tx-page')}`;
        box.querySelectorAll('[data-tx-id]').forEach((row) => row.onclick = () => openTransactionDetail(row.dataset.txId));
        box.querySelectorAll('[data-action="card-tx-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
      content.querySelector('[data-action="card-charge"]').onclick = () => openCardChargeForm(card.id, null, 'card_charge');
      content.querySelector('[data-action="card-refund"]').onclick = () => openCardChargeForm(card.id, null, 'card_refund');
      content.querySelector('[data-action="card-pay"]').onclick = () => openCardPaymentForm(card.id);
      content.querySelector('[data-action="card-installments"]').onclick = () => openInstallmentList(card.id);
      content.querySelector('[data-action="edit-card"]').onclick = () => openCardForm(card.id);
      content.querySelector('[data-action="delete-card"]').onclick = async () => {
        if (rows.length || relatedInstallments.length) {
          toast('Kartu tidak bisa dihapus karena masih memiliki transaksi atau cicilan.', 'error');
          return;
        }
        const ok = await confirmDialog(`Hapus kartu "${card.name}"?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await db.commit({ deletes: { credit_cards: [card.id] } });
        await done('Kartu dihapus.');
      };

    }
  });
}
