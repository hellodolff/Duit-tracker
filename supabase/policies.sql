-- Jalankan setelah schema.sql.
alter table public.profiles enable row level security;
alter table public.pockets enable row level security;
alter table public.categories enable row level security;
alter table public.credit_cards enable row level security;
alter table public.transactions enable row level security;
alter table public.card_installments enable row level security;
alter table public.card_installment_entries enable row level security;
alter table public.debts enable row level security;
alter table public.receivables enable row level security;
alter table public.debt_payments enable row level security;
alter table public.receivable_payments enable row level security;
alter table public.investments enable row level security;
alter table public.investment_transactions enable row level security;
alter table public.pocket_transfers enable row level security;
alter table public.savings_goals enable row level security;
alter table public.goal_allocations enable row level security;

drop policy if exists "profile own select" on public.profiles;
create policy "profile own select" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "profile own update" on public.profiles;
create policy "profile own update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array[
    'pockets','categories','credit_cards','transactions','debts','receivables',
    'debt_payments','receivable_payments','investments','investment_transactions','pocket_transfers',
    'savings_goals','goal_allocations','card_installments','card_installment_entries'
  ] loop
    execute format('drop policy if exists %I on public.%I', 'own_select_' || t, t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', 'own_select_' || t, t);

    execute format('drop policy if exists %I on public.%I', 'own_insert_' || t, t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())', 'own_insert_' || t, t);

    execute format('drop policy if exists %I on public.%I', 'own_update_' || t, t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', 'own_update_' || t, t);

    execute format('drop policy if exists %I on public.%I', 'own_delete_' || t, t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())', 'own_delete_' || t, t);
  end loop;
end $$;
