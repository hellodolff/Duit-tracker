import { UNITS_SCALE } from './config.js';
import { roundDiv, dateKey, isoDate } from './utils.js';

const big = (v) => BigInt(v ?? 0);

function cashDelta(tx) {
  const amount = big(tx.amount);
  switch (tx.type) {
    case 'income':
    case 'debt_disburse':
    case 'receivable_payment':
    case 'invest_sell':
    case 'adjustment_in':
      return { [tx.pocket_id]: amount };
    case 'expense':
    case 'debt_payment':
    case 'receivable_disburse':
    case 'invest_buy':
    case 'card_payment':
    case 'card_installment_payment':
    case 'adjustment_out':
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

export function cardAvailableLimit(card, balance, installmentPrincipal = 0n) {
  const limit = big(card.limit_amount);
  const regular = big(balance) > 0n ? big(balance) : 0n;
  const left = limit - regular - big(installmentPrincipal);
  if (left <= 0n) return 0n;
  return left > limit ? limit : left;
}

export function totalCardBills(balances) {
  return [...balances.values()].reduce((sum, value) => sum + (big(value) > 0n ? big(value) : 0n), 0n);
}

const cardDelta = (tx) => {
  if (tx.type === 'card_charge') return big(tx.amount);
  if (tx.type === 'card_refund' || tx.type === 'card_payment') return -big(tx.amount);
  return 0n;
};

function dayInMonth(year, month, day) {
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, last), 12, 0, 0, 0);
}

// Siklus kartu: cetak tgl `statementDay`, periode dari cetak bulan lalu sampai
// sehari sebelum cetak, jatuh tempo `dueDay` setelah cetak. Null bila belum diatur.
export function statementCycle(asOf = new Date(), statementDay, dueDay) {
  const statement = Number(statementDay);
  const due = Number(dueDay);
  if (!statementDay || !dueDay || !Number.isInteger(statement) || !Number.isInteger(due)
    || statement < 1 || statement > 28 || due < 1 || due > 28) return null;
  const today = asOf instanceof Date ? asOf : new Date(asOf);
  let close = dayInMonth(today.getFullYear(), today.getMonth(), statement);
  if (isoDate(close) > isoDate(today)) {
    close = dayInMonth(today.getFullYear(), today.getMonth() - 1, statement);
  }
  const start = dayInMonth(close.getFullYear(), close.getMonth() - 1, statement);
  const end = dayInMonth(close.getFullYear(), close.getMonth(), statement - 1);
  let dueDate = dayInMonth(close.getFullYear(), close.getMonth(), due);
  if (due <= statement) dueDate = dayInMonth(close.getFullYear(), close.getMonth() + 1, due);
  return {
    close: isoDate(close),
    periodStart: isoDate(start),
    periodEnd: isoDate(end),
    dueDate: isoDate(dueDate),
    nextClose: isoDate(dayInMonth(close.getFullYear(), close.getMonth() + 1, statement))
  };
}

// Pembayaran cicilan tidak mengubah tagihan reguler. Status lunas dihitung dari
// transaksi `card_installment_payment` yang menunjuk ke id jadwal angsuran.
export function installmentPaymentsByEntry(transactions) {
  const paid = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'card_installment_payment' || !tx.ref_id) continue;
    paid.set(tx.ref_id, (paid.get(tx.ref_id) || 0n) + big(tx.amount));
  }
  return paid;
}

export function installmentState(installment, entries, paymentsOrTransactions = [], asOf = new Date()) {
  const paidMap = paymentsOrTransactions instanceof Map
    ? paymentsOrTransactions
    : installmentPaymentsByEntry(paymentsOrTransactions || []);
  const rows = entries
    .filter((entry) => entry.installment_id === installment.id)
    .sort((a, b) => Number(a.sequence) - Number(b.sequence));
  const asOfTime = new Date(asOf).getTime();

  let totalAmount = 0n;
  let totalPrincipal = 0n;
  let paidAmount = 0n;
  let paidCount = 0;
  let remainingAmount = 0n;
  let remainingPrincipal = 0n;
  let dueAmount = 0n;
  let nextDueDate = null;

  const detailed = rows.map((entry) => {
    const amount = big(entry.amount);
    const principal = big(entry.principal_amount);
    const rawPaid = paidMap.get(entry.id) || 0n;
    const paid = rawPaid > amount ? amount : rawPaid < 0n ? 0n : rawPaid;
    const left = amount - paid;
    const paidPrincipal = amount > 0n ? roundDiv(principal * paid, amount) : 0n;
    const leftPrincipal = principal - paidPrincipal > 0n ? principal - paidPrincipal : 0n;

    totalAmount += amount;
    totalPrincipal += principal;
    paidAmount += paid;
    if (left === 0n) paidCount += 1;
    remainingAmount += left;
    remainingPrincipal += leftPrincipal;

    if (left > 0n) {
      const dueTime = new Date(entry.due_date).getTime();
      if (dueTime <= asOfTime) dueAmount += left;
      if (!nextDueDate || dueTime < new Date(nextDueDate).getTime()) nextDueDate = entry.due_date;
    }

    return {
      ...entry,
      paidAmount: paid,
      remainingAmount: left,
      remainingPrincipal: leftPrincipal
    };
  });

  const cancelled = installment.status === 'cancelled';
  return {
    ...installment,
    entries: detailed,
    totalAmount,
    totalPrincipal,
    paidAmount,
    paidCount,
    entryCount: rows.length,
    remainingAmount: cancelled ? 0n : remainingAmount,
    remainingPrincipal: cancelled ? 0n : remainingPrincipal,
    dueAmount: cancelled ? 0n : dueAmount,
    nextDueDate: cancelled || paidCount === rows.length ? null : nextDueDate,
    completed: rows.length > 0 && paidCount === rows.length,
    cancelled
  };
}

export function installmentSummary(installments, entries, transactions, asOf = new Date()) {
  const payments = installmentPaymentsByEntry(transactions);
  const byInstallment = new Map();
  const byCard = new Map();

  for (const installment of installments) {
    const state = installmentState(installment, entries, payments, asOf);
    byInstallment.set(installment.id, state);

    if (!byCard.has(installment.credit_card_id)) {
      byCard.set(installment.credit_card_id, {
        due: 0n,
        remaining: 0n,
        remainingPrincipal: 0n,
        activeCount: 0,
        count: 0,
        nextDueDate: null
      });
    }
    const card = byCard.get(installment.credit_card_id);
    card.due += state.dueAmount;
    card.remaining += state.remainingAmount;
    card.remainingPrincipal += state.remainingPrincipal;
    card.count += 1;
    if (!state.cancelled && !state.completed) card.activeCount += 1;
    if (state.nextDueDate && (!card.nextDueDate
      || new Date(state.nextDueDate).getTime() < new Date(card.nextDueDate).getTime())) {
      card.nextDueDate = state.nextDueDate;
    }
  }

  return { byInstallment, byCard, payments };
}

export function installmentDueTotal(summary) {
  return [...summary.byCard.values()].reduce((sum, card) => sum + card.due, 0n);
}

export function installmentRemainingTotal(summary) {
  return [...summary.byCard.values()].reduce((sum, card) => sum + card.remaining, 0n);
}

export function cardBillSummary(card, transactions, cardInstallment = null) {
  const regular = cardBalances([card], transactions).get(card.id) || 0n;
  const regularPositive = regular > 0n ? regular : 0n;
  const due = big(cardInstallment?.due || 0n);
  const remaining = big(cardInstallment?.remaining || 0n);
  const remainingPrincipal = big(cardInstallment?.remainingPrincipal || 0n);
  return {
    regular,
    regularPositive,
    due,
    remaining,
    remainingPrincipal,
    total: regularPositive + due,
    outstanding: regularPositive + remaining,
    usedLimit: regularPositive + remainingPrincipal
  };
}

// Tagihan per siklus cetak. `printed` = saldo sebelum tanggal cetak, `unbilled` =
// belanja setelah cetak, `billDue` = yang sudah tercetak + cicilan jatuh tempo.
export function cardStatementSummary(card, transactions, {
  installments = [], entries = [], asOf = new Date()
} = {}) {
  const regular = cardBalances([card], transactions).get(card.id) || 0n;
  const regularPositive = regular > 0n ? regular : 0n;
  const cycle = statementCycle(asOf, card?.statement_day, card?.due_day);
  const dueAsOf = cycle ? new Date(`${cycle.dueDate}T23:59:59`) : asOf;
  const rollup = installmentSummary(
    installments.filter((item) => item.credit_card_id === card.id), entries, transactions, dueAsOf
  ).byCard.get(card.id) || null;
  const due = big(rollup?.due || 0n);
  const remaining = big(rollup?.remaining || 0n);
  const remainingPrincipal = big(rollup?.remainingPrincipal || 0n);
  const base = {
    cycle,
    due,
    remaining,
    remainingPrincipal,
    regular: regularPositive,
    regularPositive,
    total: regularPositive + remaining,
    outstanding: regularPositive + remaining,
    usedLimit: regularPositive + remainingPrincipal
  };

  if (!cycle) {
    return { ...base, printed: regularPositive, unbilled: 0n, paidAfterClose: 0n,
      remainingPrinted: regularPositive, billDue: regularPositive + due };
  }

  let rawPrinted = 0n;
  let unbilled = 0n;
  let paidAfterClose = 0n;
  for (const tx of transactions) {
    if (tx.credit_card_id !== card.id || !tx.date) continue;
    if (dateKey(tx.date) < cycle.close) {
      rawPrinted += cardDelta(tx);
    } else if (tx.type === 'card_charge') {
      unbilled += big(tx.amount);
    } else if (tx.type === 'card_refund') {
      unbilled -= big(tx.amount);
    } else if (tx.type === 'card_payment') {
      paidAfterClose += big(tx.amount);
    }
  }
  const printed = rawPrinted > 0n ? rawPrinted : 0n;
  const paidToPrinted = paidAfterClose < printed ? paidAfterClose : printed;
  const paidToUnbilled = paidAfterClose - paidToPrinted;
  const remainingPrinted = printed - paidToPrinted;
  const unbilledLeft = unbilled > paidToUnbilled ? unbilled - paidToUnbilled : 0n;
  return {
    ...base,
    printed,
    unbilled: unbilledLeft,
    paidAfterClose,
    remainingPrinted,
    billDue: remainingPrinted + due
  };
}

// Tanggal angsuran berikutnya, dengan hari yang dijepit ke akhir bulan.
export function addMonthsClamped(iso, months) {
  const base = new Date(iso);
  const day = base.getDate();
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1, 12, 0, 0, 0);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target.toISOString();
}

function purchaseDateOnly(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }
  return new Date(value);
}

// Cicilan pertama mengikuti cycle kartu: printed -> due; transaksi -> statement period.
export function firstInstallmentDueDate(purchaseDate, statementDay, dueDay) {
  const statement = Number(statementDay);
  const due = Number(dueDay);
  if (!statementDay || !dueDay || !Number.isInteger(statement) || !Number.isInteger(due)
    || statement < 1 || statement > 28 || due < 1 || due > 28) return purchaseDate;

  const base = purchaseDateOnly(purchaseDate);
  if (Number.isNaN(base.getTime())) return purchaseDate;
  const printedMonth = base.getDate() <= statement ? 0 : 1;
  const dueMonth = due > statement ? 0 : 1;
  const target = new Date(base.getFullYear(), base.getMonth() + printedMonth + dueMonth, 1, 12, 0, 0, 0);
  target.setDate(due);
  return target.toISOString();
}

// Backfill hanya menggeser due_date; nominal + payment tidak disentuh.
export function backfillInstallmentDueDates(installments, entries, cards) {
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const installmentsById = new Map(installments.map((item) => [item.id, item]));
  const updates = [];

  for (const entry of entries) {
    const installment = installmentsById.get(entry.installment_id);
    const card = installment ? cardsById.get(installment.credit_card_id) : null;
    if (!installment?.start_date || !card?.statement_day || !card?.due_day) continue;
    const sequence = Number(entry.sequence || 1);
    if (!Number.isInteger(sequence) || sequence < 1) continue;
    const firstDue = firstInstallmentDueDate(installment.start_date, card.statement_day, card.due_day);
    const dueDate = addMonthsClamped(firstDue, sequence - 1);
    const oldTime = new Date(entry.due_date).getTime();
    const newTime = new Date(dueDate).getTime();
    if (oldTime === newTime) continue;
    updates.push({ ...entry, due_date: dueDate });
  }
  return updates;
}

// Jadwal angsuran memakai total pembayaran (pokok + fee) dan sisanya menjadi
// angsuran terakhir. Sisa pembulatan selalu ditangkap oleh angsuran final.
// Bunga cicilan berbasis persen dari total belanja (pokok).
// Rate disimpan sebagai integer basis points: 100 bps = 1%, 10000 bps = 100%.
export const FEE_RATE_SCALE = 10000n;
export const FEE_RATE_MAX_BPS = 10000n;

// Parse input persen (mis. "2", "2,5", "2.5", "2,55%", kosong => 0) menjadi bps integer.
// Mengembalikan null bila format salah atau > 100%. Presisi maksimal 0,01% (1 bps).
export function parsePercentBps(input) {
  const raw = String(input ?? '').trim().replace(/\s/g, '').replace(/%/g, '').replace(',', '.');
  if (raw === '') return 0n;
  if (!/^\d+(\.\d{0,2})?$/.test(raw) && !/^\.\d{1,2}$/.test(raw) && !/^\d+\.$/.test(raw)) return null;
  const [whole = '0', frac = ''] = raw.split('.');
  const bps = BigInt(whole || '0') * 100n + BigInt((frac + '00').slice(0, 2) || '0');
  if (bps > FEE_RATE_MAX_BPS) return null;
  return bps;
}

// Format bps integer menjadi string persen Indonesia tanpa nol berlebih. 250 -> "2,5", 500 -> "5".
export function formatPercentBps(bps) {
  const n = big(bps);
  const whole = n / 100n;
  const frac = n % 100n;
  if (frac === 0n) return whole.toString();
  const f = frac.toString().padStart(2, '0').replace(/0$/, '');
  return `${whole},${f}`;
}

// Bunga Rupiah = round(pokok * bps / 10000). BIGINT saja, tidak ada floating-point.
export function feeFromRateBps(principal, feeRateBps) {
  const pokok = big(principal);
  const bps = big(feeRateBps);
  if (pokok <= 0n || bps <= 0n) return 0n;
  return roundDiv(pokok * bps, FEE_RATE_SCALE);
}

// Kembali ke rate bps dari bunga Rupiah lama (untuk kompatibilitas data lama).
export function computeFeeRateBps(principal, feeAmount) {
  const pokok = big(principal);
  const biaya = big(feeAmount);
  if (pokok <= 0n || biaya <= 0n) return 0n;
  return roundDiv(biaya * FEE_RATE_SCALE, pokok);
}

export function buildInstallmentSchedule({
  principal, tenor, monthly, startDate, fee = 0n, statementDay = null, dueDay = null
}) {
  const pokok = big(principal);
  const angsuran = big(monthly);
  const biaya = big(fee);
  const bulan = Number(tenor);
  if (!Number.isInteger(bulan) || bulan < 1) throw new Error('Tenor harus minimal 1 bulan.');
  if (pokok <= 0n) throw new Error('Total belanja harus lebih dari 0.');
  if (angsuran <= 0n) throw new Error('Angsuran per bulan harus lebih dari 0.');
  if (biaya < 0n) throw new Error('Bunga/admin tidak boleh negatif.');

  const total = pokok + biaya;
  const scheduleStart = firstInstallmentDueDate(startDate, statementDay, dueDay);
  const finalAmount = total - angsuran * BigInt(bulan - 1);
  if (finalAmount <= 0n) throw new Error('Angsuran terakhir harus lebih dari 0.');

  const entries = [];
  let allocated = 0n;
  for (let sequence = 1; sequence <= bulan; sequence += 1) {
    const amount = sequence === bulan
      ? finalAmount
      : angsuran;
    if (amount <= 0n) throw new Error('Angsuran terakhir harus lebih dari 0.');

    let principalAmount = sequence === bulan
      ? pokok - allocated
      : roundDiv(pokok * amount, total);
    const left = pokok - allocated;
    if (principalAmount > left) principalAmount = left;
    if (principalAmount < 0n) principalAmount = 0n;
    allocated += principalAmount;

    entries.push({
      sequence,
      due_date: addMonthsClamped(scheduleStart, sequence - 1),
      amount,
      principal_amount: principalAmount
    });
  }

  return { total, fee: total - pokok, entries };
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
  let walletExpense = 0n;
  let cardExpense = 0n;
  for (const tx of transactions) {
    if (!inPeriod(tx, from, to)) continue;
    if (tx.type === 'income') income += big(tx.amount);
    const parts = expenseParts(tx);
    if (!parts) continue;
    walletExpense += parts.wallet;
    cardExpense += parts.card;
  }
  const expense = walletExpense + cardExpense;
  return { income, walletExpense, cardExpense, expense, net: income - expense };
}

// Belanja kartu dihitung saat transaksi terjadi; bayar tagihan/angsuran tidak dihitung lagi.
function expenseParts(tx) {
  if (tx.type === 'expense') return { wallet: big(tx.amount), card: 0n };
  if (tx.type === 'card_charge' || tx.type === 'card_installment_charge') return { wallet: 0n, card: big(tx.amount) };
  if (tx.type === 'card_refund') return { wallet: 0n, card: -big(tx.amount) };
  return null;
}

export function breakdown(transactions, type, from, to, categories = []) {
  const totals = new Map();
  for (const tx of transactions) {
    if (!inPeriod(tx, from, to)) continue;
    let amount = 0n;
    if (type === 'expense') {
      const parts = expenseParts(tx);
      if (!parts) continue;
      amount = parts.wallet + parts.card;
    } else {
      if (tx.type !== type) continue;
      amount = big(tx.amount);
    }
    const key = tx.category_id || 'uncategorized';
    totals.set(key, (totals.get(key) || 0n) + amount);
  }
  const entries = [...totals.entries()].filter(([, amount]) => amount > 0n);
  const grand = entries.reduce((s, [, amount]) => s + amount, 0n);
  return entries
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
    const idx = cfg.keys.indexOf(cfg.keyOf(tx));
    if (idx < 0) continue;
    if (tx.type === 'income') { income[idx] += Number(tx.amount); continue; }
    const parts = expenseParts(tx);
    if (!parts) continue;
    expense[idx] += Number(parts.wallet + parts.card);
  }
  return { labels: cfg.labels, income, expense: expense.map((v) => Math.max(0, v)) };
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
  cash, investments, debts, debtPayments, receivables, receivablePayments,
  cardBills = [], cardInstallments = 0n
}) {
  let assetValue = 0n;
  for (const item of investments) {
    const position = item.position;
    if (position) assetValue += investmentMetrics(position, item.current_price).marketValue;
  }
  const debtTotal = debts.reduce((s, d) => s + debtRemaining(d, debtPayments), 0n);
  const receivableTotal = receivables.reduce((s, r) => s + receivableRemaining(r, receivablePayments), 0n);
  const cardTotal = cardBills.reduce((s, value) => s + (big(value) > 0n ? big(value) : 0n), 0n);
  const installmentTotal = big(cardInstallments) > 0n ? big(cardInstallments) : 0n;
  return {
    cash: big(cash),
    investments: assetValue,
    debts: debtTotal,
    receivables: receivableTotal,
    cardBills: cardTotal,
    cardInstallments: installmentTotal,
    total: big(cash) + assetValue + receivableTotal - debtTotal - cardTotal - installmentTotal
  };
}
