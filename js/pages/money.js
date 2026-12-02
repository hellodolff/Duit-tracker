import { appCtx, header, sectionHead, emptyState, iconBox } from '../ui.js';
import {
  computePocketBalances, totalCash, allocatedByWallet, availableBalances,
  goalBalances, totalGoalTarget, goalPct, goalMonthlySuggestion,
  cardBalances, cardAvailableLimit, totalCardBills
} from '../finance.js';
import { formatIDR, formatDate, escapeHtml, icon } from '../utils.js';
import { openPocketDetail, openGoalDetail, openCardDetail } from '../forms.js';

const S = () => appCtx.state;

function moneySnapshot() {
  const ledger = computePocketBalances(S().pockets, S().transactions);
  const balances = goalBalances(S().goals, S().goalAllocations);
  const cards = cardBalances(S().creditCards, S().transactions);
  return {
    ledger,
    cash: totalCash(ledger),
    available: availableBalances(ledger, S().goalAllocations),
    allocated: allocatedByWallet(S().goalAllocations),
    goals: balances,
    goalTotal: [...balances.values()].reduce((sum, value) => sum + value, 0n),
    targetTotal: totalGoalTarget(S().goals),
    cards,
    cardBills: totalCardBills(cards),
    cardLimits: S().creditCards.reduce((sum, card) => sum + cardAvailableLimit(card, cards.get(card.id) || 0n), 0n)
  };
}

function tabsHtml() {
  return `<div class="segmented" role="tablist" aria-label="Uang">
    <button class="${S().moneyTab === 'wallet' ? 'active' : ''}" data-action="money-tab" data-tab="wallet" role="tab" aria-selected="${S().moneyTab === 'wallet'}">Wallet</button>
    <button class="${S().moneyTab === 'goals' ? 'active' : ''}" data-action="money-tab" data-tab="goals" role="tab" aria-selected="${S().moneyTab === 'goals'}">Kantong</button>
    <button class="${S().moneyTab === 'cards' ? 'active' : ''}" data-action="money-tab" data-tab="cards" role="tab" aria-selected="${S().moneyTab === 'cards'}">Kartu</button>
  </div>`;
}

function walletHtml(snapshot) {
  const rows = S().pockets.map((wallet) => {
    const balance = snapshot.ledger.get(wallet.id) || 0n;
    const available = snapshot.available.get(wallet.id) || 0n;
    const allocated = snapshot.allocated.get(wallet.id) || 0n;
    return `<div class="list-row clickable" data-wallet-id="${wallet.id}" role="button" tabindex="0">
      <div class="icon-box" style="background:${escapeHtml(wallet.color)}1A;color:${escapeHtml(wallet.color)}">${icon(wallet.icon || 'wallet')}</div>
      <div class="row-main">
        <div class="row-title">${escapeHtml(wallet.name)}</div>
        <div class="row-sub">Tersedia ${formatIDR(available)}${allocated > 0n ? ` · Dialokasikan ${formatIDR(allocated)}` : ''}</div>
      </div>
      <div class="row-end"><div class="row-amount">${formatIDR(balance)}</div></div>
      <span class="row-chevron">${icon('chevron-right')}</span>
    </div>`;
  }).join('');

  return `
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('wallet')} Total kas</div><div class="stat-value" data-testid="total-cash">${formatIDR(snapshot.cash)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('circle-check-big')} Dana tersedia</div><div class="stat-value">${formatIDR([...snapshot.available.values()].reduce((sum, value) => sum + value, 0n))}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('piggy-bank')} Dialokasikan</div><div class="stat-value">${formatIDR(snapshot.goalTotal)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Jumlah wallet</div><div class="stat-value">${S().pockets.length}</div></div>
    </div>
    ${sectionHead('Daftar wallet', `<button class="section-link" data-action="add-wallet">${icon('plus')} Buat</button>`)}
    ${S().pockets.length ? `<div class="card">${rows}</div>`
      : emptyState('wallet', 'Belum ada wallet', 'Wallet menyimpan uang yang benar-benar kamu miliki, misalnya rekening bank atau dompet tunai.', `<button class="btn btn-primary" data-action="add-wallet">${icon('plus')} Buat wallet pertama</button>`)}
    <div class="form-actions" style="margin-top:16px">
      <button class="btn btn-primary" data-action="transfer">${icon('arrow-left-right')} Transfer saldo</button>
      <button class="btn btn-outline" data-action="add-wallet">${icon('plus')} Wallet baru</button>
    </div>`;
}

function goalHtml(snapshot) {
  const rows = S().goals.map((goal) => {
    const balance = snapshot.goals.get(goal.id) || 0n;
    const target = BigInt(goal.target_amount || 0);
    const pct = goalPct(balance, target);
    const monthly = goalMonthlySuggestion(goal, balance);
    const hint = goal.target_date
      ? `${formatDate(goal.target_date, S().user.date_format)}${monthly > 0n ? ` · saran ${formatIDR(monthly)}/bulan` : ''}`
      : 'Tanpa tenggat';
    return `<div class="list-row clickable" data-goal-id="${goal.id}" role="button" tabindex="0">
      <div class="icon-box" style="background:${escapeHtml(goal.color)}1A;color:${escapeHtml(goal.color)}">${icon(goal.icon || 'piggy-bank')}</div>
      <div class="row-main">
        <div class="row-title">${escapeHtml(goal.name)}</div>
        <div class="row-sub">${hint}</div>
        <div class="progress" style="margin-top:6px"><span style="width:${pct}%;background:${escapeHtml(goal.color)}"></span></div>
        <div class="progress-label"><span>${pct}%</span><span class="tabular">${formatIDR(balance)} / ${formatIDR(target)}</span></div>
      </div>
      <span class="row-chevron">${icon('chevron-right')}</span>
    </div>`;
  }).join('');

  return `
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('target')} Total target</div><div class="stat-value">${formatIDR(snapshot.targetTotal)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('piggy-bank')} Sudah terkumpul</div><div class="stat-value">${formatIDR(snapshot.goalTotal)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('circle-check-big')} Dana tersedia</div><div class="stat-value">${formatIDR([...snapshot.available.values()].reduce((sum, value) => sum + value, 0n))}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Jumlah kantong</div><div class="stat-value">${S().goals.length}</div></div>
    </div>
    ${sectionHead('Kantong masa depan', `<button class="section-link" data-action="add-goal">${icon('plus')} Buat</button>`)}
    ${S().goals.length ? `<div class="card">${rows}</div>`
      : emptyState('piggy-bank', 'Belum ada kantong', 'Kantong adalah rencana dana masa depan seperti dana darurat atau tabungan berikutnya. Isi kantong memakai saldo wallet tanpa mengubah total kas.', `<button class="btn btn-primary" data-action="add-goal">${icon('plus')} Buat kantong pertama</button>`)}
    <div class="form-actions" style="margin-top:16px">
      <button class="btn btn-primary" data-action="add-goal">${icon('plus')} Kantong baru</button>
    </div>`;
}

function cardHtml(snapshot) {
  const tiles = S().creditCards.map((card) => {
    const bill = snapshot.cards.get(card.id) || 0n;
    const available = cardAvailableLimit(card, bill);
    const last4 = card.last4 ? ` ···· ${escapeHtml(card.last4)}` : '';
    return `<div class="credit-card clickable" data-card-id="${card.id}" role="button" tabindex="0" style="background:linear-gradient(135deg,${escapeHtml(card.color)},#0F172A)">
      <div class="cc-top">
        <div class="cc-name">${escapeHtml(card.name)}${last4}</div>
        ${icon(card.icon || 'credit-card')}
      </div>
      <div class="cc-bill-label">Tagihan berjalan</div>
      <div class="cc-bill">${formatIDR(bill)}</div>
      <div class="cc-foot"><span>Limit tersedia ${formatIDR(available)}</span><span>${card.due_day ? `Jatuh tempo tgl ${card.due_day}` : 'Tanpa jatuh tempo'}</span></div>
    </div>`;
  }).join('');

  return `
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('credit-card')} Total tagihan</div><div class="stat-value" data-testid="total-card-bill">${formatIDR(snapshot.cardBills)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('circle-check-big')} Limit tersedia</div><div class="stat-value">${formatIDR(snapshot.cardLimits)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Jumlah kartu</div><div class="stat-value">${S().creditCards.length}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('wallet')} Total kas</div><div class="stat-value" data-testid="total-cash">${formatIDR(snapshot.cash)}</div></div>
    </div>
    ${sectionHead('Kartu kredit', `<button class="section-link" data-action="add-card">${icon('plus')} Tambah</button>`)}
    ${S().creditCards.length ? tiles
      : emptyState('credit-card', 'Belum ada kartu kredit', 'Kartu kredit mencatat kewajiban belanja. Saldo wallet baru berkurang saat tagihan dibayar.', `<button class="btn btn-primary" data-action="add-card">${icon('plus')} Tambah kartu pertama</button>`)}
    <div class="card card-pad" style="margin-top:12px">
      <div class="row-sub">Belanja kartu tidak mengubah total kas. Saat tagihan dibayar dari wallet, kas berkurang dan tagihan ikut turun.</div>
    </div>
    <div class="form-actions" style="margin-top:16px">
      <button class="btn btn-primary" data-action="add-card">${icon('plus')} Kartu baru</button>
      <button class="btn btn-outline" data-action="money-tab" data-tab="wallet">${icon('wallet')} Lihat wallet</button>
    </div>`;
}

export function renderMoney() {
  const snapshot = moneySnapshot();
  return `
    ${header('Uang', `${S().pockets.length} wallet · ${S().goals.length} kantong · ${S().creditCards.length} kartu`)}
    ${tabsHtml()}
    ${S().moneyTab === 'goals' ? goalHtml(snapshot) : S().moneyTab === 'cards' ? cardHtml(snapshot) : walletHtml(snapshot)}`;
}

export function mountMoney() {
  document.querySelectorAll('[data-wallet-id]').forEach((el) => {
    el.onclick = () => openPocketDetail(el.dataset.walletId);
  });
  document.querySelectorAll('[data-goal-id]').forEach((el) => {
    el.onclick = () => openGoalDetail(el.dataset.goalId);
  });
  document.querySelectorAll('[data-card-id]').forEach((el) => {
    el.onclick = () => openCardDetail(el.dataset.cardId);
  });
}
