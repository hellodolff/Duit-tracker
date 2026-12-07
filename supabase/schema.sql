-- Jalankan file ini lebih dulu di Supabase SQL Editor.
create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default 'Pengguna',
  currency text not null default 'IDR',
  date_format text not null default 'DD/MM/YYYY',
  theme text not null default 'light' check (theme in ('light','dark')),
  allow_negative boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pockets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#2563EB',
  icon text not null default 'wallet',
  target_amount bigint not null default 0 check (target_amount >= 0),
  balance bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

-- Kantong menyimpan rencana dana masa depan. Dananya tetap berada di wallet (pockets)
-- sampai benar-benar dipakai, sehingga total kas tidak berubah saat kantong diisi.
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#16A36A',
  icon text not null default 'piggy-bank',
  target_amount bigint not null check (target_amount > 0),
  target_date timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.goal_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.savings_goals(id) on delete cascade,
  wallet_id uuid not null references public.pockets(id) on delete restrict,
  amount bigint not null check (amount > 0),
  direction text not null check (direction in ('deposit','withdraw')),
  date timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('income','expense')),
  name text not null,
  icon text not null default 'circle-ellipsis',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Kartu kredit adalah kewajiban, bukan dompet. Belanja kartu tidak mengubah kas;
-- kas baru berkurang saat tagihan kartu dibayar dari wallet.
create table if not exists public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  issuer text not null default '',
  last4 text check (last4 is null or last4 = '' or last4 ~ '^[0-9]{4}$'),
  limit_amount bigint not null check (limit_amount > 0),
  statement_day smallint check (statement_day between 1 and 28),
  due_day smallint check (due_day between 1 and 28),
  color text not null default '#1E3A8A',
  icon text not null default 'credit-card',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in (
    'income','expense','transfer','debt_disburse','debt_payment',
    'receivable_disburse','receivable_payment','invest_buy','invest_sell','invest_price',
    'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment',
    'adjustment_in','adjustment_out'
  )),
  amount bigint not null check (amount > 0),
  category_id text,
  pocket_id uuid references public.pockets(id) on delete restrict,
  to_pocket_id uuid references public.pockets(id) on delete restrict,
  credit_card_id uuid references public.credit_cards(id) on delete restrict,
  date timestamptz not null default now(),
  note text,
  ref_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migrasi database yang sudah terpasang sebelum fitur kartu kredit.
alter table public.transactions add column if not exists credit_card_id uuid references public.credit_cards(id) on delete restrict;
alter table public.transactions alter column pocket_id drop not null;
alter table public.transactions drop constraint if exists transactions_type_check;
-- NOT VALID agar re-run aman bila ada tipe lama di luar daftar; baris baru tetap dicek.
alter table public.transactions add constraint transactions_type_check check (type in (
  'income','expense','transfer','debt_disburse','debt_payment',
  'receivable_disburse','receivable_payment','invest_buy','invest_sell','invest_price',
  'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment',
  'adjustment_in','adjustment_out'
)) not valid;

-- Bersihkan baris non-kartu lama yang masih menyimpan credit_card_id sebelum
-- constraint bentuk transaksi dipasang ulang.
update public.transactions
   set credit_card_id = null
 where type not in (
   'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment'
 )
   and credit_card_id is not null;

alter table public.transactions drop constraint if exists transactions_card_shape_check;
-- NOT VALID: jangan gagalkan saat ada data lama yang melanggar; baris baru tetap dicek.
-- Setelah membersihkan data lama, jalankan:
--   alter table public.transactions validate constraint transactions_card_shape_check;
alter table public.transactions add constraint transactions_card_shape_check check (
  (type in ('card_charge','card_refund') and credit_card_id is not null and pocket_id is null)
  or (type in ('card_payment') and credit_card_id is not null and pocket_id is not null)
  or (type = 'card_installment_charge' and credit_card_id is not null and pocket_id is null and ref_id is not null)
  or (type = 'card_installment_payment' and credit_card_id is not null and pocket_id is not null and ref_id is not null)
  -- Semua tipe non-kartu: credit_card_id wajib null. Jangan masukkan tipe
  -- non-kartu ke daftar NOT IN, karena itu membuat transaksi biasa ditolak.
  or (type not in (
    'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment'
  ) and credit_card_id is null)
) not valid;

-- Cicilan kartu: satu baris induk menyimpan pokok dan skema pembayaran,
-- satu baris per angsuran menyimpan jadwal dan pembayaran tiap bulan.
create table if not exists public.card_installments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  credit_card_id uuid not null references public.credit_cards(id) on delete cascade,
  name text not null,
  principal_amount bigint not null check (principal_amount > 0),
  tenor smallint not null check (tenor between 1 and 120),
  monthly_amount bigint not null check (monthly_amount > 0),
  total_amount bigint not null check (total_amount > 0),
  fee_amount bigint not null default 0 check (fee_amount >= 0),
  fee_rate_bps integer not null default 0 check (fee_rate_bps between 0 and 10000),
  start_date date not null,
  status text not null default 'active' check (status in ('active','cancelled')),
  source_transaction_id uuid references public.transactions(id) on delete set null,
  converted boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.card_installment_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  installment_id uuid not null references public.card_installments(id) on delete cascade,
  sequence smallint not null check (sequence >= 1),
  due_date timestamptz not null,
  amount bigint not null check (amount > 0),
  principal_amount bigint not null check (principal_amount >= 0 and principal_amount <= amount),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (installment_id, sequence)
);

-- Migrasi kompatibel: rate bunga sebagai persen integer bps (10000 = 100%).
alter table public.card_installments add column if not exists fee_rate_bps integer not null default 0;
alter table public.card_installments drop constraint if exists card_installments_fee_rate_bps_check;
alter table public.card_installments add constraint card_installments_fee_rate_bps_check check (fee_rate_bps between 0 and 10000);

create index if not exists idx_card_installments_card on public.card_installments(credit_card_id);
create index if not exists idx_card_installment_entries_installment on public.card_installment_entries(installment_id, sequence);

create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lender_name text not null,
  principal bigint not null check (principal > 0),
  date timestamptz not null default now(),
  due_date timestamptz,
  status text not null default 'open' check (status in ('open','paid')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.receivables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  borrower_name text not null,
  principal bigint not null check (principal > 0),
  date timestamptz not null default now(),
  due_date timestamptz,
  status text not null default 'open' check (status in ('open','paid')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  amount bigint not null check (amount > 0),
  date timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.receivable_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receivable_id uuid not null references public.receivables(id) on delete cascade,
  amount bigint not null check (amount > 0),
  date timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null,
  -- Simbol pasar (mis. BTC, BBCA). Kosong untuk aset manual.
  symbol text not null default '',
  -- Sumber harga: manual, crypto (CoinGecko), atau idx (saham/ETF lewat proxy).
  market text not null default 'manual' check (market in ('manual','crypto','idx')),
  auto_price boolean not null default false,
  current_price bigint not null check (current_price > 0),
  price_source text not null default 'manual',
  last_price_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migrasi aman untuk database yang sudah ada.
alter table public.investments add column if not exists symbol text not null default '';
alter table public.investments add column if not exists market text not null default 'manual';
alter table public.investments add column if not exists auto_price boolean not null default false;
alter table public.investments add column if not exists price_source text not null default 'manual';
alter table public.investments add column if not exists last_price_at timestamptz;
alter table public.investments drop constraint if exists investments_market_check;
alter table public.investments add constraint investments_market_check check (market in ('manual','crypto','idx'));

create table if not exists public.investment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  investment_id uuid not null references public.investments(id) on delete cascade,
  type text not null check (type in ('buy','sell','price')),
  units_scaled bigint not null default 0 check (units_scaled >= 0),
  price bigint not null check (price > 0),
  amount bigint not null default 0 check (amount >= 0),
  ledger_id uuid,
  date timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pocket_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transfer_id uuid not null references public.transactions(id) on delete cascade,
  from_pocket_id uuid not null references public.pockets(id) on delete restrict,
  to_pocket_id uuid not null references public.pockets(id) on delete restrict,
  amount bigint not null check (amount > 0),
  date timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pockets_user on public.pockets(user_id);
create index if not exists idx_savings_goals_user on public.savings_goals(user_id);
create index if not exists idx_goal_allocations_goal on public.goal_allocations(goal_id, date desc);
create index if not exists idx_goal_allocations_wallet on public.goal_allocations(wallet_id);
create index if not exists idx_categories_user on public.categories(user_id);
create index if not exists idx_credit_cards_user on public.credit_cards(user_id);
create index if not exists idx_transactions_user_date on public.transactions(user_id, date desc);
create index if not exists idx_transactions_user_type on public.transactions(user_id, type);
create index if not exists idx_transactions_pocket on public.transactions(pocket_id);
create index if not exists idx_transactions_card on public.transactions(credit_card_id);
create index if not exists idx_transactions_ref on public.transactions(ref_id);
create index if not exists idx_debts_user on public.debts(user_id);
create index if not exists idx_receivables_user on public.receivables(user_id);
create index if not exists idx_debt_payments_debt on public.debt_payments(debt_id);
create index if not exists idx_receivable_payments_receivable on public.receivable_payments(receivable_id);
create index if not exists idx_investments_user on public.investments(user_id);
create index if not exists idx_investment_tx_investment on public.investment_transactions(investment_id, date desc);
create index if not exists idx_pocket_transfers_transfer on public.pocket_transfers(transfer_id);

-- Migrasi target tabungan versi lama (pockets.target_amount) menjadi kantong.
-- Target dinolkan setelah dimigrasikan agar aman dijalankan ulang.
do $$
declare p record;
declare g uuid;
begin
  for p in select * from public.pockets where coalesce(target_amount, 0) > 0 loop
    insert into public.savings_goals (user_id, name, color, icon, target_amount, note, created_at)
    values (
      p.user_id, p.name, coalesce(p.color, '#16A36A'),
      case when p.icon is null or p.icon = 'wallet' then 'piggy-bank' else p.icon end,
      p.target_amount, 'Dimigrasikan dari kantong lama', coalesce(p.created_at, now())
    )
    on conflict (user_id, name) do update set updated_at = now()
    returning id into g;

    if coalesce(p.balance, 0) > 0 then
      insert into public.goal_allocations (user_id, goal_id, wallet_id, amount, direction, date, note)
      values (p.user_id, g, p.id, p.balance, 'deposit', coalesce(p.created_at, now()), 'Saldo awal dimigrasikan');
    end if;

    update public.pockets set target_amount = 0, updated_at = now() where id = p.id;
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','pockets','categories','credit_cards','transactions','debts','receivables',
    'debt_payments','receivable_payments','investments','investment_transactions','pocket_transfers',
    'savings_goals','goal_allocations','card_installments','card_installment_entries'
  ] loop
    execute format('drop trigger if exists trg_updated_at on public.%I', t);
    execute format(
      'create trigger trg_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end $$;

-- Buat profil otomatis saat pengguna mendaftar via Supabase Auth.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', 'Pengguna'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
