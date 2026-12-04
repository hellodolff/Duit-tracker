-- Jalankan setelah policies.sql.
create or replace function public.recalculate_pocket_balances()
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.pockets p
     set balance = coalesce((
           select sum(case
             when t.type in ('income','debt_disburse','receivable_payment','invest_sell','adjustment_in') then t.amount
             when t.type in ('expense','debt_payment','receivable_disburse','invest_buy','card_payment','card_installment_payment','adjustment_out') then -t.amount
             when t.type = 'transfer' and t.to_pocket_id = p.id then t.amount
             when t.type = 'transfer' and t.pocket_id = p.id then -t.amount
             else 0
           end)::bigint
             from public.transactions t
            where t.user_id = auth.uid()
              and (t.pocket_id = p.id or t.to_pocket_id = p.id)
         ), 0::bigint),
         updated_at = now()
   where p.user_id = auth.uid();

  if exists (
    select 1
      from public.pockets p
     where p.user_id = auth.uid()
       and p.balance < 0
       and not coalesce((
             select pr.allow_negative
               from public.profiles pr
              where pr.id = auth.uid()
           ), false)
  ) then
    raise exception 'Saldo wallet tidak mencukupi.';
  end if;
end $$;

create or replace function public.apply_financial_changes(p_changes jsonb)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  v_table text;
  v_ids jsonb;
  v_rows jsonb;
  v_row jsonb;
  v_id uuid;
  v_type text;
  v_cols text;
  v_updated integer;
  allowed text[] := array[
    'pockets','categories','credit_cards','transactions','debts','receivables',
    'debt_payments','receivable_payments','investments','investment_transactions','pocket_transfers',
    'savings_goals','goal_allocations','card_installments','card_installment_entries'
  ];
begin
  if auth.uid() is null then
    raise exception 'Sesi tidak valid. Silakan masuk kembali.';
  end if;

  for v_table, v_ids in
    select key, value
      from jsonb_each(coalesce(p_changes->'deletes', '{}'::jsonb))
  loop
    if not (v_table = any(allowed)) then
      raise exception 'Tabel tidak diizinkan: %', v_table;
    end if;
    for v_id in
      select value::uuid
        from jsonb_array_elements_text(v_ids)
    loop
      execute format('delete from public.%I where id = $1 and user_id = auth.uid()', v_table) using v_id;
    end loop;
  end loop;

  for v_table, v_rows in
    select key, value
      from jsonb_each(coalesce(p_changes->'puts', '{}'::jsonb))
  loop
    if not (v_table = any(allowed)) then
      raise exception 'Tabel tidak diizinkan: %', v_table;
    end if;

    -- Jangan hapus-lalu-insert baris induk (wallet, kartu, investasi, kantong).
    -- Tabel anak memakai foreign key, sehingga pola itu bisa gagal atau
    -- menghapus data anak lewat cascade. Upsert menjaga id dan relasi tetap utuh.
    select string_agg(format('%I', attname), ', ' order by attnum)
      into v_cols
      from pg_attribute
     where attrelid = format('public.%I', v_table)::regclass
       and attnum > 0
       and not attisdropped
       and attname <> 'id';

    if v_cols is null then
      raise exception 'Tabel tidak memiliki kolom yang bisa diperbarui: %', v_table;
    end if;

    for v_row in
      select value
        from jsonb_array_elements(v_rows)
    loop
      if (v_row->>'user_id') is null or (v_row->>'user_id')::uuid <> auth.uid() then
        raise exception 'Data bukan milik pengguna ini.';
      end if;

      -- Normalisasi bentuk transaksi agar tidak melanggar transactions_card_shape_check.
      -- Klien lama bisa mengirim kunci yang hilang/bernilai lama; paksa null sesuai tipe.
      if v_table = 'transactions' then
        v_type := coalesce(v_row->>'type', '');
        if v_type not in (
          'card_charge','card_refund','card_payment','card_installment_charge','card_installment_payment'
        ) then
          v_row := jsonb_set(v_row, '{credit_card_id}', 'null'::jsonb, true);
          if v_type <> 'transfer' then
            v_row := jsonb_set(v_row, '{to_pocket_id}', 'null'::jsonb, true);
          end if;
        elsif v_type in ('card_charge','card_refund','card_installment_charge') then
          v_row := jsonb_set(v_row, '{pocket_id}', 'null'::jsonb, true);
        end if;
      end if;

      v_id := (v_row->>'id')::uuid;
      execute format(
        'update public.%I t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where t.id = $2 and t.user_id = auth.uid()',
        v_table, v_cols, v_cols, v_table
      ) using v_row, v_id;
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        execute format(
          'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)',
          v_table, v_table
        ) using v_row;
      end if;
    end loop;
  end loop;

  perform public.recalculate_pocket_balances();
  return true;
end $$;

revoke all on function public.recalculate_pocket_balances() from public;
revoke all on function public.apply_financial_changes(jsonb) from public;
grant execute on function public.recalculate_pocket_balances() to authenticated;
grant execute on function public.apply_financial_changes(jsonb) to authenticated;
