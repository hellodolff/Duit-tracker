-- Jalankan setelah functions.sql di Supabase SQL Editor.
-- Aman dijalankan ulang. Diperlukan jika muncul: permission denied for table profiles.

grant usage on schema public to authenticated;

do $$
declare
  t text;
  missing text[] := '{}';
begin
  foreach t in array array[
    'profiles','pockets','categories','credit_cards','transactions','debts','receivables',
    'debt_payments','receivable_payments','investments','investment_transactions','pocket_transfers',
    'savings_goals','goal_allocations','card_installments','card_installment_entries'
  ] loop
    -- Lewati tabel yang belum dibuat agar skrip tidak berhenti dengan 42P01.
    if to_regclass('public.' || t) is null then
      missing := missing || t;
      continue;
    end if;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  if array_length(missing, 1) is not null then
    raise warning 'Tabel belum ada: %. Jalankan schema.sql lebih dulu, lalu ulangi skrip ini.', array_to_string(missing, ', ');
  end if;
end $$;

-- Pastikan RLS dan policy profil tetap benar (id profil = auth.uid()).
alter table public.profiles enable row level security;

drop policy if exists "profile own select" on public.profiles;
create policy "profile own select" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profile own update" on public.profiles;
create policy "profile own update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Pastikan fungsi RPC tetap bisa dipanggil pengguna login.
grant execute on function public.recalculate_pocket_balances() to authenticated;
grant execute on function public.apply_financial_changes(jsonb) to authenticated;
