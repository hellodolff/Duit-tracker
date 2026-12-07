export const POCKET_COLORS = ['#2563EB', '#16A36A', '#E05252', '#F59E0B', '#8B5CF6', '#0EA5E9', '#EC4899', '#64748B'];

export const POCKET_ICONS = ['wallet', 'piggy-bank', 'shopping-bag', 'plane', 'home', 'briefcase', 'shield', 'gift'];

// Wallet menyimpan uang yang benar-benar ada. Kantong menyimpan rencana dana masa depan.
export const WALLET_ICONS = ['wallet', 'landmark', 'smartphone', 'banknote', 'piggy-bank', 'briefcase', 'home', 'shield'];

export const GOAL_COLORS = POCKET_COLORS;

export const GOAL_ICONS = ['piggy-bank', 'shield', 'home', 'plane', 'gift', 'briefcase', 'graduation-cap', 'heart-pulse'];

// Kartu kredit adalah kewajiban, bukan kas. Belanja kartu tidak mengurangi wallet.
export const CARD_COLORS = ['#1E3A8A', '#0F766E', '#7C3AED', '#B91C1C', '#334155', '#B45309'];

export const CARD_ICONS = ['credit-card', 'landmark', 'gem', 'plane', 'shopping-bag', 'wallet-cards'];

export const INCOME_CATEGORIES = [
  { id: 'salary', name: 'Gaji', icon: 'briefcase' },
  { id: 'freelance', name: 'Freelance', icon: 'laptop' },
  { id: 'business', name: 'Bisnis', icon: 'store' },
  { id: 'bonus', name: 'Bonus', icon: 'gift' },
  { id: 'investment', name: 'Investasi', icon: 'trending-up' },
  { id: 'gift', name: 'Hadiah', icon: 'hand-heart' },
  { id: 'other_income', name: 'Lainnya', icon: 'circle-ellipsis' }
];

export const EXPENSE_CATEGORIES = [
  { id: 'food', name: 'Makanan', icon: 'utensils' },
  { id: 'transport', name: 'Transportasi', icon: 'car' },
  { id: 'bills', name: 'Tagihan', icon: 'receipt' },
  { id: 'shopping', name: 'Belanja', icon: 'shopping-bag' },
  { id: 'health', name: 'Kesehatan', icon: 'heart-pulse' },
  { id: 'entertainment', name: 'Hiburan', icon: 'clapperboard' },
  { id: 'education', name: 'Pendidikan', icon: 'book-open' },
  { id: 'subscription', name: 'Langganan', icon: 'repeat' },
  { id: 'other_expense', name: 'Lainnya', icon: 'circle-ellipsis' }
];

export const INVESTMENT_TYPES = [
  { id: 'stock', name: 'Saham', icon: 'chart-no-axes-combined' },
  { id: 'etf', name: 'ETF', icon: 'candlestick-chart' },
  { id: 'mutual_fund', name: 'Reksa Dana', icon: 'layers-3' },
  { id: 'bond', name: 'Obligasi', icon: 'scroll-text' },
  { id: 'gold', name: 'Emas', icon: 'coins' },
  { id: 'crypto', name: 'Crypto', icon: 'bitcoin' },
  { id: 'deposit', name: 'Deposito', icon: 'landmark' },
  { id: 'property', name: 'Properti', icon: 'building-2' },
  { id: 'other_investment', name: 'Lainnya', icon: 'circle-ellipsis' }
];

// Aset yang bisa memakai harga otomatis (API). Tipe lain tetap manual.
export const AUTO_PRICE_MARKETS = {
  manual: { label: 'Manual', hint: 'Harga diisi sendiri.' },
  crypto: { label: 'Crypto (CoinGecko, IDR)', hint: 'Contoh simbol: BTC, ETH, SOL. Harga otomatis dalam Rupiah.' },
  idx: { label: 'Saham / ETF IDX', hint: 'Contoh simbol: BBCA, TLKM, RDNX. Harga lewat proxy server (butuh deploy function).' }
};

export const MARKET_BY_INVESTMENT_TYPE = {
  crypto: 'crypto',
  stock: 'idx',
  etf: 'idx'
};

// Pemetaan simbol crypto umum -> CoinGecko ID (IDR). Bisa dioverride dengan ID di form.
export const CRYPTO_SYMBOL_TO_ID = {
  BTC: 'bitcoin', ETH: 'ethereum', USDT: 'tether', USDC: 'usd-coin', BNB: 'binancecoin',
  SOL: 'solana', XRP: 'ripple', ADA: 'cardano', DOGE: 'dogecoin', DOT: 'polkadot',
  LINK: 'chainlink', AVAX: 'avalanche-2', MATIC: 'matic-network', TRX: 'tron',
  LTC: 'litecoin', BCH: 'bitcoin-cash', SHIB: 'shiba-inu', NEAR: 'near', UNI: 'uniswap'
};

// Tipe ledger. Satu aturan untuk semua perhitungan saldo.
export const TX_TYPES = {
  income: { label: 'Pemasukan', icon: 'arrow-down-left', sign: 1, tone: 'success' },
  expense: { label: 'Pengeluaran', icon: 'arrow-up-right', sign: -1, tone: 'danger' },
  transfer: { label: 'Transfer', icon: 'arrow-left-right', sign: 0, tone: 'primary' },
  debt_disburse: { label: 'Utang Baru', icon: 'hand-coins', sign: 1, tone: 'warning' },
  debt_payment: { label: 'Bayar Utang', icon: 'circle-check-big', sign: -1, tone: 'warning' },
  receivable_disburse: { label: 'Piutang Baru', icon: 'handshake', sign: -1, tone: 'violet' },
  receivable_payment: { label: 'Terima Piutang', icon: 'circle-check-big', sign: 1, tone: 'violet' },
  invest_buy: { label: 'Beli Investasi', icon: 'chart-no-axes-combined', sign: -1, tone: 'primary' },
  invest_sell: { label: 'Jual Investasi', icon: 'badge-dollar-sign', sign: 1, tone: 'success' },
  card_charge: { label: 'Belanja Kartu', icon: 'credit-card', sign: 0, tone: 'primary' },
  card_refund: { label: 'Refund Kartu', icon: 'rotate-ccw', sign: 0, tone: 'success' },
  card_payment: { label: 'Bayar Kartu', icon: 'circle-check-big', sign: -1, tone: 'warning' },
  card_installment_charge: { label: 'Belanja Cicilan', icon: 'calendar-clock', sign: 0, tone: 'primary' },
  card_installment_payment: { label: 'Bayar Cicilan', icon: 'calendar-check', sign: -1, tone: 'warning' },
  // Penyesuaian saldo hanya mengubah saldo wallet; bukan pemasukan/pengeluaran.
  adjustment_in: { label: 'Penyesuaian Saldo (+)', icon: 'scale', sign: 1, tone: 'success' },
  adjustment_out: { label: 'Penyesuaian Saldo (−)', icon: 'scale', sign: -1, tone: 'warning' }
};

export const CASH_AFFECTING_TYPES = Object.keys(TX_TYPES);

export const DB_STORES = [
  'profiles', 'pockets', 'transactions', 'categories', 'debts', 'receivables',
  'debt_payments', 'receivable_payments', 'investments', 'investment_transactions', 'pocket_transfers',
  'savings_goals', 'goal_allocations', 'credit_cards', 'card_installments', 'card_installment_entries'
];

export const HOME_TABS = [
  { id: 'summary', label: 'Ringkasan' },
  { id: 'analytics', label: 'Analitik' }
];

export const RANGES = [
  { id: 'week', label: 'Minggu' },
  { id: 'month', label: 'Bulan' },
  { id: 'year', label: 'Tahun' },
  { id: 'custom', label: 'Custom' }
];

export function categoryById(id) {
  return INCOME_CATEGORIES.concat(EXPENSE_CATEGORIES).find((c) => c.id === id) || null;
}

export function investmentTypeById(id) {
  return INVESTMENT_TYPES.find((t) => t.id === id) || null;
}
