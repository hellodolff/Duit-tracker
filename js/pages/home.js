import { appCtx, header, sectionHead, iconBox, emptyState, drawChart, avatar, signedAmount } from '../ui.js';
import { RANGES, TX_TYPES, INVESTMENT_TYPES } from '../constants.js';
import {
  formatIDR, formatDate, monthLabel, rangeBounds, inRange, percentChange, escapeHtml, icon,
  openSheet, closeSheet, refreshIcons, toast
} from '../utils.js';
import {
  computePocketBalances, totalCash, availableBalances, totalAllocated, cashFlow, breakdown, chartSeries, balanceSeries,
  replayInvestments, investmentMetrics, netWorth, debtRemaining, receivableRemaining,
  goalBalances, goalPct, cardBalances, cardAvailableLimit, cardStatementSummary, totalCardBills,
  installmentSummary, installmentRemainingTotal
} from '../finance.js';
import { transactionRow, openPocketDetail, openGoalDetail, openCardDetail, openTransactionDetail } from '../forms.js';

const S = () => appCtx.state;
const user = () => S().user;

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function monthDelta() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevTo = new Date(from.getTime() - 1);
  return {
    current: cashFlow(S().transactions, from, to),
    previous: cashFlow(S().transactions, prevFrom, prevTo)
  };
}

function deltaHtml(current, previous) {
  const change = percentChange(current, previous);
  const cls = change > 0 ? 'delta-up' : change < 0 ? 'delta-down' : '';
  const sign = change > 0 ? '+' : '';
  return `<div class="stat-delta ${cls}">${sign}${change}% dari bulan lalu</div>`;
}

export function renderHome() {
  const balances = computePocketBalances(S().pockets, S().transactions);
  const cash = totalCash(balances);
  const { current, previous } = monthDelta();
  const pockets = [...S().pockets].sort((a, b) => Number(balances.get(b.id) || 0n) - Number(balances.get(a.id) || 0n));
  const goals = goalBalances(S().goals, S().goalAllocations);
  const recent = [...S().transactions].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);

  return `
    ${header(greeting(), monthLabel(new Date().toISOString()), `<a href="#profile" class="avatar-link">${avatar(user().full_name)}</a>`)}
    <div class="segmented">
      <button class="${S().homeTab === 'summary' ? 'active' : ''}" data-action="home-tab" data-tab="summary">Ringkasan</button>
      <button class="${S().homeTab === 'analytics' ? 'active' : ''}" data-action="home-tab" data-tab="analytics">Analitik</button>
    </div>
    ${S().homeTab === 'summary' ? summaryHtml(cash, current, previous, pockets, balances, goals, recent) : analyticsHtml()}`;
}

function summaryHtml(cash, current, previous, pockets, balances, goals, recent) {
  const cards = cardBalances(S().creditCards, S().transactions);
  const cardBillTotal = S().creditCards.reduce((sum, card) => {
    const s = cardStatementSummary(card, S().transactions, {
      installments: S().cardInstallments, entries: S().cardInstallmentEntries
    });
    return sum + s.regular + s.due;
  }, 0n);
  const available = totalCash(availableBalances(balances, S().goalAllocations));
  const allocated = totalAllocated(S().goalAllocations);
  return `
    <div class="home-summary">
    <div class="home-kpis">
    <div class="hero">
      <div class="hero-label">DANA TERSEDIA</div>
      <div class="hero-amount">${formatIDR(available)}</div>
      <div class="hero-sub"><span>Total kas ${formatIDR(cash)}</span><span>Di kantong ${formatIDR(allocated)}</span></div>
      <div class="hero-foot">
        <div><span>Masuk bulan ini</span><strong>${formatIDR(current.income)}</strong></div>
        <div><span>Keluar bulan ini</span><strong>${formatIDR(current.expense)}</strong></div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('arrow-down-left')} Pemasukan</div><div class="stat-value">${formatIDR(current.income)}</div>${deltaHtml(current.income, previous.income)}</div>
      <div class="stat-card"><div class="stat-label">${icon('arrow-up-right')} Pengeluaran</div><div class="stat-value">${formatIDR(current.expense)}</div><div class="stat-split"><span>Wallet ${formatIDR(current.walletExpense)}</span><span>Kartu kredit ${formatIDR(current.cardExpense)}</span></div>${deltaHtml(current.expense, previous.expense)}</div>
    </div>
    <div class="stat-card kpi-extra"><div class="stat-label">${icon('credit-card')} Tagihan kartu</div><div class="stat-value">${formatIDR(cardBillTotal)}</div><div class="stat-delta">termasuk cicilan</div></div>
    </div>
    ${sectionHead('Aksi cepat')}
    <div class="quick-actions">
      <button class="quick-btn" data-action="add-income">${icon('arrow-down-left')}<span>Masuk</span></button>
      <button class="quick-btn" data-action="add-expense">${icon('arrow-up-right')}<span>Keluar</span></button>
      <button class="quick-btn" data-action="add-debt">${icon('hand-coins')}<span>Utang</span></button>
      <button class="quick-btn" data-action="add-receivable">${icon('handshake')}<span>Piutang</span></button>
      <button class="quick-btn" data-action="transfer">${icon('arrow-left-right')}<span>Transfer</span></button>
    </div>
    <div class="home-two-col"><div class="home-col-main">
    ${sectionHead('Wallet saya', `<a class="section-link" href="#pockets" data-money-tab="wallet">Lihat semua ${icon('chevron-right')}</a>`)}
    ${pockets.length ? `<div class="card">${pockets.map((p) => {
      const balance = balances.get(p.id) || 0n;
      const pct = cash > 0n ? Number(balance * 100n / cash) : 0;
      return `<div class="list-row clickable" data-pocket-id="${p.id}" role="button" tabindex="0">
        <div class="icon-box" style="background:${escapeHtml(p.color)}1A;color:${escapeHtml(p.color)}">${icon(p.icon || 'wallet')}</div>
        <div class="row-main"><div class="row-title">${escapeHtml(p.name)}</div><div class="row-sub">${pct}% dari total kas</div></div>
        <div class="row-end"><div class="row-amount">${formatIDR(balance)}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`;
    }).join('')}</div>` : emptyState('wallet', 'Belum ada wallet', 'Buat wallet pertama untuk mulai mencatat uang masuk dan keluar.', `<button class="btn btn-primary" data-action="add-wallet">${icon('plus')} Buat wallet</button>`)}
    ${S().creditCards.length ? `
      ${sectionHead('Kartu kredit', `<a class="section-link" href="#pockets" data-money-tab="cards">Kelola ${icon('chevron-right')}</a>`)}
      <div class="card">${S().creditCards.map((card) => {
        const cardSummary = cardStatementSummary(card, S().transactions, {
          installments: S().cardInstallments, entries: S().cardInstallmentEntries
        });
        const bill = cardSummary.regular + cardSummary.due;
        const available = cardAvailableLimit(card, cardSummary.regularPositive, cardSummary.remainingPrincipal);
        return `<div class="list-row clickable" data-card-id="${card.id}" role="button" tabindex="0">
          <div class="icon-box" style="background:${escapeHtml(card.color)}1A;color:${escapeHtml(card.color)}">${icon(card.icon || 'credit-card')}</div>
          <div class="row-main"><div class="row-title">${escapeHtml(card.name)}${card.last4 ? ` ···· ${escapeHtml(card.last4)}` : ''}</div><div class="row-sub">${cardSummary.remaining > 0n ? `Cicilan ${formatIDR(cardSummary.remaining)} · Limit ${formatIDR(available)}` : `Limit ${formatIDR(available)}`}</div></div>
          <div class="row-end"><div class="row-amount">${formatIDR(bill)}</div></div>
          <span class="row-chevron">${icon('chevron-right')}</span>
        </div>`;
      }).join('')}</div>` : ''}
    ${sectionHead('Kantong masa depan', `<a class="section-link" href="#pockets" data-money-tab="goals">Kelola ${icon('chevron-right')}</a>`)}
    ${S().goals.length ? `<div class="card">${S().goals.map((g) => {
      const balance = goals.get(g.id) || 0n;
      const target = BigInt(g.target_amount || 0);
      const pct = goalPct(balance, target);
      return `<div class="list-row clickable" data-goal-id="${g.id}" role="button" tabindex="0">
        <div class="icon-box" style="background:${escapeHtml(g.color)}1A;color:${escapeHtml(g.color)}">${icon(g.icon || 'piggy-bank')}</div>
        <div class="row-main">
          <div class="row-title">${escapeHtml(g.name)}</div>
          <div class="row-sub">${pct}% dari ${formatIDR(target)}</div>
          <div class="progress" style="margin-top:6px"><span style="width:${pct}%;background:${escapeHtml(g.color)}"></span></div>
        </div>
        <div class="row-end"><div class="row-amount">${formatIDR(balance)}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`;
    }).join('')}</div>` : `<div class="card card-pad"><div class="row-sub">Belum ada kantong. Buat rencana dana masa depan di menu Uang.</div></div>`}
    </div><div class="home-col-side">
    ${sectionHead('Transaksi terbaru', `<a class="section-link" href="#transactions">Lihat semua ${icon('chevron-right')}</a>`)}
    ${recent.length ? `<div class="card">${recent.map((t) => transactionRow(t)).join('')}</div>` : emptyState('receipt-text', 'Belum ada transaksi', 'Catatan keuanganmu akan muncul di sini setelah transaksi pertama.', `<button class="btn btn-primary" data-action="add-expense">${icon('plus')} Catat transaksi</button>`)}
    </div></div>
    </div>`;
}

function analyticsHtml() {
  const { from, to, prevFrom, prevTo } = rangeBounds(S().range, S().customRange);
  const tx = S().transactions;
  const flow = cashFlow(tx, from, to);
  const prevFlow = cashFlow(tx, prevFrom, prevTo);
  const balances = computePocketBalances(S().pockets, tx);
  const cash = totalCash(balances);
  const positions = replayInvestments(S().investmentTx);
  const investments = S().investments.map((i) => ({ ...i, position: positions.get(i.id) }));
  const cards = cardBalances(S().creditCards, tx);
  const cardBillTotal = totalCardBills(cards);
  const installment = installmentSummary(S().cardInstallments, S().cardInstallmentEntries, tx);
  const cardInstallmentRemaining = installmentRemainingTotal(installment);
  const worth = netWorth({
    cash,
    investments,
    debts: S().debts,
    debtPayments: S().debtPayments,
    receivables: S().receivables,
    receivablePayments: S().receivablePayments,
    cardBills: [...cards.values()],
    cardInstallments: cardInstallmentRemaining
  });
  const debtTotal = S().debts.reduce((s, d) => s + debtRemaining(d, S().debtPayments.filter((p) => p.debt_id === d.id)), 0n);
  const recvTotal = S().receivables.reduce((s, r) => s + receivableRemaining(r, S().receivablePayments.filter((p) => p.receivable_id === r.id)), 0n);
  const invValue = worth.investments;
  const series = chartSeries(tx, from, to, S().range === 'year' ? 'year' : S().range === 'week' ? 'week' : 'month');
  const balSeries = balanceSeries(S().pockets, tx, from, to, S().range === 'year' ? 'year' : 'month');
  const expenseBreak = breakdown(tx, 'expense', from, to, S().categories);
  const incomeBreak = breakdown(tx, 'income', from, to, S().categories);
  const palette = ['#2563EB', '#16A36A', '#E05252', '#F59E0B', '#8B5CF6', '#0EA5E9', '#EC4899'];

  return `
    <div class="filter-scroll">
      ${RANGES.map((r) => `<button class="chip ${S().range === r.id ? 'active' : ''}" data-action="set-range" data-range="${r.id}">${r.label}</button>`).join('')}
      ${S().range === 'custom' ? `<div class="row-sub" style="align-self:center;padding-left:4px">${formatDate(from.toISOString())} — ${formatDate(to.toISOString())}</div>` : ''}
    </div>
    <div class="hero">
      <div class="hero-label">NET WORTH</div>
      <div class="hero-amount">${formatIDR(worth.total)}</div>
      <div class="hero-foot hero-foot-grid">
        <div><span>Kas</span><strong>${formatIDR(cash)}</strong></div>
        <div><span>Investasi</span><strong>${formatIDR(invValue)}</strong></div>
        <div><span>Piutang</span><strong>${formatIDR(recvTotal)}</strong></div>
        <div><span>Utang</span><strong>${formatIDR(debtTotal)}</strong></div>
        <div><span>Kartu</span><strong>${formatIDR(cardBillTotal)}</strong></div>
        <div><span>Cicilan</span><strong>${formatIDR(cardInstallmentRemaining)}</strong></div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('arrow-down-left')} Pemasukan</div><div class="stat-value">${formatIDR(flow.income)}</div>${deltaHtml(flow.income, prevFlow.income).replace('bulan lalu', 'periode lalu')}</div>
      <div class="stat-card"><div class="stat-label">${icon('arrow-up-right')} Pengeluaran</div><div class="stat-value">${formatIDR(flow.expense)}</div><div class="stat-split"><span>Wallet ${formatIDR(flow.walletExpense)}</span><span>Kartu kredit ${formatIDR(flow.cardExpense)}</span></div>${deltaHtml(flow.expense, prevFlow.expense).replace('bulan lalu', 'periode lalu')}</div>
      <div class="stat-card"><div class="stat-label">${icon('activity')} Arus kas</div><div class="stat-value ${flow.net >= 0n ? 'text-success' : 'text-danger'}">${formatIDR(flow.net)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Aset investasi</div><div class="stat-value">${formatIDR(invValue)}</div></div>
    </div>
    ${sectionHead('Pemasukan vs pengeluaran')}
    <div class="card chart-card">
      <div class="legend"><span><i style="background:#16A36A"></i>Pemasukan</span><span><i style="background:#E05252"></i>Pengeluaran</span></div>
      <div class="chart-wrap"><canvas id="cashflow-chart"></canvas></div>
    </div>
    ${sectionHead('Perkembangan saldo kas')}
    <div class="card chart-card"><div class="chart-wrap"><canvas id="balance-chart"></canvas></div></div>
    ${sectionHead('Pengeluaran per kategori')}
    ${expenseBreak.length ? `<div class="card bar-list">${expenseBreak.slice(0, 6).map((b, i) => `
      <div><div class="bar-item-top"><b>${escapeHtml(b.name)}</b><span>${formatIDR(b.amount)} · ${b.pct}%</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${b.pct}%;background:${palette[i % palette.length]}"></div></div></div>`).join('')}</div>`
      : emptyState('chart-pie', 'Belum ada pengeluaran', 'Tidak ada data pengeluaran pada periode ini.')}
    ${sectionHead('Pemasukan per kategori')}
    ${incomeBreak.length ? `<div class="card bar-list">${incomeBreak.slice(0, 6).map((b, i) => `
      <div><div class="bar-item-top"><b>${escapeHtml(b.name)}</b><span>${formatIDR(b.amount)} · ${b.pct}%</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${b.pct}%;background:${palette[i % palette.length]}"></div></div></div>`).join('')}</div>`
      : emptyState('chart-pie', 'Belum ada pemasukan', 'Tidak ada data pemasukan pada periode ini.')}`;
}

export function mountHome() {
  const root = document.getElementById('root');
  root.querySelectorAll('[data-pocket-id]').forEach((el) => {
    el.onclick = () => openPocketDetail(el.dataset.pocketId);
  });
  root.querySelectorAll('[data-goal-id]').forEach((el) => {
    el.onclick = () => openGoalDetail(el.dataset.goalId);
  });
  root.querySelectorAll('[data-card-id]').forEach((el) => {
    el.onclick = () => openCardDetail(el.dataset.cardId);
  });
  root.querySelectorAll('[data-money-tab]').forEach((el) => {
    el.onclick = () => { S().moneyTab = el.dataset.moneyTab; };
  });
  root.querySelectorAll('[data-tx-id]').forEach((el) => {
    el.onclick = () => openTransactionDetail(el.dataset.txId);
  });
  if (S().homeTab !== 'analytics') return;

  const { from, to } = rangeBounds(S().range, S().customRange);
  const tx = S().transactions;
  const granularity = S().range === 'year' ? 'year' : S().range === 'week' ? 'week' : 'month';
  const series = chartSeries(tx, from, to, granularity);
  const bal = balanceSeries(S().pockets, tx, from, to, granularity);
  const grid = getComputedStyle(document.body).getPropertyValue('--border').trim() || '#ECEEF2';
  const text = getComputedStyle(document.body).getPropertyValue('--muted').trim() || '#8A9099';
  const accent = getComputedStyle(document.body).getPropertyValue('--primary').trim() || '#2563EB';
  const accentSoft = getComputedStyle(document.body).getPropertyValue('--primary-soft').trim() || 'rgba(37,99,235,.12)';

  drawChart('cashflow-chart', {
    type: 'bar',
    data: {
      labels: series.labels,
      datasets: [
        { label: 'Pemasukan', data: series.income, backgroundColor: '#16A36A', borderRadius: 5, maxBarThickness: 18 },
        { label: 'Pengeluaran', data: series.expense, backgroundColor: '#E05252', borderRadius: 5, maxBarThickness: 18 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatIDR(BigInt(Math.round(c.parsed.y)))}` } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, maxTicksLimit: 12, font: { size: 10 } } },
        y: { beginAtZero: true, grid: { color: grid }, ticks: { color: text, font: { size: 10 }, callback: (v) => formatIDR(BigInt(Math.round(v))) } }
      }
    }
  });

  drawChart('balance-chart', {
    type: 'line',
    data: {
      labels: bal.labels,
      datasets: [{ label: 'Saldo kas', data: bal.values, borderColor: accent, backgroundColor: accentSoft, fill: true, tension: .3, pointRadius: 0, borderWidth: 2 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `Saldo: ${formatIDR(BigInt(Math.round(c.parsed.y)))}` } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: text, maxTicksLimit: 8, font: { size: 10 } } },
        y: { grid: { color: grid }, ticks: { color: text, font: { size: 10 }, callback: (v) => formatIDR(BigInt(Math.round(v))) } }
      }
    }
  });
}

export function openCustomRange() {
  const c = S().customRange || {};
  const html = `
    <div class="sheet-head"><div><h2>Rentang kustom</h2><p>Pilih tanggal mulai dan akhir.</p></div></div>
    <form>
      <div class="field-row">
        <div class="field"><label>Dari</label><input class="input" type="date" name="from" value="${c.from || ''}" required></div>
        <div class="field"><label>Sampai</label><input class="input" type="date" name="to" value="${c.to || ''}" required></div>
      </div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Terapkan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      const form = content.querySelector('form');
      form.onsubmit = (e) => {
        e.preventDefault();
        const from = form.from.value;
        const to = form.to.value;
        if (!from || !to) return;
        if (new Date(from) > new Date(to)) {
          content.querySelector('[data-error]').textContent = 'Tanggal mulai harus sebelum tanggal akhir.';
          return;
        }
        S().customRange = { from, to };
        S().range = 'custom';
        closeSheet();
        appCtx.refresh();
      };
    }
  });
}
