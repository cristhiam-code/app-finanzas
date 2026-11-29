-- Preserve credit draft-edit audit history in user backups.
-- Backward compatible: snapshots created before this migration restore with an empty edit history.
CREATE OR REPLACE FUNCTION public.export_user_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_owner_id uuid := auth.uid();
  v_collection text;
  v_records jsonb;
  v_snapshot jsonb := '{}'::jsonb;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para exportar tus datos.'; end if;
  foreach v_collection in array array['debts', 'payments', 'incomes', 'expenses', 'settings'] loop
    select coalesce(jsonb_object_agg(id, data), '{}'::jsonb)
      into v_records
      from public.app_data
      where owner_id = v_owner_id and collection = v_collection;
    v_snapshot := jsonb_set(v_snapshot, array[v_collection], v_records, true);
  end loop;
  v_snapshot := jsonb_set(v_snapshot, '{credits}', jsonb_build_object(
    'contracts', coalesce((select jsonb_agg(to_jsonb(c) - 'owner_id' order by c.created_at) from public.credit_contracts c where c.owner_id = v_owner_id), '[]'::jsonb),
    'installments', coalesce((select jsonb_agg(to_jsonb(i) - 'owner_id' order by i.credit_id, i.installment_no, i.schedule_version) from public.credit_installments i where i.owner_id = v_owner_id), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) - 'owner_id' order by t.transaction_date, t.created_at) from public.credit_transactions t where t.owner_id = v_owner_id), '[]'::jsonb),
    'allocations', coalesce((select jsonb_agg(to_jsonb(a) - 'owner_id' order by a.created_at) from public.credit_payment_allocations a where a.owner_id = v_owner_id), '[]'::jsonb),
    'reversals', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.created_at) from public.credit_payment_reversals r where r.owner_id = v_owner_id), '[]'::jsonb),
    'deletions', coalesce((select jsonb_agg(to_jsonb(d) - 'owner_id' order by d.created_at) from public.credit_contract_deletions d where d.owner_id = v_owner_id), '[]'::jsonb),
    'edits', coalesce((select jsonb_agg(to_jsonb(e) - 'owner_id' order by e.created_at) from public.credit_contract_edits e where e.owner_id = v_owner_id), '[]'::jsonb)
  ), true);
  return v_snapshot;
end;
$function$;

CREATE OR REPLACE FUNCTION public.restore_user_snapshot(p_snapshot jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_owner_id uuid := auth.uid();
  v_collection text;
  v_allowed text[] := array['debts', 'payments', 'incomes', 'expenses', 'settings', 'credits'];
  v_previous_restore_flag text;
begin
  v_previous_restore_flag := pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true);
  perform pg_catalog.set_config('app.nucleo_restore_user_snapshot', 'on', true);
  if v_owner_id is null then raise exception 'Debes iniciar sesión para restaurar un respaldo.'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'El archivo de respaldo no tiene un formato válido.';
  end if;
  if exists (select 1 from jsonb_object_keys(p_snapshot) as keys(key) where not (keys.key = any(v_allowed))) then
    raise exception 'El respaldo contiene secciones no reconocidas.';
  end if;
  if exists (
    select 1 from unnest(array['debts', 'payments', 'incomes', 'expenses', 'settings']) as required(collection)
    where not (p_snapshot ? required.collection)
  ) then raise exception 'El respaldo está incompleto: debe incluir las cinco colecciones actuales.'; end if;
  foreach v_collection in array array['debts', 'payments', 'incomes', 'expenses', 'settings'] loop
    if jsonb_typeof(p_snapshot -> v_collection) is distinct from 'object' then
      raise exception 'La colección % no tiene un formato válido.', v_collection;
    end if;
  end loop;
  if p_snapshot ? 'credits' and (
    jsonb_typeof(p_snapshot -> 'credits') <> 'object'
    or jsonb_typeof(p_snapshot #> '{credits,contracts}') <> 'array'
    or jsonb_typeof(p_snapshot #> '{credits,installments}') <> 'array'
    or jsonb_typeof(p_snapshot #> '{credits,transactions}') <> 'array'
    or jsonb_typeof(p_snapshot #> '{credits,allocations}') <> 'array'
    or (p_snapshot #> '{credits,reversals}' is not null and jsonb_typeof(p_snapshot #> '{credits,reversals}') <> 'array')
    or (p_snapshot #> '{credits,deletions}' is not null and jsonb_typeof(p_snapshot #> '{credits,deletions}') <> 'array')
    or (p_snapshot #> '{credits,edits}' is not null and jsonb_typeof(p_snapshot #> '{credits,edits}') <> 'array')
  ) then raise exception 'La sección de créditos del respaldo está incompleta.'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  delete from public.app_data where owner_id = v_owner_id;
  foreach v_collection in array array['debts', 'payments', 'incomes', 'expenses', 'settings'] loop
    insert into public.app_data(owner_id, collection, id, data)
    select v_owner_id, v_collection, item.key, item.value
    from jsonb_each(p_snapshot -> v_collection) as item;
  end loop;

  if p_snapshot ? 'credits' then
    delete from public.credit_contract_edits where owner_id = v_owner_id;
    delete from public.credit_contract_deletions where owner_id = v_owner_id;
    delete from public.credit_contracts where owner_id = v_owner_id;

    insert into public.credit_contracts (
      id, owner_id, direction, name, principal, interest_mode, frequency,
      start_date, first_due_date, installment_count, rate, rate_unit,
      fixed_interest_amount, fee_per_installment, single_interest_mode,
      originated_cash, source_legacy_debt_id, status, schedule_version,
      idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.direction, x.name, x.principal, x.interest_mode, x.frequency,
      x.start_date, x.first_due_date, x.installment_count, x.rate, x.rate_unit,
      x.fixed_interest_amount, x.fee_per_installment, x.single_interest_mode,
      x.originated_cash, x.source_legacy_debt_id, x.status, x.schedule_version,
      x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,contracts}') as x(
      id uuid, direction text, name text, principal bigint, interest_mode text, frequency text,
      start_date date, first_due_date date, installment_count integer, rate numeric,
      rate_unit text, fixed_interest_amount bigint, fee_per_installment bigint,
      single_interest_mode text, originated_cash boolean, source_legacy_debt_id text,
      status text, schedule_version integer, idempotency_key uuid, request_hash text, created_at timestamptz
    );

    insert into public.credit_installments (
      id, owner_id, credit_id, installment_no, due_date, opening_balance,
      principal_due, interest_due, fees_due, total_due, schedule_version, is_current, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.installment_no, x.due_date, x.opening_balance,
      x.principal_due, x.interest_due, x.fees_due, x.total_due, x.schedule_version, x.is_current,
      coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,installments}') as x(
      id uuid, credit_id uuid, installment_no integer, due_date date, opening_balance bigint,
      principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint,
      schedule_version integer, is_current boolean, created_at timestamptz
    );

    insert into public.credit_transactions (
      id, owner_id, credit_id, transaction_type, transaction_date, amount,
      principal_amount, interest_amount, fees_amount, cash_direction,
      allocation_mode, is_advance, is_voided, voided_at, void_reason,
      idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.transaction_type, x.transaction_date, x.amount,
      x.principal_amount, x.interest_amount, x.fees_amount, x.cash_direction,
      x.allocation_mode, x.is_advance, coalesce(x.is_voided, false), x.voided_at, x.void_reason,
      x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,transactions}') as x(
      id uuid, credit_id uuid, transaction_type text, transaction_date date, amount bigint,
      principal_amount bigint, interest_amount bigint, fees_amount bigint, cash_direction text,
      allocation_mode text, is_advance boolean, is_voided boolean, voided_at timestamptz,
      void_reason text, idempotency_key uuid, request_hash text, created_at timestamptz
    );

    insert into public.credit_payment_allocations (
      id, owner_id, credit_id, transaction_id, installment_id, allocation_type,
      principal_amount, interest_amount, fees_amount, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.transaction_id, x.installment_id, x.allocation_type,
      x.principal_amount, x.interest_amount, x.fees_amount, coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,allocations}') as x(
      id uuid, credit_id uuid, transaction_id uuid, installment_id uuid, allocation_type text,
      principal_amount bigint, interest_amount bigint, fees_amount bigint, created_at timestamptz
    );

    insert into public.credit_payment_reversals (
      id, owner_id, credit_id, transaction_id, amount, principal_amount, interest_amount,
      fees_amount, reason, allocations_snapshot, idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.transaction_id, x.amount, x.principal_amount,
      x.interest_amount, x.fees_amount, x.reason, coalesce(x.allocations_snapshot, '[]'::jsonb),
      x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(coalesce(p_snapshot #> '{credits,reversals}', '[]'::jsonb)) as x(
      id uuid, credit_id uuid, transaction_id uuid, amount bigint, principal_amount bigint,
      interest_amount bigint, fees_amount bigint, reason text, allocations_snapshot jsonb,
      idempotency_key uuid, request_hash text, created_at timestamptz
    );

    insert into public.credit_contract_deletions (
      id, owner_id, credit_id, reason, snapshot, idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.reason, x.snapshot,
      x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(coalesce(p_snapshot #> '{credits,deletions}', '[]'::jsonb)) as x(
      id uuid, credit_id uuid, reason text, snapshot jsonb, idempotency_key uuid,
      request_hash text, created_at timestamptz
    );

    insert into public.credit_contract_edits (
      id, owner_id, credit_id, snapshot, idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.snapshot, x.idempotency_key, x.request_hash,
      coalesce(x.created_at, now())
    from jsonb_to_recordset(coalesce(p_snapshot #> '{credits,edits}', '[]'::jsonb)) as x(
      id uuid, credit_id uuid, snapshot jsonb, idempotency_key uuid, request_hash text, created_at timestamptz
    );
  end if;

  if exists (
    select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id is not null
      and (c.direction <> 'payable' or c.originated_cash
        or not exists (
          select 1 from public.app_data d
          where d.owner_id = c.owner_id and d.collection = 'debts'
            and d.id = c.source_legacy_debt_id
            and d.data ->> 'linkedCreditId' = c.id::text
        ))
  ) then
    raise exception 'El respaldo contiene un crédito migrado sin vínculo recíproco válido.';
  end if;

  if exists (
    select 1 from public.app_data d
    where d.owner_id = v_owner_id and d.collection = 'debts'
      and nullif(d.data ->> 'linkedCreditId', '') is not null
      and not exists (
        select 1 from public.credit_contracts c
        where c.owner_id = d.owner_id and c.id::text = d.data ->> 'linkedCreditId'
          and c.source_legacy_debt_id = d.id and c.direction = 'payable' and not c.originated_cash
      )
  ) then
    raise exception 'El respaldo contiene una deuda tradicional vinculada sin su crédito correspondiente.';
  end if;
  perform pg_catalog.set_config('app.nucleo_restore_user_snapshot', coalesce(v_previous_restore_flag, 'off'), true);
end;
$function$;
