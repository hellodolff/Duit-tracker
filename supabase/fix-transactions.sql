-- ============================================================
-- Duit Tracker — perbaikan constraint transaksi (aman dijalankan ulang)
-- Tempel di Supabase SQL Editor lalu Run.
--
-- Menyelesaikan error:
--   23514: check constraint "transactions_card_shape_check" ... is violated
--   23514: new row for relation "transactions" violates check constraint
--
-- Penyebab umum: data lama non-kartu masih menyimpan credit_card_id, atau
-- constraint lama berbeda dari definisi aplikasi terbaru.
-- ============================================================

-- 1) Tampilkan definisi constraint yang sedang aktif (muncul di hasil query).
select conname, pg_get_constraintdef(c.oid) as definisi
  from pg_constraint c
 where c.conrelid = 'public.transactions'::regclass
   and c.conname = 'transactions_card_shape_check';

-- 2) Pastikan kolom opsional memang ada dan boleh kosong.
alter table public.transactions add column if not exists credit_card_id uuid;
alter table public.transactions alter column pocket_id drop not null;

-- 3) Normalisasi data lama: transaksi non-kartu tidak boleh punya credit_card_id.
update public.transactions
   set credit_card_id = null
 where type not in (
   'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment'
 )
   and credit_card_id is not null;

-- 4) Pasang ulang daftar tipe yang diizinkan (termasuk penyesuaian saldo).
--    NOT VALID: baris lama tidak divalidasi ulang, baris baru tetap dicek.
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check check (type in (
  'income','expense','transfer','debt_disburse','debt_payment',
  'receivable_disburse','receivable_payment','invest_buy','invest_sell','invest_price',
  'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment',
  'adjustment_in','adjustment_out'
)) not valid;

-- 5) Pasang ulang constraint bentuk transaksi dengan definisi terbaru.
--    Cabang terakhir HANYA mengecualikan tipe kartu. Tipe non-kartu seperti
--    income/expense wajib punya credit_card_id null dan tidak boleh ikut
--    dimasukkan ke daftar NOT IN (bug lama yang membuat pemasukan ditolak).
alter table public.transactions drop constraint if exists transactions_card_shape_check;
alter table public.transactions add constraint transactions_card_shape_check check (
  (type in ('card_charge','card_refund') and credit_card_id is not null and pocket_id is null)
  or (type = 'card_payment' and credit_card_id is not null and pocket_id is not null)
  or (type = 'card_installment_charge' and credit_card_id is not null and pocket_id is null and ref_id is not null)
  or (type = 'card_installment_payment' and credit_card_id is not null and pocket_id is not null and ref_id is not null)
  or (type not in (
    'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment'
  ) and credit_card_id is null)
) not valid;

-- 6) Hapus check constraint lama lain di transactions yang mungkin masih
--    menolak baris baru (mis. sisa constraint bentuk transaksi dengan nama lain).
do $$
declare r record;
begin
  for r in
    select conname
      from pg_constraint c
     where c.conrelid = 'public.transactions'::regclass
       and c.contype = 'c'
       and c.conname not in (
         'transactions_amount_check','transactions_type_check','transactions_card_shape_check'
       )
       and (
         pg_get_constraintdef(c.oid) ilike '%credit_card_id%'
         or pg_get_constraintdef(c.oid) ilike '%pocket_id%'
         or pg_get_constraintdef(c.oid) ilike '%ref_id%'
         or pg_get_constraintdef(c.oid) ilike '%type%'
       )
  loop
    execute format('alter table public.transactions drop constraint %I', r.conname);
    raise notice 'Constraint lama dihapus: %', r.conname;
  end loop;
end $$;

-- 7) Opsional: kunci penuh setelah data lama benar-benar bersih.
--    Jalankan hanya jika kedua statement di bawah tidak menghasilkan error.
-- alter table public.transactions validate constraint transactions_type_check;
-- alter table public.transactions validate constraint transactions_card_shape_check;

-- 8) Cek status: convalidated = false berarti NOT VALID (baru dicek untuk baris baru).
select conname, convalidated, pg_get_constraintdef(c.oid) as definisi
  from pg_constraint c
 where c.conrelid = 'public.transactions'::regclass
   and c.contype = 'c'
 order by conname;
