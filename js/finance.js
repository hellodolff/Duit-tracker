import { UNITS_SCALE } from './config.js';
import { roundDiv, dateKey } from './utils.js';

const big = (v) => BigInt(v ?? 0);

function cashDelta(tx) {
  const amount = big(tx.amount);
  switch (tx.type) {
    case 'income':
    case 'debt_disburse':
    case 'receivable_payment':
    case 'invest_sell':
      return { [tx.pocket_id]: amount };
    case 'expense':
    case 'debt_payment':
    case 'receivable_disburse':
    case 'invest_buy':
    case 'card_payment':
      return { [tx.pocket_id]: -amount };
    case 'transfer':
      return { [tx.pocket_id]: -amount, [tx.to_pocket_id]: amount };
    default:
      return {};
  }
}

export function sortedTransactions(transactions) {
  return [...transactions].sort((a, b) => {
    const ta = new Date(a.date || a.created_at).getTime();
    const tb = new Date(b.date || b.created_at).getTime();
    if (ta !== tb) return ta - tb;
    const ca = a.created_at || '';
    const cb = b.created_at || '';
    if (ca !== cb) return ca.localeCompare(cb);
    return String(a.id).localeCompare(String(b.id));
  });
}

export function computePocketBalances(pockets, transactions) {
  const balances = new Map(pockets.map((p) => [p.id, 0n]));
  for (const tx of sortedTransactions(transactions)) {
    for (const [pocketId, delta] of Object.entries(cashDelta(tx))) {
      if (!balances.has(pocketId)) balances.set(pocketId, 0n);
      balances.set(pocketId, balances.get(pocketId) + big(delta));
    }
  }
  return balances;
}

export function projectedBalances(pockets, transactions, candidate, { allowNegative = false, replaceId = null, allocations = [] } = {}) {
  const ledger = computePocketBalances(pockets, transactions.filter((t) => t.id !== replaceId));
  const base = allocations.length ? availableBalances(ledger, allocations) : ledger;
  const delta = cashDelta(candidate);
  for (const [pocketId, change] of Object.entries(delta)) {
    if (!base.has(pocketId)) throw new Error('Wallet sumber atau tujuan tidak ditemukan.');
    const next = base.get(pocketId) + big(change);
    if (next < 0n && !allowNegative) throw new Error('Saldo wallet tidak mencukupi.');
    base.set(pocketId, next);
  }
  return base;
}

export function totalCash(balances) {
  return [...balances.values()].reduce((sum, v) => sum + big(v), 0n);
}

// Total dana yang sudah dialokasikan ke kantong, per wallet.
export function allocatedByWallet(allocations) {
  const totals = new Map();
  for (const allocation of allocations) {
    const sign = allocation.direction === 'withdraw' ? -1n : 1n;
    const walletId = allocation.wallet_id;
    totals.set(walletId, (totals.get(walletId) || 0n) + sign * big(allocation.amount));
  }
  return totals;
}

// Saldo wallet yang belum dialokasikan ke kantong.
export function availableBalances(balances, allocations) {
  const allocated = allocatedByWallet(allocations);
  const available = new Map();
  for (const [walletId, balance] of balances) {
    available.set(walletId, big(balance) - (allocated.get(walletId) || 0n));
  }
  for (const [walletId, amount] of allocated) {
    if (!available.has(walletId)) available.set(walletId, -amount);
  }
  return available;
}

export function totalAllocated(allocations) {
  return [...allocatedByWallet(allocations).values()].reduce((sum, value) => sum + value, 0n);
}

// Saldo tiap kantong = total setoran - total penarikan.
export function goalBalances(goals, allocations) {
  const balances = new Map(goals.map((goal) => [goal.id, 0n]));
  for (const allocation of allocations) {
    const sign = allocation.direction === 'withdraw' ? -1n : 1n;
    const goalId = allocation.goal_id;
    balances.set(goalId, (balances.get(goalId) || 0n) + sign * big(allocation.amount));
  }
  return balances;
}

export function totalGoalTarget(goals) {
  return goals.reduce((sum, goal) => sum + big(goal.target_amount), 0n);
}

// Tagihan kartu = belanja - refund - pembayaran. Belanja kartu tidak menyentuh kas.
export function cardBalances(cards, transactions) {
  const balances = new Map(cards.map((card) => [card.id, 0n]));
  for (const tx of sortedTransactions(transactions)) {
    const cardId = tx.credit_card_id;
    if (!cardId) continue;
    let delta = 0n;
    if (tx.type === 'card_charge') delta = big(tx.amount);
    else if (tx.type === 'card_refund' || tx.type === 'card_payment') delta = -big(tx.amount);
    if (delta === 0n) continue;
    balances.set(cardId, (balances.get(cardId) || 0n) + delta);
  }
  return balances;
}

export function cardAvailableLimit(card, balance) {
  const limit = big(card.limit_amount);
  const left = limit - big(balance);
  if (left <= 0n) return 0n;
  return left > limit ? limit : left;
}

export function totalCardBills(balances) {
  return [...balances.values()].reduce((sum, value) => sum + (big(value) > 0n ? big(value) : 0n), 0n);
}

export function projectedCardBalances(cards, transactions, candidate, { replaceId = null } = {}) {
  const rows = transactions.filter((t) => t.id !== replaceId);
  rows.push(candidate);
  return cardBalances(cards, rows);
}

export function goalPct(balance, target) {
  const value = big(balance);
  const goal = big(target);
  if (goal <= 0n) return 0;
  const pct = Number((value * 100n) / goal);
  return Math.max(0, Math.min(100, pct));
}

export function monthsUntil(targetDate, now = new Date()) {
  if (!targetDate) return 0;
  const target = new Date(targetDate);
  if (Number.isNaN(target.getTime()) || target.getTime() < now.getTime()) return 0;
  const months = (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth());
  return Math.max(1, months);
}

// Saran setoran bulanan agar target tercapai tepat waktu. Null bila tanpa target tanggal.
export function goalMonthlySuggestion(goal, balance, now = new Date()) {
  const remaining = big(goal.target_amount) - big(balance);
  if (remaining <= 0n) return 0n;
  const months = monthsUntil(goal.target_date, now);
  if (!months) return 0n;
  const divisor = BigInt(months);
  return (remaining + divisor - 1n) / divisor;
}

export function debtRemaining(debt, payments = []) {
  const paid = payments.filter((p) => p.debt_id === debt.id).reduce((s, p) => s + big(p.amount), 0n);
  const left = big(debt.principal) - paid;
  return left > 0n ? left : 0n;
}

export function receivableRemaining(receivable, payments = []) {
  const paid = payments.filter((p) => p.receivable_id === receivable.id).reduce((s, p) => s + big(p.amount), 0n);
  const left = big(receivable.principal) - paid;
  return left > 0n ? left : 0n;
}

export function replayInvestments(investmentTransactions) {
  const positions = new Map();
  for (const tx of sortedTransactions(investmentTransactions)) {
    const id = tx.investment_id;
    if (!positions.has(id)) positions.set(id, { unitsScaled: 0n, costBasis: 0n, realized: 0n });
    const pos = positions.get(id);
    const units = big(tx.units_scaled);
    const amount = big(tx.amount);
    if (tx.type === 'buy') {
      pos.unitsScaled += units;
      pos.costBasis += amount;
    } else if (tx.type === 'sell') {
      if (units <= 0n || pos.unitsScaled <= 0n) continue;
      const sold = units > pos.unitsScaled ? pos.unitsScaled : units;
      const ratio = roundDiv(pos.costBasis * sold, pos.unitsScaled);
      pos.realized += big(tx.amount ?? roundDiv(amount * sold, units)) - ratio;
      pos.costBasis -= ratio;
      pos.unitsScaled -= sold;
    }
  }
  for (const pos of positions.values()) {
    pos.avgCost = pos.unitsScaled > 0n ? roundDiv(pos.costBasis, pos.unitsScaled) : 0n;
  }
  return positions;
}

export function investmentMetrics(position, currentPrice) {
  const pos = position || { unitsScaled: 0n, costBasis: 0n, realized: 0n, avgCost: 0n };
  const price = big(currentPrice);
  const marketValue = roundDiv(pos.unitsScaled * price, UNITS_SCALE);
  const unrealized = marketValue - pos.costBasis;
  const cost = Number(pos.costBasis);
  const returnPct = cost ? (Number(unrealized) / Math.abs(cost)) * 100 : 0;
  return { marketValue, unrealized, realized: pos.realized, returnPct, ...pos };
}

export function inPeriod(tx, from, to) {
  const t = new Date(tx.date || tx.created_at).getTime();
  return t >= from.getTime() && t <= to.getTime();
}

export function cashFlow(transactions, from, to) {
  let income = 0n;
  let expense = 0n;
  for (const tx of transactions) {
    if (!inPeriod(tx, from, to)) continue;
    if (tx.type === 'income') income += big(tx.amount);
    if (tx.type === 'expense') expense += big(tx.amount);
  }
  return { income, expense, net: income - expense };
}

export function breakdown(transactions, type, from, to, categories = []) {
  const totals = new Map();
  for (const tx of transactions) {
    if (tx.type !== type || !inPeriod(tx, from, to)) continue;
    const key = tx.category_id || 'uncategorized';
    totals.set(key, (totals.get(key) || 0n) + big(tx.amount));
  }
  const grand = [...totals.values()].reduce((s, v) => s + v, 0n);
  return [...totals.entries()]
    .map(([id, amount]) => {
      const custom = categories.find((c) => c.id === id);
      return {
        id,
        name: custom?.name || id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
        amount,
        pct: grand ? Math.round((Number(amount) / Number(grand)) * 100) : 0
      };
    })
    .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0));
}

function bucketConfig(transactions, from, to, granularity) {
  const labels = [];
  const keys = [];
  if (granularity === 'year') {
    for (let m = 0; m < 12; m++) {
      const d = new Date(from.getFullYear(), m, 1);
      labels.push(['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][m]);
      keys.push(`${d.getFullYear()}-${String(m + 1).padStart(2, '0')}`);
    }
    return { labels, keys, keyOf: (tx) => {
      const d = new Date(tx.date || tx.created_at);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    } };
  }
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  while (cursor <= end) {
    keys.push(dateKey(cursor));
    labels.push(granularity === 'week' ? dayNames[(cursor.getDay() + 6) % 7] : String(cursor.getDate()));
    cursor.setDate(cursor.getDate() + 1);
  }
  return { labels, keys, keyOf: (tx) => dateKey(tx.date || tx.created_at) };
}

export function chartSeries(transactions, from, to, granularity = 'month') {
  const cfg = bucketConfig(transactions, from, to, granularity);
  const income = new Array(cfg.keys.length).fill(0);
  const expense = new Array(cfg.keys.length).fill(0);
  for (const tx of transactions) {
    if (!inPeriod(tx, from, to)) continue;
    if (tx.type !== 'income' && tx.type !== 'expense') continue;
    const idx = cfg.keys.indexOf(cfg.keyOf(tx));
    if (idx < 0) continue;
    if (tx.type === 'income') income[idx] += Number(tx.amount);
    else expense[idx] += Number(tx.amount);
  }
  return { labels: cfg.labels, income, expense };
}

export function balanceSeries(pockets, transactions, from, to, granularity = 'month') {
  const cfg = bucketConfig(transactions, from, to, granularity);
  let running = totalCash(computePocketBalances(pockets, transactions.filter((t) => !inPeriod(t, from, to))));
  const values = [];
  for (const key of cfg.keys) {
    for (const tx of transactions) {
      if (!inPeriod(tx, from, to) || cfg.keyOf(tx) !== key) continue;
      for (const delta of Object.values(cashDelta(tx))) running += big(delta);
    }
    values.push(Number(running));
  }
  return { labels: cfg.labels, values };
}

// Nilai portofolio pada tiap titik periode, dihitung dari unit yang dimiliki
// dan harga terakhir yang tercatat di ledger investasi (tanpa harga karangan).
export function investmentValueSeries(investmentTx, investments, from, to, granularity = 'year') {
  const cfg = bucketConfig(investmentTx, from, to, granularity);
  const grouped = new Map();
  for (const tx of sortedTransactions(investmentTx)) {
    if (!grouped.has(tx.investment_id)) grouped.set(tx.investment_id, []);
    grouped.get(tx.investment_id).push(tx);
  }
  const values = [];
  for (const key of cfg.keys) {
    const [y, m, d] = key.split('-').map(Number);
    const point = d
      ? new Date(y, m - 1, d, 23, 59, 59, 999)
      : new Date(y, m, 0, 23, 59, 59, 999);
    let total = 0n;
    for (const inv of investments) {
      let units = 0n;
      let price = 0n;
      for (const tx of grouped.get(inv.id) || []) {
        if (new Date(tx.date || tx.created_at) > point) break;
        if (tx.type === 'buy') units += big(tx.units_scaled);
        else if (tx.type === 'sell') units -= big(tx.units_scaled);
        price = big(tx.price);
      }
      if (units > 0n && price > 0n) total += roundDiv(units * price, UNITS_SCALE);
    }
    values.push(Number(total));
  }
  return { labels: cfg.labels, values };
}

// `investments` items must already carry their replayed `position` from the caller.
export function netWorth({
  cash, investments, debts, debtPayments, receivables, receivablePayments, cardBills = []
}) {
  let assetValue = 0n;
  for (const item of investments) {
    const position = item.position;
    if (position) assetValue += investmentMetrics(position, item.current_price).marketValue;
  }
  const debtTotal = debts.reduce((s, d) => s + debtRemaining(d, debtPayments), 0n);
  const receivableTotal = receivables.reduce((s, r) => s + receivableRemaining(r, receivablePayments), 0n);
  const cardTotal = cardBills.reduce((s, value) => s + (big(value) > 0n ? big(value) : 0n), 0n);
  return {
    cash: big(cash),
    investments: assetValue,
    debts: debtTotal,
    receivables: receivableTotal,
    cardBills: cardTotal,
    total: big(cash) + assetValue + receivableTotal - debtTotal - cardTotal
  };
}
