import { appCtx, header, sectionHead, emptyState, iconBox } from '../ui.js';
import { TX_TYPES } from '../constants.js';
import {
  formatIDR, formatDate, dateKey, dayLabel, escapeHtml, icon, debounce, refreshIcons, openSheet, pageSlice, pagerHtml
} from '../utils.js';
import { debtRemaining, receivableRemaining } from '../finance.js';
import { transactionRow, openTransactionDetail, openDebtDetail, openReceivableDetail } from '../forms.js';

const S = () => appCtx.state;
const user = () => S().user;

const TYPE_FILTERS = [
  { id: 'all', label: 'Semua' },
  { id: 'income', label: 'Masuk' },
  { id: 'expense', label: 'Keluar' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'debt', label: 'Utang' },
  { id: 'receivable', label: 'Piutang' },
  { id: 'invest', label: 'Investasi' },
  { id: 'card', label: 'Kartu' },
  { id: 'adjustment', label: 'Penyesuaian' }
];

const PAGE_SIZE = 10;

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
}

function monthLabelId(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function fmtShort(n) {
  const v = BigInt(n || 0);
  const abs = v < 0n ? -v : v;
  const sign = v < 0n ? '-' : '';
  const num = Number(abs);
  if (num >= 1000000000) return sign + (num / 1000000000).toFixed(num % 1000000000 === 0 ? 0 : 1).replace('.', ',') + 'M';
  if (num >= 1000000) return sign + (num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1).replace('.', ',') + 'jt';
  if (num >= 1000) return sign + (num / 1000).toFixed(num % 1000 === 0 ? 0 : 1).replace('.', ',') + 'rb';
  return sign + num.toString();
}

function calendarHtml() {
  const now = new Date();
  const key = S().txCalMonth || monthKey(now);
  S().txCalMonth = key;
  const [y, m] = key.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lastDay = new Date(y, m, 0).getDate();
  const startPad = (first.getDay() + 6) % 7;

  const byDay = new Map();
  let monthIncome = 0n;
  let monthExpense = 0n;
  for (const tx of S().transactions) {
    const k = dateKey(tx.date);
    if (!k || !k.startsWith(key)) continue;
    if (tx.type !== 'income' && tx.type !== 'expense') continue;
    const cur = byDay.get(k) || { income: 0n, expense: 0n };
    if (tx.type === 'income') { cur.income += BigInt(tx.amount); monthIncome += BigInt(tx.amount); }
    else { cur.expense += BigInt(tx.amount); monthExpense += BigInt(tx.amount); }
    byDay.set(k, cur);
  }
  const monthNet = monthIncome - monthExpense;
  const netCls = monthNet > 0n ? 'text-success' : monthNet < 0n ? 'text-danger' : '';

  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push('<div class="cal-cell is-empty"></div>');
  const selectedDay = (S().txFilters.date_from && S().txFilters.date_from === S().txFilters.date_to && S().txFilters.date_from.startsWith(key))
    ? S().txFilters.date_from : '';
  for (let d = 1; d <= lastDay; d++) {
    const k = `${key}-${String(d).padStart(2, '0')}`;
    const v = byDay.get(k) || { income: 0n, expense: 0n };
    const net = v.income - v.expense;
    const has = v.income > 0n || v.expense > 0n;
    const netClass = net > 0n ? 'pos' : net < 0n ? 'neg' : 'zero';
    cells.push(`
      <button type="button" class="cal-cell ${has ? 'has' : ''} ${selectedDay === k ? 'is-selected' : ''}" data-action="tx-cal-day" data-day="${k}">
        <span class="cal-day">${d}</span>
        ${v.income > 0n ? `<span class="cal-in">+${escapeHtml(fmtShort(v.income))}</span>` : '<span class="cal-in cal-empty">&nbsp;</span>'}
        ${v.expense > 0n ? `<span class="cal-out">-${escapeHtml(fmtShort(v.expense))}</span>` : '<span class="cal-out cal-empty">&nbsp;</span>'}
        <span class="cal-net ${netClass}">${has ? (net > 0n ? '+' : '') + escapeHtml(fmtShort(net)) : '&nbsp;'}</span>
      </button>`);
  }
  while (cells.length % 7 !== 0) cells.push('<div class="cal-cell is-empty"></div>');

  return `
    <div class="card cal-card">
      <div class="cal-head">
        <button class="icon-btn plain" data-action="tx-cal-nav" data-dir="-1" aria-label="Bulan sebelumnya">${icon('chevron-left')}</button>
        <div class="cal-month">${escapeHtml(monthLabelId(key))}</div>
        <button class="icon-btn plain" data-action="tx-cal-nav" data-dir="1" aria-label="Bulan berikutnya">${icon('chevron-right')}</button>
      </div>
      <div class="cal-totals">
        <span class="cal-in">Masuk ${formatIDR(monthIncome)}</span>
        <span class="cal-out">Keluar ${formatIDR(monthExpense)}</span>
        <span class="${netCls}">Net ${monthNet > 0n ? '+' : ''}${formatIDR(monthNet)}</span>
      </div>
      <div class="cal-weekdays">${['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map((d) => `<div>${d}</div>`).join('')}</div>
      <div class="cal-grid">${cells.join('')}</div>
      ${selectedDay ? `<div class="cal-selected"><span>Filter: ${escapeHtml(formatDate(selectedDay, S().user?.date_format))}</span><button class="btn btn-ghost btn-sm" data-action="tx-cal-clear">Tampilkan semua</button></div>` : `<div class="cal-hint">Tap tanggal untuk filter transaksi hari itu.</div>`}
    </div>`;
}

function matchesType(tx, filter) {
  if (filter === 'all') return true;
  if (filter === 'debt') return tx.type.startsWith('debt_');
  if (filter === 'receivable') return tx.type.startsWith('receivable_');
  if (filter === 'invest') return tx.type.startsWith('invest_');
  if (filter === 'card') return tx.type.startsWith('card_');
  if (filter === 'adjustment') return tx.type.startsWith('adjustment_');
  return tx.type === filter;
}

function filtered() {
  const f = S().txFilters;
  let rows = S().transactions.filter((tx) => {
    if (!matchesType(tx, f.type)) return false;
    if (f.category && tx.category_id !== f.category) return false;
    if (f.pocket && tx.pocket_id !== f.pocket && tx.to_pocket_id !== f.pocket) return false;
    const key = dateKey(tx.date);
    if (f.date_from && key < f.date_from) return false;
    if (f.date_to && key > f.date_to) return false;
    const needle = f.search.trim().toLowerCase();
    if (needle) {
      const meta = TX_TYPES[tx.type]?.label || '';
      const pocket = S().pockets.find((p) => p.id === tx.pocket_id)?.name || '';
      const card = S().creditCards.find((c) => c.id === tx.credit_card_id)?.name || '';
      const hay = `${meta} ${tx.note || ''} ${pocket} ${card} ${formatIDR(tx.amount)}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  rows.sort((a, b) => {
    if (f.sort === 'oldest') return new Date(a.date) - new Date(b.date);
    if (f.sort === 'amount_desc') return Number(b.amount) - Number(a.amount);
    if (f.sort === 'amount_asc') return Number(a.amount) - Number(b.amount);
    return new Date(b.date) - new Date(a.date);
  });
  return rows;
}

function listHtml() {
  const all = filtered();
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number(S().txPage) || 1), totalPages);
  S().txPage = page;

  if (!total) {
    return emptyState('search-x', 'Tidak ada transaksi', 'Ubah pencarian atau filter untuk melihat transaksi lain.', `<button class="btn btn-primary" data-action="reset-filters">${icon('rotate-ccw')} Reset filter</button>`);
  }

  const start = (page - 1) * PAGE_SIZE;
  const rows = all.slice(start, start + PAGE_SIZE);
  const groups = new Map();
  for (const tx of rows) {
    const key = dateKey(tx.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  const list = [...groups.entries()].map(([key, items]) => `
    <div class="date-group">${dayLabel(items[0].date)}</div>
    <div class="card">${items.map((t) => transactionRow(t)).join('')}</div>`).join('');

  const from = start + 1;
  const to = start + rows.length;
  const pager = totalPages > 1 ? `
    <div class="pagination">
      <button class="btn btn-outline btn-sm" data-action="tx-page" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${icon('chevron-left')} Sebelumnya</button>
      <div class="pagination-info"><b>${from}-${to}</b> dari ${total} transaksi</div>
      <button class="btn btn-outline btn-sm" data-action="tx-page" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Berikutnya ${icon('chevron-right')}</button>
    </div>` : `<div class="pagination-info pagination-info-alone">Menampilkan ${total} transaksi</div>`;

  return list + pager;
}

function categoryOptionsHtml() {
  const ids = new Set();
  for (const tx of S().transactions) if (tx.category_id) ids.add(tx.category_id);
  for (const c of S().categories) ids.add(c.id);
  if (!S().txFilters.category) ids.add('');
  return `<select class="select" data-filter="category">
    <option value="">Semua kategori</option>
    ${[...ids].filter(Boolean).map((id) => {
      const custom = S().categories.find((c) => c.id === id);
      const name = custom?.name || id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
      return `<option value="${id}" ${S().txFilters.category === id ? 'selected' : ''}>${escapeHtml(name)}</option>`;
    }).join('')}
  </select>`;
}

export function renderTransactions() {
  const debts = S().debts;
  const receivables = S().receivables;
  const debtTotal = debts.reduce((s, d) => s + debtRemaining(d, S().debtPayments.filter((p) => p.debt_id === d.id)), 0n);
  const recvTotal = receivables.reduce((s, r) => s + receivableRemaining(r, S().receivablePayments.filter((p) => p.receivable_id === r.id)), 0n);

  return `
  <div class="tx-page">
    ${header('Transaksi', `${S().transactions.length} catatan tersimpan`)}
    <div class="search-box">${icon('search')}<input id="tx-search" type="search" placeholder="Cari catatan, kategori, nominal…" value="${escapeHtml(S().txFilters.search)}" aria-label="Cari transaksi"></div>
    <div class="filter-scroll">
      ${TYPE_FILTERS.map((f) => `<button class="chip ${S().txFilters.type === f.id ? 'active' : ''}" data-action="tx-type" data-type="${f.id}">${f.label}</button>`).join('')}
    </div>
    <div class="field-row" style="margin-bottom:10px">
      ${categoryOptionsHtml()}
      <select class="select" data-filter="pocket">
        <option value="">Semua wallet</option>
        ${S().pockets.map((p) => `<option value="${p.id}" ${S().txFilters.pocket === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
      </select>
    </div>
    <div class="field-row tx-date-filters" style="margin-bottom:10px">
      <div class="field"><label>Dari tanggal</label><input class="input" type="date" data-filter="date_from" value="${escapeHtml(S().txFilters.date_from || '')}"></div>
      <div class="field"><label>Sampai tanggal</label><input class="input" type="date" data-filter="date_to" value="${escapeHtml(S().txFilters.date_to || '')}"></div>
    </div>
    <div class="field-row" style="margin-bottom:14px">
      <select class="select" data-filter="sort">
        <option value="newest" ${S().txFilters.sort === 'newest' ? 'selected' : ''}>Terbaru</option>
        <option value="oldest" ${S().txFilters.sort === 'oldest' ? 'selected' : ''}>Terlama</option>
        <option value="amount_desc" ${S().txFilters.sort === 'amount_desc' ? 'selected' : ''}>Nominal terbesar</option>
        <option value="amount_asc" ${S().txFilters.sort === 'amount_asc' ? 'selected' : ''}>Nominal terkecil</option>
      </select>
      <button class="btn btn-outline" data-action="reset-filters">${icon('filter-x')} Reset</button>
    </div>
    ${debts.length || receivables.length ? `
      ${sectionHead('Utang & piutang')}
      <div class="stat-grid">
        <button class="stat-card" style="text-align:left" data-action="open-debts">${iconBox('hand-coins', 'warning')}<div class="row-sub mt-8">Total utang</div><div class="stat-value">${formatIDR(debtTotal)}</div><div class="row-sub">${debts.length} pinjaman</div></button>
        <button class="stat-card" style="text-align:left" data-action="open-receivables">${iconBox('handshake', 'violet')}<div class="row-sub mt-8">Total piutang</div><div class="stat-value">${formatIDR(recvTotal)}</div><div class="row-sub">${receivables.length} piutang</div></button>
      </div>` : ''}
    ${sectionHead('Kalender')}
    <div id="tx-calendar">${calendarHtml()}</div>
    ${sectionHead('Daftar transaksi')}
    <div id="tx-list">${listHtml()}</div>
  </div>`;
}

export function mountTransactions() {
  const root = document.getElementById('root');
  const list = root.querySelector('#tx-list');
  const cal = root.querySelector('#tx-calendar');
  const bindRows = () => {
    list.querySelectorAll('[data-tx-id]').forEach((el) => {
      el.onclick = () => openTransactionDetail(el.dataset.txId);
    });
    list.querySelectorAll('[data-action="reset-filters"]').forEach((b) => b.onclick = resetFilters);
    list.querySelectorAll('[data-action="tx-page"]').forEach((btn) => {
      btn.onclick = () => {
        const next = Number(btn.dataset.page);
        if (!Number.isFinite(next) || next < 1) return;
        S().txPage = next;
        updateList();
        root.querySelector('#tx-list')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
    });
  };
  const updateCal = () => {
    if (!cal) return;
    cal.innerHTML = calendarHtml();
    bindCal();
    refreshIcons(cal);
  };
  const bindCal = () => {
    if (!cal) return;
    cal.querySelectorAll('[data-action="tx-cal-nav"]').forEach((btn) => {
      btn.onclick = () => { S().txCalMonth = shiftMonth(S().txCalMonth || monthKey(), Number(btn.dataset.dir)); updateCal(); };
    });
    cal.querySelectorAll('[data-action="tx-cal-day"]').forEach((btn) => {
      btn.onclick = () => {
        const day = btn.dataset.day;
        if (S().txFilters.date_from === day && S().txFilters.date_to === day) {
          S().txFilters.date_from = ''; S().txFilters.date_to = '';
        } else {
          S().txFilters.date_from = day; S().txFilters.date_to = day;
        }
        S().txPage = 1;
        updateCal();
        updateList();
        syncFilterInputs();
      };
    });
    cal.querySelector('[data-action="tx-cal-clear"]')?.addEventListener('click', () => {
      S().txFilters.date_from = ''; S().txFilters.date_to = ''; S().txPage = 1;
      updateCal(); updateList(); syncFilterInputs();
    });
  };
  const syncFilterInputs = () => {
    const from = root.querySelector('[data-filter="date_from"]');
    const to = root.querySelector('[data-filter="date_to"]');
    if (from) from.value = S().txFilters.date_from || '';
    if (to) to.value = S().txFilters.date_to || '';
  };
  const updateList = () => {
    list.innerHTML = listHtml();
    bindRows();
    refreshIcons(list);
  };
  bindRows();
  bindCal();

  root.querySelector('#tx-search').addEventListener('input', debounce((e) => {
    S().txFilters.search = e.target.value;
    S().txPage = 1;
    updateList();
  }, 180));

  root.querySelectorAll('[data-filter]').forEach((select) => {
    select.addEventListener('change', (e) => {
      S().txFilters[e.target.dataset.filter] = e.target.value;
      S().txPage = 1;
      updateList();
    });
  });

  root.querySelectorAll('[data-action="tx-type"]').forEach((btn) => {
    btn.onclick = () => {
      S().txFilters.type = btn.dataset.type;
      S().txPage = 1;
      appCtx.refresh();
    };
  });

  root.querySelectorAll('[data-action="reset-filters"]').forEach((b) => b.onclick = resetFilters);
  root.querySelector('[data-action="open-debts"]')?.addEventListener('click', () => openDebtList());
  root.querySelector('[data-action="open-receivables"]')?.addEventListener('click', () => openReceivableList());
}

function resetFilters() {
  S().txFilters = { search: '', type: 'all', category: '', pocket: '', date_from: '', date_to: '', sort: 'newest' };
  S().txPage = 1;
  appCtx.refresh();
}

function openDebtList() {
  let page = 1;
  const rows = S().debts.map((d) => {
    const remaining = debtRemaining(d, S().debtPayments.filter((p) => p.debt_id === d.id));
    return `<div class="list-row clickable" data-debt-id="${d.id}">${iconBox('hand-coins', 'warning')}
      <div class="row-main"><div class="row-title">${escapeHtml(d.lender_name)}</div><div class="row-sub">${remaining === 0n ? 'Lunas' : `Jatuh tempo ${d.due_date ? formatDate(d.due_date, user().date_format) : '—'}`}</div></div>
      <div class="row-end"><div class="row-amount">${formatIDR(remaining)}</div><div class="row-sub">sisa</div></div></div>`;
  });
  openSheet(`<div class="sheet-head"><div><h2>Daftar utang</h2><p>${S().debts.length} pinjaman tercatat.</p></div></div><div id="debt-list-page"></div>`, {
    onMount(content) {
      const box = content.querySelector('#debt-list-page');
      const renderList = () => {
        const pg = pageSlice(rows, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.join('')}</div>${pagerHtml(pg.page, pg.total, 10, 'debt-list-page')}`;
        box.querySelectorAll('[data-debt-id]').forEach((el) => el.onclick = () => openDebtDetail(el.dataset.debtId));
        box.querySelectorAll('[data-action="debt-list-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
    }
  });
}

function openReceivableList() {
  let page = 1;
  const rows = S().receivables.map((r) => {
    const remaining = receivableRemaining(r, S().receivablePayments.filter((p) => p.receivable_id === r.id));
    return `<div class="list-row clickable" data-receivable-id="${r.id}">${iconBox('handshake', 'violet')}
      <div class="row-main"><div class="row-title">${escapeHtml(r.borrower_name)}</div><div class="row-sub">${remaining === 0n ? 'Lunas' : `Jatuh tempo ${r.due_date ? formatDate(r.due_date, user().date_format) : '—'}`}</div></div>
      <div class="row-end"><div class="row-amount">${formatIDR(remaining)}</div><div class="row-sub">sisa</div></div></div>`;
  });
  openSheet(`<div class="sheet-head"><div><h2>Daftar piutang</h2><p>${S().receivables.length} piutang tercatat.</p></div></div><div id="receivable-list-page"></div>`, {
    onMount(content) {
      const box = content.querySelector('#receivable-list-page');
      const renderList = () => {
        const pg = pageSlice(rows, page, 10); page = pg.page;
        box.innerHTML = `<div class="card">${pg.items.join('')}</div>${pagerHtml(pg.page, pg.total, 10, 'receivable-list-page')}`;
        box.querySelectorAll('[data-receivable-id]').forEach((el) => el.onclick = () => openReceivableDetail(el.dataset.receivableId));
        box.querySelectorAll('[data-action="receivable-list-page"]').forEach((btn) => { btn.onclick = () => { page = Number(btn.dataset.page); renderList(); }; });
        refreshIcons(box);
      };
      renderList();
    }
  });
}