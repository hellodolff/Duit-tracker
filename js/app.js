import { db } from './db.js';
import { backfillInstallmentDueDates } from './finance.js';
import { auth } from './auth.js';
import { AUTH_ENABLED, MODE, APP_NAME } from './config.js';
import { appCtx, destroyCharts, refreshAfterRender } from './ui.js';
import { escapeHtml, icon, refreshIcons, openSheet, closeSheet, toast } from './utils.js';
import { renderHome, mountHome, openCustomRange } from './pages/home.js';
import { renderTransactions, mountTransactions } from './pages/transactions.js';
import { renderMoney, mountMoney } from './pages/money.js';
import { renderInvestments, mountInvestments, openAllPrices, unmountInvestments } from './pages/investments.js';
import { renderProfile, mountProfile, applyTheme } from './pages/profile.js';
import {
  openSimpleTransaction, openTransferForm, openDebtForm, openReceivableForm, openPocketForm,
  openGoalForm, openGoalAllocationForm, openCardForm, openCardChargeForm, openCardPaymentForm
} from './forms.js';
import { openInvestmentForm } from './investment-forms.js';

const state = {
  user: null,
  pockets: [], transactions: [], categories: [], debts: [], receivables: [],
  debtPayments: [], receivablePayments: [], investments: [], investmentTx: [], pocketTransfers: [],
  goals: [], goalAllocations: [], creditCards: [], cardInstallments: [], cardInstallmentEntries: [],
  moneyTab: 'wallet',
  homeTab: 'summary',
  range: 'month',
  customRange: { from: '', to: '' },
  txFilters: { search: '', type: 'all', category: '', pocket: '', date_from: '', date_to: '', sort: 'newest' },
  txPage: 1,
  txCalMonth: ''
};
appCtx.state = state;

const root = () => document.getElementById('root');
let authMode = 'signin';
let guestOnboarded = false;

async function loadData() {
  const safe = (promise) => promise.catch(() => []);
  const [
    pockets, transactions, categories, debts, receivables, debtPayments, receivablePayments,
    investments, investmentTransactions, pocketTransfers, goals, goalAllocations, creditCards,
    cardInstallments, cardInstallmentEntries
  ] = await Promise.all([
    db.getAll('pockets'), db.getAll('transactions'), db.getAll('categories'), db.getAll('debts'),
    db.getAll('receivables'), db.getAll('debt_payments'), db.getAll('receivable_payments'),
    db.getAll('investments'), db.getAll('investment_transactions'), db.getAll('pocket_transfers'),
    safe(db.getAll('savings_goals')), safe(db.getAll('goal_allocations')), safe(db.getAll('credit_cards')),
    safe(db.getAll('card_installments')), safe(db.getAll('card_installment_entries'))
  ]);

  const scheduleUpdates = backfillInstallmentDueDates(cardInstallments, cardInstallmentEntries, creditCards);
  let scheduledEntries = cardInstallmentEntries;
  if (scheduleUpdates.length) {
    const updatesById = new Map(scheduleUpdates.map((entry) => [entry.id, entry]));
    scheduledEntries = cardInstallmentEntries.map((entry) => updatesById.get(entry.id) || entry);
    await Promise.all(scheduleUpdates.map((entry) => db.update(
      'card_installment_entries', entry.id, { due_date: entry.due_date }
    )));
  }

  Object.assign(state, {
    pockets: pockets.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))),
    transactions, categories, debts, receivables, debtPayments, receivablePayments,
    investments, investmentTx: investmentTransactions, pocketTransfers,
    goals: goals.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))),
    goalAllocations,
    creditCards: creditCards.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))),
    cardInstallments: cardInstallments.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))),
    cardInstallmentEntries: scheduledEntries.sort((a, b) => {
      const due = String(a.due_date || '').localeCompare(String(b.due_date || ''));
      return due || Number(a.sequence || 0) - Number(b.sequence || 0);
    })
  });
}

async function refresh() {
  try {
    const user = await auth.currentUser();
    state.user = user;
    if (!user) return renderAuth();
    applyTheme(user.theme);
    await loadData();
    render();
    if (!AUTH_ENABLED && !state.pockets.length && !guestOnboarded) {
      guestOnboarded = true;
      toast('Buat wallet pertama untuk mulai mencatat.', 'success');
      openPocketForm();
    }
  } catch (err) {
    renderFatal(err);
  }
}
appCtx.refresh = refresh;

function currentPage() {
  const raw = location.hash.replace('#', '') || 'home';
  const name = raw === 'pockets' ? 'money' : raw;
  return ['home', 'transactions', 'money', 'investments', 'profile'].includes(name) ? name : 'home';
}

function render() {
  if (!state.user) return renderAuth();
  if (currentPage() !== 'investments') unmountInvestments?.();
  destroyCharts();
  const page = currentPage();
  const pages = {
    home: [renderHome, mountHome],
    transactions: [renderTransactions, mountTransactions],
    money: [renderMoney, mountMoney],
    investments: [renderInvestments, mountInvestments],
    profile: [renderProfile, mountProfile]
  };
  const [renderPage, mountPage] = pages[page];
  root().innerHTML = `<div class="page">${renderPage()}</div>`;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === page);
    if (el.dataset.nav === page) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  document.getElementById('bottom-nav').hidden = false;
  document.getElementById('fab').hidden = false;
  refreshIcons(root());
  mountPage();
  refreshAfterRender(root());
  root().querySelector('.page')?.scrollTo({ top: 0, behavior: 'instant' });
}

function renderAuth() {
  destroyCharts();
  document.getElementById('bottom-nav').hidden = true;
  document.getElementById('fab').hidden = true;
  const isSignup = authMode === 'signup';
  root().innerHTML = `
    <div class="page page-auth">
      <div class="auth-brand">
        <div class="auth-logo">Rp</div>
        <div><h1>${APP_NAME}</h1><p>Keuangan pribadi yang jujur dan akurat.</p></div>
      </div>
      <div class="auth-card">
        <div class="segmented">
          <button class="${!isSignup ? 'active' : ''}" data-action="auth-mode" data-mode="signin">Masuk</button>
          <button class="${isSignup ? 'active' : ''}" data-action="auth-mode" data-mode="signup">Daftar</button>
        </div>
        <form id="auth-form">
          ${isSignup ? `<div class="field"><label>Nama lengkap</label><input class="input" name="name" maxlength="50" required autocomplete="name" placeholder="Nama kamu"></div>` : ''}
          <div class="field"><label>Email</label><input class="input" name="email" type="email" required autocomplete="email" placeholder="nama@email.com"></div>
          <div class="field"><label>Kata sandi</label><input class="input" name="password" type="password" required minlength="8" autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="Minimal 8 karakter"></div>
          <div class="form-error" data-error></div>
          <button type="submit" class="btn btn-primary btn-block">${isSignup ? 'Buat akun' : 'Masuk'}</button>
        </form>
      </div>
      <p class="auth-note">${MODE === 'supabase'
        ? 'Akun dan data disimpan aman di Supabase.'
        : 'Mode lokal: data dan akun tersimpan hanya di perangkat ini. Kata sandi di-hash dengan PBKDF2.'}</p>
    </div>`;
  refreshIcons(root());
  const form = document.getElementById('auth-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const error = form.querySelector('[data-error]');
    error.textContent = '';
    const button = form.querySelector('button[type="submit"]');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Memproses…';
    try {
      const data = new FormData(form);
      const payload = {
        email: data.get('email'),
        password: data.get('password'),
        ...(isSignup ? { name: data.get('name') } : {})
      };
      const user = isSignup ? await auth.signUp(payload) : await auth.signIn(payload);
      state.user = await auth.currentUser() || user;
      applyTheme(state.user.theme);
      await loadData();
      render();
      if (isSignup && !state.pockets.length) {
        toast('Akun dibuat. Sekarang buat wallet pertama.', 'success');
        openPocketForm();
      }
    } catch (err) {
      error.textContent = err.message || 'Gagal masuk. Coba lagi.';
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };
}

function renderFatal(err) {
  root().innerHTML = `
    <div class="page">
      <div class="empty" style="margin-top:20dvh">
        <div class="icon-box">${icon('circle-alert')}</div>
        <h3>Aplikasi menemukan masalah</h3>
        <p>${escapeHtml(err?.message || 'Terjadi kesalahan tak terduga.')}</p>
        <button class="btn btn-primary" data-action="reload">${icon('rotate-ccw')} Muat ulang</button>
      </div>
    </div>`;
  refreshIcons(root());
}

function openQuickActions() {
  const actions = [
    { label: 'Pemasukan', iconName: 'arrow-down-left', action: 'add-income', tone: 'success' },
    { label: 'Pengeluaran', iconName: 'arrow-up-right', action: 'add-expense', tone: 'danger' },
    { label: 'Transfer', iconName: 'arrow-left-right', action: 'transfer', tone: 'primary' },
    { label: 'Utang', iconName: 'hand-coins', action: 'add-debt', tone: 'warning' },
    { label: 'Piutang', iconName: 'handshake', action: 'add-receivable', tone: 'violet' },
    { label: 'Investasi', iconName: 'chart-no-axes-combined', action: 'add-investment', tone: 'primary' }
  ];
  if (state.creditCards.length) {
    actions.push({ label: 'Belanja kartu', iconName: 'credit-card', action: 'add-card-charge', tone: 'primary' });
    if (state.creditCards.length === 1) {
      actions.push({ label: 'Bayar kartu', iconName: 'circle-check-big', action: 'pay-card', tone: 'warning' });
    }
  }
  openSheet(`
    <div class="sheet-head"><div><h2>Tambah catatan</h2><p>Pilih jenis transaksi yang ingin dicatat.</p></div></div>
    <div class="card">${actions.map((a) => `
      <div class="list-row clickable" data-action="${a.action}">
        <div class="icon-box ${a.tone}">${icon(a.iconName)}</div>
        <div class="row-main"><div class="row-title">${a.label}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`).join('')}</div>`);
}

const actions = {
  'close-sheet': () => closeSheet(),
  'reload': () => location.reload(),
  'auth-mode': (el) => { authMode = el.dataset.mode; renderAuth(); },
  'add-income': () => openSimpleTransaction('income'),
  'add-expense': () => openSimpleTransaction('expense'),
  'add-debt': () => openDebtForm(),
  'add-receivable': () => openReceivableForm(),
  'add-wallet': () => openPocketForm(),
  'add-pocket': () => openPocketForm(),
  'add-goal': () => openGoalForm(),
  'add-card': () => openCardForm(),
  'add-card-charge': () => openCardChargeForm(null, null, 'card_charge'),
  'pay-card': () => state.creditCards[0] && openCardPaymentForm(state.creditCards[0].id),
  'allocate-goal': (el) => openGoalAllocationForm(el.dataset.id, 'deposit'),
  'withdraw-goal': (el) => openGoalAllocationForm(el.dataset.id, 'withdraw'),
  'money-tab': (el) => { state.moneyTab = el.dataset.tab; render(); },
  'transfer': () => openTransferForm(),
  'add-investment': () => openInvestmentForm(),
  'invest-price-all': () => openAllPrices(),
  'home-tab': (el) => { state.homeTab = el.dataset.tab; render(); },
  'set-range': (el) => {
    if (el.dataset.range === 'custom') return openCustomRange();
    state.range = el.dataset.range;
    render();
  }
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el) return;
  const handler = actions[el.dataset.action];
  if (!handler) return;
  event.preventDefault();
  handler(el);
});

document.getElementById('fab').addEventListener('click', openQuickActions);
document.getElementById('nav-add')?.addEventListener('click', openQuickActions);
window.addEventListener('hashchange', () => { if (state.user) render(); });

async function boot() {
  try {
    await db.init();
    await refresh();
    const secureContext = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
    if ('serviceWorker' in navigator && secureContext) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch (err) {
    renderFatal(err);
  }
}

boot();
