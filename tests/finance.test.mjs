import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePocketBalances, projectedBalances, totalCash, debtRemaining,
  receivableRemaining, replayInvestments, investmentMetrics, cashFlow, breakdown, chartSeries, netWorth,
  investmentValueSeries, goalBalances, availableBalances, allocatedByWallet,
  totalAllocated, goalPct, goalMonthlySuggestion, cardBalances, cardAvailableLimit,
  cardBillSummary, totalCardBills, projectedCardBalances, installmentSummary,
  installmentDueTotal, installmentRemainingTotal, installmentState, buildInstallmentSchedule,
  firstInstallmentDueDate, backfillInstallmentDueDates, statementCycle, cardStatementSummary,
  parsePercentBps, formatPercentBps, feeFromRateBps, computeFeeRateBps
} from '../js/finance.js';
import { UNITS_SCALE } from '../js/config.js';

const pockets = [
  { id: 'cash', name: 'Utama' },
  { id: 'savings', name: 'Tabungan' }
];

const tx = (id, type, amount, pocket_id, extra = {}) => ({
  id, type, amount: BigInt(amount), pocket_id, date: '2026-01-15T12:00:00Z',
  created_at: `2026-01-15T12:00:0${id.slice(-1)}Z`, ...extra
});

test('pemasukan menambah, pengeluaran mengurangi saldo kantong', () => {
  const rows = [tx('t1', 'income', 1000000, 'cash'), tx('t2', 'expense', 250000, 'cash')];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 750000n);
  assert.equal(totalCash(balances), 750000n);
});

test('transfer tidak mengubah total kas', () => {
  const rows = [tx('t1', 'income', 1000000, 'cash'), tx('t2', 'transfer', 400000, 'cash', { to_pocket_id: 'savings' })];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 600000n);
  assert.equal(balances.get('savings'), 400000n);
  assert.equal(totalCash(balances), 1000000n);
});

test('utang bukan pemasukan, pembayaran utang bukan pengeluaran', () => {
  const rows = [
    tx('t1', 'debt_disburse', 5000000, 'cash'),
    tx('t2', 'debt_payment', 1000000, 'cash')
  ];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 4000000n);
  const flow = cashFlow(rows, new Date('2026-01-01'), new Date('2026-01-31'));
  assert.equal(flow.income, 0n);
  assert.equal(flow.expense, 0n);
});

test('pengeluaran gabungan wallet + kartu kredit: belanja dan cicilan masuk, refund mengurangi, bayar tagihan tidak', () => {
  const rows = [
    tx('t1', 'income', 1000000, 'cash', { category_id: 'salary' }),
    tx('t2', 'expense', 250000, 'cash', { category_id: 'food' }),
    tx('t3', 'card_charge', 300000, null, { category_id: 'shopping', credit_card_id: 'card-1' }),
    tx('t4', 'card_installment_charge', 100000, null, { category_id: 'shopping', credit_card_id: 'card-1' }),
    tx('t5', 'card_refund', 50000, null, { credit_card_id: 'card-1' }),
    tx('t6', 'card_payment', 100000, 'cash', { credit_card_id: 'card-1' }),
    tx('t7', 'card_installment_payment', 50000, 'cash', { credit_card_id: 'card-1' })
  ];
  const from = new Date('2026-01-01');
  const to = new Date('2026-01-31');
  const flow = cashFlow(rows, from, to);
  assert.equal(flow.income, 1000000n);
  assert.equal(flow.walletExpense, 250000n);
  assert.equal(flow.cardExpense, 350000n);
  assert.equal(flow.expense, 600000n);
  assert.equal(flow.net, 400000n);

  const cats = breakdown(rows, 'expense', from, to);
  assert.deepEqual(cats.map((c) => [c.id, c.amount, c.pct]), [
    ['shopping', 400000n, 62],
    ['food', 250000n, 38]
  ]);

  const series = chartSeries(rows, from, to, 'month');
  assert.equal(series.expense.reduce((sum, value) => sum + value, 0), 600000);
});

test('piutang mengurangi kas, penerimaan menambah kas', () => {
  const rows = [
    tx('t1', 'income', 3000000, 'cash'),
    tx('t2', 'receivable_disburse', 2000000, 'cash'),
    tx('t3', 'receivable_payment', 500000, 'cash')
  ];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 1500000n);
});

test('investasi: beli memindahkan kas, jual menghitung realized profit', () => {
  const units = 2n * UNITS_SCALE;
  const ledger = [
    tx('t1', 'income', 10000000, 'cash'),
    tx('t2', 'invest_buy', 5000000, 'cash'),
    { ...tx('t3', 'invest_sell', 7000000, 'cash', { created_at: '2026-02-15T12:00:00Z' }), date: '2026-02-15T12:00:00Z' }
  ];
  const investmentTx = [
    {
      id: 'i1', investment_id: 'inv', type: 'buy', units_scaled: units, price: 2500000n,
      amount: 5000000n, date: '2026-01-15T12:00:00Z', created_at: '2026-01-15T12:00:00Z'
    },
    {
      id: 'i2', investment_id: 'inv', type: 'sell', units_scaled: units, price: 3500000n,
      amount: 7000000n, date: '2026-02-15T12:00:00Z', created_at: '2026-02-15T12:00:00Z'
    }
  ];
  const balances = computePocketBalances(pockets, ledger);
  assert.equal(balances.get('cash'), 12000000n);
  const pos = replayInvestments(investmentTx).get('inv');
  assert.equal(pos.unitsScaled, 0n);
  assert.equal(investmentMetrics(pos, 3500000n).realized, 2000000n);
});

test('validasi menolak saldo negatif', () => {
  const candidate = tx('new', 'expense', 2000000, 'cash');
  assert.throws(
    () => projectedBalances(pockets, [tx('t1', 'income', 1000000, 'cash')], candidate),
    /Saldo wallet tidak mencukupi/
  );
  assert.doesNotThrow(() => projectedBalances(
    pockets, [tx('t1', 'income', 1000000, 'cash')], candidate, { allowNegative: true }
  ));
});

test('isi kantong mengurangi dana tersedia tanpa mengubah total kas', () => {
  const rows = [tx('t1', 'income', 1000000, 'cash')];
  const allocations = [{ id: 'a1', goal_id: 'g1', wallet_id: 'cash', amount: 400000n, direction: 'deposit' }];
  const balances = computePocketBalances(pockets, rows);
  const available = availableBalances(balances, allocations);
  assert.equal(balances.get('cash'), 1000000n);
  assert.equal(totalCash(balances), 1000000n);
  assert.equal(available.get('cash'), 600000n);
  assert.equal(allocatedByWallet(allocations).get('cash'), 400000n);
  assert.equal(totalAllocated(allocations), 400000n);
  assert.equal(goalBalances([{ id: 'g1' }], allocations).get('g1'), 400000n);
});

test('tarik dari kantong mengembalikan dana tersedia', () => {
  const rows = [tx('t1', 'income', 1000000, 'cash')];
  const allocations = [
    { id: 'a1', goal_id: 'g1', wallet_id: 'cash', amount: 400000n, direction: 'deposit' },
    { id: 'a2', goal_id: 'g1', wallet_id: 'cash', amount: 150000n, direction: 'withdraw' }
  ];
  const available = availableBalances(computePocketBalances(pockets, rows), allocations);
  assert.equal(available.get('cash'), 750000n);
  assert.equal(goalBalances([{ id: 'g1' }], allocations).get('g1'), 250000n);
});

test('pengeluaran tidak boleh memakai dana yang sudah dialokasikan', () => {
  const rows = [tx('t1', 'income', 1000000, 'cash')];
  const allocations = [{ id: 'a1', goal_id: 'g1', wallet_id: 'cash', amount: 400000n, direction: 'deposit' }];
  const candidate = tx('new', 'expense', 700000, 'cash');
  assert.throws(
    () => projectedBalances(pockets, rows, candidate, { allocations }),
    /Saldo wallet tidak mencukupi/
  );
  assert.doesNotThrow(() => projectedBalances(
    pockets, rows, candidate, { allocations, allowNegative: true }
  ));
});

test('progres dan saran setoran kantong memakai BIGINT', () => {
  assert.equal(goalPct(400000n, 1000000n), 40);
  assert.equal(goalPct(1200000n, 1000000n), 100);
  assert.equal(
    goalMonthlySuggestion(
      { target_amount: 1200000n, target_date: '2026-07-01T00:00:00Z' },
      0n, new Date('2026-01-01T00:00:00Z')
    ),
    200000n
  );
});

test('sisa utang dan piutang dihitung dari pembayaran', () => {
  const debt = { id: 'd1', principal: 5000000n };
  const receivable = { id: 'r1', principal: 3000000n };
  assert.equal(debtRemaining(debt, [{ debt_id: 'd1', amount: 1500000n }]), 3500000n);
  assert.equal(receivableRemaining(receivable, [{ receivable_id: 'r1', amount: 3000000n }]), 0n);
});

test('grafik perkembangan investasi memakai unit dan harga yang tercatat', () => {
  const investmentTx = [
    { id: 'i1', investment_id: 'inv', type: 'buy', units_scaled: UNITS_SCALE, price: 1000n, amount: 1000n, date: '2026-01-10T12:00:00Z' },
    { id: 'i2', investment_id: 'inv', type: 'price', units_scaled: 0n, price: 1500n, amount: 0n, date: '2026-02-10T12:00:00Z' }
  ];
  const series = investmentValueSeries(
    investmentTx,
    [{ id: 'inv', current_price: 1500n }],
    new Date('2026-01-01'), new Date('2026-12-31'), 'year'
  );
  assert.equal(series.labels.length, 12);
  assert.equal(series.values[0], 1000);
  assert.equal(series.values[1], 1500);
});

test('net worth = kas + investasi + piutang - utang', () => {
  const balances = computePocketBalances(pockets, [tx('t1', 'income', 10000000, 'cash')]);
  const worth = netWorth({
    cash: totalCash(balances),
    investments: [{ id: 'inv', current_price: 2000n, position: { unitsScaled: UNITS_SCALE, costBasis: 1500n, realized: 100n, avgCost: 1500n } }],
    debts: [{ id: 'd1', principal: 4000000n }],
    debtPayments: [],
    receivables: [{ id: 'r1', principal: 2000000n }],
    receivablePayments: []
  });
  assert.equal(worth.total, 8002000n);
});

test('kartu kredit: belanja tidak mengubah kas, bayar tagihan mengurangi kas', () => {
  const cards = [{ id: 'cc1', name: 'BCA', limit_amount: 10000000n }];
  const rows = [
    tx('t1', 'income', 5000000, 'cash'),
    tx('t2', 'card_charge', 1250000, null, { credit_card_id: 'cc1' }),
    tx('t3', 'card_refund', 100000, null, { credit_card_id: 'cc1' }),
    tx('t4', 'card_payment', 500000, 'cash', { credit_card_id: 'cc1' })
  ];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 4500000n);
  const bill = cardBalances(cards, rows).get('cc1');
  assert.equal(bill, 650000n);
  assert.equal(totalCardBills(cardBalances(cards, rows)), 650000n);
  assert.equal(cardAvailableLimit(cards[0], bill), 9350000n);
  assert.equal(cardAvailableLimit(cards[0], -500000n), 10000000n);
  assert.equal(totalCash(balances), 4500000n);
});

test('validasi kartu memakai tagihan proyeksi dan BIGINT', () => {
  const cards = [{ id: 'cc1', name: 'BCA', limit_amount: 1000000n }];
  const rows = [tx('t1', 'card_charge', 900000, null, { credit_card_id: 'cc1' })];
  const payment = tx('t2', 'card_payment', 900000, 'cash', { credit_card_id: 'cc1' });
  const next = projectedCardBalances(cards, rows, payment).get('cc1');
  assert.equal(next, 0n);
  const refund = tx('t3', 'card_refund', 1000000, null, { credit_card_id: 'cc1' });
  assert.equal(projectedCardBalances(cards, rows, refund).get('cc1'), -100000n);
});

test('net worth mengurangi tagihan kartu kredit', () => {
  const balances = computePocketBalances(pockets, [tx('t1', 'income', 10000000, 'cash')]);
  const cards = [{ id: 'cc1', name: 'BCA', limit_amount: 10000000n }];
  const rows = [tx('t2', 'card_charge', 650000, null, { credit_card_id: 'cc1' })];
  const bills = cardBalances(cards, rows);
  const worth = netWorth({
    cash: totalCash(balances),
    investments: [],
    debts: [],
    debtPayments: [],
    receivables: [],
    receivablePayments: [],
    cardBills: [...bills.values()]
  });
  assert.equal(worth.cardBills, 650000n);
  assert.equal(worth.total, 9350000n);
});



function localDateKey(iso) {
  const d = new Date(iso);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

function purchaseDay(day) { return new Date(2026, 11, day, 12, 0, 0, 0).toISOString(); }

test('cicilan memakai tanggal cetak 4 + jatuh tempo 19 + siklus bulan', () => {
  const schedule = buildInstallmentSchedule({
    principal: 1000000n, tenor: 3, monthly: 334000n, startDate: purchaseDay(1), fee: 0n,
    statementDay: 4, dueDay: 19
  });
  assert.deepEqual(schedule.entries.map((entry) => localDateKey(entry.due_date)), [
    '2026-12-19', '2027-01-19', '2027-02-19'
  ]);
  assert.equal(schedule.total, 1000000n);
  assert.equal(schedule.entries.reduce((sum, entry) => sum + entry.amount, 0n), schedule.total);
  assert.equal(localDateKey(firstInstallmentDueDate(purchaseDay(4), 4, 19)), '2026-12-19');
  assert.equal(localDateKey(firstInstallmentDueDate(purchaseDay(5), 4, 19)), '2027-01-19');
  assert.equal(localDateKey(firstInstallmentDueDate(purchaseDay(1), null, null)), localDateKey(purchaseDay(1)));
});

test('backfill existing installment hanya perbaiki due_date, termasuk payment history', () => {
  const printed4due19 = [{ id: 'c', statement_day: 4, due_day: 19 }];
  const installment = { id: 'i', credit_card_id: 'c', start_date: localDateKey(purchaseDay(1)) };
  const original = {
    id: 'e1', installment_id: 'i', sequence: 1, due_date: purchaseDay(1),
    amount: 333n, principal_amount: 333n, paid_marker: 'keep'
  };
  const updates = backfillInstallmentDueDates([installment], [original], printed4due19);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], { ...original, due_date: updates[0].due_date });
  assert.equal(localDateKey(updates[0].due_date), '2026-12-19');
  assert.equal(updates[0].amount, original.amount);
  assert.equal(updates[0].principal_amount, original.principal_amount);
  assert.equal(updates[0].paid_marker, original.paid_marker);

  const generated = buildInstallmentSchedule({
    principal: 1000n, tenor: 3, monthly: 333n,
    startDate: purchaseDay(1), statementDay: 4, dueDay: 19
  }).entries.map((entry, i) => ({ ...entry, id: 'e' + (i + 1), installment_id: 'i' }));
  assert.deepEqual(backfillInstallmentDueDates(
    [{ ...installment, start_date: purchaseDay(1) }], generated, printed4due19
  ), []);
});

test('jadwal cicilan memakai matematika BIGINT dan jumlah pembayaran pas', () => {
  const { total, fee, entries } = buildInstallmentSchedule({
    principal: 1000n, tenor: 3, monthly: 400n, startDate: '2026-01-15T12:00:00Z', fee: 200n
  });
  assert.equal(total, 1200n);
  assert.equal(fee, 200n);
  assert.deepEqual(entries.map((entry) => entry.amount), [400n, 400n, 400n]);
  assert.equal(entries.reduce((sum, entry) => sum + entry.principal_amount, 0n), 1000n);
});

test('jadwal cicilan menarik sisa pembulatan ke angsuran terakhir', () => {
  const { total, fee, entries } = buildInstallmentSchedule({
    principal: 1000n, tenor: 3, monthly: 333n, startDate: '2026-01-15T12:00:00Z', fee: 0n
  });
  assert.equal(total, 1000n);
  assert.equal(fee, 0n);
  assert.deepEqual(entries.map((entry) => entry.amount), [333n, 333n, 334n]);
  assert.equal(entries.reduce((sum, entry) => sum + entry.amount, 0n), 1000n);
});

test('status cicilan menghitung sisa, jatuh tempo, dan pembayaran', () => {
  const installment = {
    id: 'i1', status: 'active', principal_amount: 1000n, monthly_amount: 400n,
    total_amount: 1200n, fee_amount: 200n, tenor: 3
  };
  const entries = [
    { id: 'e1', installment_id: 'i1', sequence: 1, due_date: '2026-01-15T12:00:00Z', amount: 400n, principal_amount: 333n },
    { id: 'e2', installment_id: 'i1', sequence: 2, due_date: '2026-02-15T12:00:00Z', amount: 400n, principal_amount: 333n },
    { id: 'e3', installment_id: 'i1', sequence: 3, due_date: '2026-03-15T12:00:00Z', amount: 400n, principal_amount: 334n }
  ];
  const payments = [{ type: 'card_installment_payment', ref_id: 'e1', amount: 400n }];
  const state = installmentState(installment, entries, payments, new Date('2026-02-15T12:00:00Z'));
  assert.equal(state.paidAmount, 400n);
  assert.equal(state.paidCount, 1);
  assert.equal(state.remainingAmount, 800n);
  assert.equal(state.remainingPrincipal, 667n);
  assert.equal(state.dueAmount, 400n);
  assert.equal(state.nextDueDate, '2026-02-15T12:00:00Z');
});

test('limit kartu memakai sisa pokok cicilan dan bukan pokok penuh', () => {
  const card = { id: 'cc1', name: 'BCA', limit_amount: 2000n };
  const installment = {
    id: 'i1', credit_card_id: 'cc1', status: 'active', principal_amount: 1000n,
    monthly_amount: 400n, total_amount: 1200n, fee_amount: 200n, tenor: 3
  };
  const entries = [
    { id: 'e1', installment_id: 'i1', sequence: 1, due_date: '2026-01-15T12:00:00Z', amount: 400n, principal_amount: 333n },
    { id: 'e2', installment_id: 'i1', sequence: 2, due_date: '2026-02-15T12:00:00Z', amount: 400n, principal_amount: 333n },
    { id: 'e3', installment_id: 'i1', sequence: 3, due_date: '2026-03-15T12:00:00Z', amount: 400n, principal_amount: 334n }
  ];
  const summary = installmentSummary([installment], entries, []);
  const cardSummary = cardBillSummary(card, [], summary.byCard.get('cc1'));
  assert.equal(cardSummary.regular, 0n);
  assert.equal(cardSummary.remainingPrincipal, 1000n);
  assert.equal(cardSummary.usedLimit, 1000n);
  assert.equal(cardAvailableLimit(card, cardSummary.regularPositive, cardSummary.remainingPrincipal), 1000n);
});

test('net worth mengurangi sisa cicilan kartu dari nilai kas', () => {
  const worth = netWorth({
    cash: 1000n,
    investments: [],
    debts: [],
    debtPayments: [],
    receivables: [],
    receivablePayments: [],
    cardBills: [0n],
    cardInstallments: 800n
  });
  assert.equal(worth.cardInstallments, 800n);
  assert.equal(worth.total, 200n);
});

test('bunga cicilan persen integer bps tanpa floating-point', () => {
  assert.equal(parsePercentBps(''), 0n);
  assert.equal(parsePercentBps('5'), 500n);
  assert.equal(parsePercentBps('2,5'), 250n);
  assert.equal(parsePercentBps('2.5'), 250n);
  assert.equal(parsePercentBps('2,55'), 255n);
  assert.equal(parsePercentBps('2,55%'), 255n);
  assert.equal(parsePercentBps('100'), 10000n);
  assert.equal(parsePercentBps('100,01'), null);
  assert.equal(parsePercentBps('abc'), null);
  assert.equal(parsePercentBps('2,555'), null);
  assert.equal(parsePercentBps('-5'), null);

  assert.equal(formatPercentBps(0n), '0');
  assert.equal(formatPercentBps(500n), '5');
  assert.equal(formatPercentBps(250n), '2,5');
  assert.equal(formatPercentBps(255n), '2,55');
  assert.equal(formatPercentBps(10000n), '100');

  // 3.000.000 + 5% => 150.000 fee, sama persis contoh mockup.
  assert.equal(feeFromRateBps(3000000n, 500n), 150000n);
  // Pembulatan integer (roundDiv), tanpa desimal Rupiah.
  assert.equal(feeFromRateBps(100n, 333n), 3n);
  assert.equal(feeFromRateBps(1n, 5000n), 1n);
  assert.equal(feeFromRateBps(1000000n, 250n), 25000n);

  // Kompatibilitas data lama bunga Rupiah -> bps.
  assert.equal(computeFeeRateBps(3000000n, 150000n), 500n);
  assert.equal(computeFeeRateBps(1000n, 0n), 0n);
  assert.equal(computeFeeRateBps(0n, 100n), 0n);

  const schedule = buildInstallmentSchedule({
    principal: 3000000n, tenor: 12, monthly: 262500n, startDate: '2026-12-01T12:00:00Z',
    fee: feeFromRateBps(3000000n, parsePercentBps('5'))
  });
  assert.equal(schedule.fee, 150000n);
  assert.equal(schedule.total, 3150000n);
  assert.equal(schedule.entries[0].amount, 262500n);
  assert.equal(schedule.entries[11].amount, 262500n);
});

test('penyesuaian saldo mengubah kas tanpa dihitung pemasukan/pengeluaran', () => {
  const rows = [
    tx('t1', 'income', 1000000, 'cash'),
    tx('t2', 'adjustment_in', 250000, 'cash'),
    tx('t3', 'adjustment_out', 100000, 'cash')
  ];
  const balances = computePocketBalances(pockets, rows);
  assert.equal(balances.get('cash'), 1150000n);
  assert.equal(totalCash(balances), 1150000n);

  const flow = cashFlow(rows, new Date('2026-01-01T00:00:00Z'), new Date('2026-02-01T00:00:00Z'));
  assert.equal(flow.income, 1000000n);
  assert.equal(flow.expense, 0n);
  assert.equal(flow.net, 1000000n);

  const projected = projectedBalances(pockets, rows, {
    id: 't4', type: 'adjustment_out', amount: 150000n, pocket_id: 'cash'
  });
  assert.equal(projected.get('cash'), 1000000n);
});

test('penyesuaian keluar tidak boleh membuat saldo minus (kecuali diizinkan)', () => {
  const rows = [tx('t1', 'income', 100000, 'cash')];
  assert.throws(() => projectedBalances(pockets, rows, {
    id: 't2', type: 'adjustment_out', amount: 150000n, pocket_id: 'cash'
  }), /Saldo wallet tidak mencukupi/);
  const allowed = projectedBalances(pockets, rows, {
    id: 't2', type: 'adjustment_out', amount: 150000n, pocket_id: 'cash'
  }, { allowNegative: true });
  assert.equal(allowed.get('cash'), -50000n);
});
test("siklus kartu: cetak tgl 4, periode 4 s/d 3, jatuh tempo 19", () => {
  const cycle = statementCycle(new Date("2026-12-13T12:00:00Z"), 4, 19);
  assert.equal(cycle.close, "2026-12-04");
  assert.equal(cycle.periodStart, "2026-11-04");
  assert.equal(cycle.periodEnd, "2026-12-03");
  assert.equal(cycle.dueDate, "2026-12-19");
  assert.equal(cycle.nextClose, "2027-01-04");
  assert.equal(statementCycle(new Date("2026-12-04T12:00:00Z"), 4, 19).close, "2026-12-04");
  assert.equal(statementCycle(new Date("2026-12-03T12:00:00Z"), 4, 19).close, "2026-11-04");
  const late = statementCycle(new Date("2026-12-13T12:00:00Z"), 28, 20);
  assert.equal(late.close, "2026-11-28");
  assert.equal(late.dueDate, "2026-12-20");
  const clamp = statementCycle(new Date("2027-03-05T12:00:00Z"), 28, 19);
  assert.equal(clamp.close, "2027-02-28");
  assert.equal(clamp.periodStart, "2027-01-28");
  assert.equal(clamp.periodEnd, "2027-02-27");
  assert.equal(statementCycle(new Date("2026-12-13T12:00:00Z"), null, 19), null);
  assert.equal(statementCycle(new Date("2026-12-13T12:00:00Z"), 29, 19), null);
});

test("tagihan kartu per siklus: belanja tgl 4 belum ditagih, pembayaran kurangi tagihan cetak", () => {
  const card = { id: "cc1", name: "BCA", limit_amount: 10000000n, statement_day: 4, due_day: 19 };
  const rows = [
    { id: "c1", type: "card_charge", amount: 300000n, credit_card_id: "cc1", date: "2026-12-03T12:00:00Z" },
    { id: "c2", type: "card_charge", amount: 200000n, credit_card_id: "cc1", date: "2026-12-04T12:00:00Z" },
    { id: "c3", type: "card_refund", amount: 50000n, credit_card_id: "cc1", date: "2026-12-05T12:00:00Z" },
    { id: "p1", type: "card_payment", amount: 100000n, credit_card_id: "cc1", pocket_id: "cash", date: "2026-12-19T12:00:00Z" }
  ];
  const s = cardStatementSummary(card, rows, { asOf: new Date("2026-12-20T12:00:00Z") });
  assert.equal(s.cycle.close, "2026-12-04");
  assert.equal(s.printed, 300000n);
  assert.equal(s.unbilled, 150000n);
  assert.equal(s.paidAfterClose, 100000n);
  assert.equal(s.remainingPrinted, 200000n);
  assert.equal(s.regular, 350000n);
  assert.equal(s.billDue, 200000n);
  assert.equal(s.total, 350000n);

  const installments = [{ id: "i1", credit_card_id: "cc1", status: "active", tenor: 2, total_amount: 200n, principal_amount: 200n }];
  const entries = [
    { id: "e1", installment_id: "i1", sequence: 1, due_date: "2026-12-19T12:00:00Z", amount: 100n, principal_amount: 100n },
    { id: "e2", installment_id: "i1", sequence: 2, due_date: "2027-01-19T12:00:00Z", amount: 100n, principal_amount: 100n }
  ];
  const withInstallment = cardStatementSummary(card, rows, {
    asOf: new Date("2026-12-20T12:00:00Z"), installments, entries
  });
  assert.equal(withInstallment.due, 100n);
  assert.equal(withInstallment.billDue, 200100n);
  assert.equal(withInstallment.total, 350200n);
});

test("tagihan kartu: bayar lebih tidak minus, siklus kosong pakai total", () => {
  const card = { id: "cc1", name: "BCA", limit_amount: 1000000n, statement_day: 4, due_day: 19 };
  const over = cardStatementSummary(card, [
    { id: "c1", type: "card_charge", amount: 100000n, credit_card_id: "cc1", date: "2026-12-03T12:00:00Z" },
    { id: "p1", type: "card_payment", amount: 150000n, credit_card_id: "cc1", pocket_id: "cash", date: "2026-12-10T12:00:00Z" }
  ], { asOf: new Date("2026-12-13T12:00:00Z") });
  assert.equal(over.remainingPrinted, 0n);
  assert.equal(over.billDue, 0n);
  assert.equal(over.regular, 0n);

  const plainCard = { id: "cc1", name: "BCA", limit_amount: 1000000n };
  const plain = cardStatementSummary(plainCard, [
    { id: "c1", type: "card_charge", amount: 75000n, credit_card_id: "cc1", date: "2026-12-03T12:00:00Z" }
  ], { asOf: new Date("2026-12-13T12:00:00Z") });
  assert.equal(plain.cycle, null);
  assert.equal(plain.printed, 75000n);
  assert.equal(plain.billDue, 75000n);
});
test("siklus kartu: tanggal cetak hari ini tetap dihitung bulan ini", () => {
  assert.equal(statementCycle(new Date("2026-12-04T01:00:00Z"), 4, 19).close, "2026-12-04");
  assert.equal(statementCycle(new Date("2026-12-03T20:00:00Z"), 4, 19).close, "2026-12-04");
  assert.equal(statementCycle(new Date("2026-12-04T23:00:00Z"), 4, 19).close, "2026-12-04");
});
