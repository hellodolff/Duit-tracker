import { db } from './db.js';
import { appCtx, iconBox, signedAmount } from './ui.js';
import {
  INCOME_CATEGORIES, EXPENSE_CATEGORIES, TX_TYPES, POCKET_COLORS, POCKET_ICONS
} from './constants.js';
import {
  uuid, nowISO, escapeHtml, icon, formatIDR, parseRupiah, formatDate, dayLabel,
  openSheet, closeSheet, confirmDialog, toast, refreshIcons
} from './utils.js';
import { projectedBalances, debtRemaining, receivableRemaining } from './finance.js';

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

function pocketOptions(selected = '', includePlaceholder = true) {
  const pockets = S().pockets;
  return `<select class="select" name="pocket_id" id="pocket_id">
    ${includePlaceholder ? '<option value="">Pilih kantong</option>' : ''}
    ${pockets.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.name)} · ${formatIDR(p.balance || 0n)}</option>`).join('')}
  </select>`;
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
  const amount = content.querySelector('.input-money');
  amount?.addEventListener('input', () => {
    const digits = amount.value.replace(/\D/g, '');
    amount.value = digits ? formatIDR(digits) : '';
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
  const amountValue = preset.amount ?? tx?.amount ?? '';
  const categoryId = preset.category_id || tx?.category_id || (isIncome ? 'salary' : 'food');
  const pocketId = preset.pocket_id || tx?.pocket_id || S().pockets[0]?.id;
  const dateValueRaw = preset.date || dateValue(tx?.date);
  const noteValue = preset.note ?? tx?.note ?? '';
  const html = `
    ${sheetHead(tx ? 'Ubah transaksi' : isIncome ? 'Tambah pemasukan' : 'Tambah pengeluaran', 'Nominal dalam Rupiah, tanpa desimal.')}
    <form>
      ${field('Nominal (Rp)', moneyInput(amountValue))}
      ${field('Kategori', categoryOptions(type, categoryId))}
      ${field('Kantong', pocketOptions(pocketId))}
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
        if (!pocketId) throw new Error('Pilih kantong terlebih dahulu.');
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const candidate = {
          id: tx?.id || newId(), user_id: user().id, type, amount, category_id: categoryId,
          pocket_id: pocketId, to_pocket_id: null, date: isoFromDate(dateRaw),
          note: (data.get('note') || '').trim(), ref_id: tx?.ref_id || null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, candidate, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null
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
    ${sheetHead('Transfer antar-kantong', 'Saldo berpindah, total kas tidak berubah.')}
    <form>
      ${field('Nominal (Rp)', moneyInput(tx ? tx.amount : ''))}
      ${field('Dari kantong', pocketOptions(tx?.pocket_id, false))}
      ${field('Ke kantong', `<select class="select" name="to_pocket_id" id="to_pocket_id">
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
        if (!from || !to) throw new Error('Pilih kedua kantong.');
        if (from === to) throw new Error('Kantong sumber dan tujuan harus berbeda.');
        const dateRaw = data.get('date');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const candidate = {
          id: tx?.id || newId(), user_id: user().id, type: 'transfer', amount,
          category_id: null, pocket_id: from, to_pocket_id: to, date: isoFromDate(dateRaw),
          note: (data.get('note') || '').trim(), ref_id: transfer?.id || null,
          created_at: tx?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, candidate, {
          allowNegative: !!user().allow_negative, replaceId: tx?.id || null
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
    ${sheetHead(debt ? 'Ubah utang' : 'Catat utang baru', 'Uang pinjaman masuk ke kantong yang dipilih.')}
    <form>
      ${field('Nama pemberi pinjaman', `<input class="input" name="lender_name" maxlength="60" required value="${escapeHtml(debt?.lender_name || '')}" placeholder="Contoh: Andi">`)}
      ${field('Jumlah pinjaman (Rp)', moneyInput(debt ? debt.principal : ''))}
      ${field('Kantong penerima', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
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
        if (!pocketId) throw new Error('Pilih kantong penerima.');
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
          category_id: null, pocket_id: pocketId, to_pocket_id: null, date: row.date,
          note: `Pinjaman dari ${lender}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null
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
      ${field('Kantong sumber', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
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
        if (!pocketId) throw new Error('Pilih kantong sumber.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const row = {
          id: payment?.id || newId(), user_id: user().id, debt_id: debt.id, amount,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          created_at: payment?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'debt_payment', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, date: row.date,
          note: `Pembayaran utang ke ${debt.lender_name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null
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
    ${sheetHead(item ? 'Ubah piutang' : 'Catat piutang baru', 'Uang yang kamu pinjamkan keluar dari kantong.')}
    <form>
      ${field('Nama peminjam', `<input class="input" name="borrower_name" maxlength="60" required value="${escapeHtml(item?.borrower_name || '')}" placeholder="Contoh: Budi">`)}
      ${field('Jumlah piutang (Rp)', moneyInput(item ? item.principal : ''))}
      ${field('Kantong sumber', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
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
        if (!pocketId) throw new Error('Pilih kantong sumber.');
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
          category_id: null, pocket_id: pocketId, to_pocket_id: null, date: row.date,
          note: `Piutang dari ${name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null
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
      ${field('Kantong tujuan', pocketOptions(linked?.pocket_id || S().pockets[0]?.id))}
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
        if (!pocketId) throw new Error('Pilih kantong tujuan.');
        if (!dateRaw) throw new Error('Tanggal wajib diisi.');
        const row = {
          id: payment?.id || newId(), user_id: user().id, receivable_id: item.id, amount,
          date: isoFromDate(dateRaw), note: (data.get('note') || '').trim(),
          created_at: payment?.created_at || nowISO(), updated_at: nowISO()
        };
        const tx = {
          id: linked?.id || newId(), user_id: user().id, type: 'receivable_payment', amount,
          category_id: null, pocket_id: pocketId, to_pocket_id: null, date: row.date,
          note: `Penerimaan piutang dari ${item.borrower_name}`, ref_id: row.id,
          created_at: linked?.created_at || nowISO(), updated_at: nowISO()
        };
        projectedBalances(S().pockets, S().transactions, tx, {
          allowNegative: !!user().allow_negative, replaceId: linked?.id || null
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
    ${sheetHead(pocket ? 'Ubah kantong' : 'Buat kantong baru', 'Kantong membantu memisahkan uang sesuai tujuan.')}
    <form>
      ${field('Nama kantong', `<input class="input" name="name" maxlength="40" required value="${escapeHtml(pocket?.name || '')}" placeholder="Contoh: Dana Darurat">`)}
      ${field('Target saldo (Rp, opsional)', moneyInput(pocket && pocket.target_amount ? pocket.target_amount : ''))}
      <div class="field"><label>Warna</label>
        <div class="type-picker">${POCKET_COLORS.map((c) => `
          <button type="button" class="type-option color-option ${c === (pocket?.color || POCKET_COLORS[0]) ? 'active' : ''}" data-color="${c}" style="height:44px">
            <span style="width:22px;height:22px;border-radius:8px;background:${c};display:block"></span>
          </button>`).join('')}</div>
      </div>
      ${field('Ikon', `<select class="select" name="icon">${POCKET_ICONS.map((ic) => `<option value="${ic}" ${ic === (pocket?.icon || 'wallet') ? 'selected' : ''}>${ic.replace(/-/g, ' ')}</option>`).join('')}</select>`)}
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
        if (!name) throw new Error('Nama kantong wajib diisi.');
        const existingWithName = S().pockets.find((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== pocket?.id);
        if (existingWithName) throw new Error('Nama kantong sudah digunakan.');
        const row = {
          id: pocket?.id || newId(), user_id: user().id, name, color, icon: data.get('icon') || 'wallet',
          target_amount: parseRupiah(data.get('amount')), balance: pocket?.balance || 0n,
          created_at: pocket?.created_at || nowISO(), updated_at: nowISO()
        };
        await db.commit({ puts: { pockets: [row] }, recalc: false });
        await done(pocket ? 'Kantong diperbarui.' : 'Kantong dibuat.');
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
  const amount = signedAmount(tx);
  const canEdit = ['income', 'expense', 'transfer', 'debt_disburse', 'debt_payment', 'receivable_disburse', 'receivable_payment'].includes(tx.type);
  const html = `
    ${sheetHead(meta.label, formatDate(tx.date, user().date_format))}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div style="font-size:28px;font-weight:700" class="${amount.cls} tabular">${amount.text}</div>
      <div class="row-sub mt-8">${escapeHtml(tx.note || 'Tanpa catatan')}</div>
    </div>
    <div class="card">
      <div class="list-row"><div class="row-main"><div class="row-sub">Kantong ${tx.to_pocket_id ? 'sumber' : ''}</div><div class="row-title">${escapeHtml(from?.name || '—')}</div></div></div>
      ${to ? `<div class="list-row"><div class="row-main"><div class="row-sub">Kantong tujuan</div><div class="row-title">${escapeHtml(to.name)}</div></div></div>` : ''}
      <div class="list-row"><div class="row-main"><div class="row-sub">Jenis</div><div class="row-title">${escapeHtml(meta.label)}</div></div></div>
      <div class="list-row"><div class="row-main"><div class="row-sub">Dicatat</div><div class="row-title">${formatDate(tx.created_at, user().date_format)}</div></div></div>
    </div>
    <div class="form-actions">
      ${canEdit ? `<button class="btn btn-ghost" data-action="edit-transaction" data-id="${tx.id}">${icon('pencil')} Ubah</button>` : '<span></span>'}
      <button class="btn btn-danger" data-action="delete-transaction" data-id="${tx.id}">${icon('trash-2')} Hapus</button>
    </div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelector('[data-action="edit-transaction"]')?.addEventListener('click', () => editTransaction(tx));
      content.querySelector('[data-action="delete-transaction"]').addEventListener('click', async () => {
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
  return null;
}

async function deleteTransactionCascade(tx) {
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
  const txs = S().transactions.filter((t) => t.pocket_id === pocket.id || t.to_pocket_id === pocket.id).slice(0, 12);
  const target = BigInt(pocket.target_amount || 0);
  const pct = target > 0n ? Math.min(100, Math.round((Number(pocket.balance || 0n) / Number(target)) * 100)) : 0;
  const html = `
    ${sheetHead(pocket.name, 'Ringkasan kantong')}
    <div class="card card-pad center" style="margin-bottom:16px">
      <div style="font-size:26px;font-weight:700" class="tabular">${formatIDR(pocket.balance || 0n)}</div>
      ${target > 0n ? `<div class="progress"><span style="width:${pct}%"></span></div><div class="progress-label"><span>Target</span><span class="tabular">${formatIDR(target)} · ${pct}%</span></div>` : ''}
    </div>
    <div class="form-actions" style="grid-template-columns:repeat(3,1fr)">
      <button class="btn btn-ghost" data-action="edit-pocket" data-id="${pocket.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-primary" data-action="transfer" data-id="${pocket.id}">${icon('arrow-left-right')} Transfer</button>
      <button class="btn btn-danger" data-action="delete-pocket" data-id="${pocket.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Transaksi terbaru')}
    <div class="card">${txs.length ? txs.map((t) => transactionRow(t)).join('') : '<div class="empty"><p>Belum ada transaksi pada kantong ini.</p></div>'}</div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelectorAll('[data-action="edit-pocket"]').forEach((b) => b.onclick = () => openPocketForm(pocket.id));
      content.querySelectorAll('[data-action="transfer"]').forEach((b) => b.onclick = () => openTransferForm());
      content.querySelector('[data-action="delete-pocket"]').onclick = async () => {
        const used = S().transactions.some((t) => t.pocket_id === pocket.id || t.to_pocket_id === pocket.id);
        if (used) {
          toast('Kantong tidak bisa dihapus karena masih memiliki transaksi.', 'error');
          return;
        }
        const ok = await confirmDialog(`Hapus kantong "${pocket.name}"?`, { danger: true, confirmLabel: 'Hapus' });
        if (!ok) return;
        await db.commit({ deletes: { pockets: [pocket.id] }, recalc: true });
        await done('Kantong dihapus.');
      };
      content.querySelectorAll('[data-tx-id]').forEach((row) => row.onclick = () => openTransactionDetail(row.dataset.txId));
    }
  });
}

function sectionTitleHtml(title) {
  return `<div class="section-head"><h2 class="section-title">${escapeHtml(title)}</h2></div>`;
}

export function transactionRow(tx, { showBalance = false } = {}) {
  const meta = TX_TYPES[tx.type] || { label: tx.type, icon: 'receipt', tone: '' };
  const amount = signedAmount(tx);
  return `
    <div class="list-row clickable" data-tx-id="${tx.id}" role="button" tabindex="0">
      ${iconBox(meta.icon, meta.tone)}
      <div class="row-main">
        <div class="row-title">${escapeHtml(tx.note || meta.label)}</div>
        <div class="row-sub">${escapeHtml(meta.label)} · ${dayLabel(tx.date)}</div>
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
    <div class="form-actions" style="grid-template-columns:repeat(3,1fr)">
      <button class="btn btn-primary" data-action="pay-debt" data-id="${debt.id}">${icon('plus')} Bayar</button>
      <button class="btn btn-ghost" data-action="edit-debt" data-id="${debt.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-danger" data-action="delete-debt" data-id="${debt.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Riwayat cicilan')}
    <div class="card">${payments.length ? payments.map((p) => `
      <div class="list-row" data-payment-id="${p.id}">${iconBox('circle-check-big', 'warning')}
        <div class="row-main"><div class="row-title">${formatIDR(p.amount)}</div><div class="row-sub">${formatDate(p.date, user().date_format)}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div></div>
        <button class="icon-btn plain" data-edit-payment="${p.id}" aria-label="Ubah pembayaran">${icon('pencil')}</button>
      </div>`).join('') : '<div class="empty"><p>Belum ada pembayaran.</p></div>'}</div>`;
  openSheet(html, {
    onMount(content) {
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
      content.querySelectorAll('[data-edit-payment]').forEach((b) => b.onclick = () => openDebtPaymentForm(debt.id, b.dataset.editPayment));
    }
  });
}

export function openReceivableDetail(receivableId) {
  const item = S().receivables.find((r) => r.id === receivableId);
  if (!item) return;
  const payments = S().receivablePayments.filter((p) => p.receivable_id === item.id).sort((a, b) => b.date.localeCompare(a.date));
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
    <div class="form-actions" style="grid-template-columns:repeat(3,1fr)">
      <button class="btn btn-primary" data-action="pay-receivable" data-id="${item.id}">${icon('plus')} Terima</button>
      <button class="btn btn-ghost" data-action="edit-receivable" data-id="${item.id}">${icon('pencil')} Ubah</button>
      <button class="btn btn-danger" data-action="delete-receivable" data-id="${item.id}">${icon('trash-2')} Hapus</button>
    </div>
    ${sectionTitleHtml('Riwayat pembayaran')}
    <div class="card">${payments.length ? payments.map((p) => `
      <div class="list-row">${iconBox('circle-check-big', 'violet')}
        <div class="row-main"><div class="row-title">${formatIDR(p.amount)}</div><div class="row-sub">${formatDate(p.date, user().date_format)}${p.note ? ` · ${escapeHtml(p.note)}` : ''}</div></div>
        <button class="icon-btn plain" data-edit-payment="${p.id}" aria-label="Ubah pembayaran">${icon('pencil')}</button>
      </div>`).join('') : '<div class="empty"><p>Belum ada pembayaran diterima.</p></div>'}</div>`;
  openSheet(html, {
    onMount(content) {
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
      content.querySelectorAll('[data-edit-payment]').forEach((b) => b.onclick = () => openReceivablePaymentForm(item.id, b.dataset.editPayment));
    }
  });
}
