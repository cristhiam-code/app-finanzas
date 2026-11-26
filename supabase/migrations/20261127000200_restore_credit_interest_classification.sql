-- Preserva la clasificación documental de intereses al restaurar respaldos.
-- Los respaldos antiguos sin estos campos se restauran como estimados.
create or replace function public.restore_user_snapshot(p_snapshot jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_collection text;
  v_allowed text[] := array['debts', 'payments', 'incomes', 'expenses', 'settings', 'credits'];
begin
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
  ) then raise exception 'La sección de créditos del respaldo está incompleta.'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  delete from public.app_data where owner_id = v_owner_id;
  foreach v_collection in array array['debts', 'payments', 'incomes', 'expenses', 'settings'] loop
    insert into public.app_data(owner_id, collection, id, data)
    select v_owner_id, v_collection, item.key, item.value
    from jsonb_each(p_snapshot -> v_collection) as item;
  end loop;

  if p_snapshot ? 'credits' then
    delete from public.credit_contracts where owner_id = v_owner_id;

    insert into public.credit_contracts (
      id, owner_id, direction, name, principal, interest_mode, frequency,
      interest_status, interest_evidence,
      start_date, first_due_date, installment_count, rate, rate_unit,
      fixed_interest_amount, fee_per_installment, single_interest_mode,
      originated_cash, source_legacy_debt_id, status, schedule_version,
      idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.direction, x.name, x.principal, x.interest_mode, x.frequency,
      coalesce(x.interest_status, 'estimated'), coalesce(x.interest_evidence, ''),
      x.start_date, x.first_due_date, x.installment_count, x.rate, x.rate_unit,
      x.fixed_interest_amount, x.fee_per_installment, x.single_interest_mode,
      x.originated_cash, x.source_legacy_debt_id, x.status, x.schedule_version,
      x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,contracts}') as x(
      id uuid, direction text, name text, principal bigint, interest_mode text, frequency text,
      interest_status text, interest_evidence text,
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
      allocation_mode, is_advance, idempotency_key, request_hash, created_at
    )
    select x.id, v_owner_id, x.credit_id, x.transaction_type, x.transaction_date, x.amount,
      x.principal_amount, x.interest_amount, x.fees_amount, x.cash_direction,
      x.allocation_mode, x.is_advance, x.idempotency_key, x.request_hash, coalesce(x.created_at, now())
    from jsonb_to_recordset(p_snapshot #> '{credits,transactions}') as x(
      id uuid, credit_id uuid, transaction_type text, transaction_date date, amount bigint,
      principal_amount bigint, interest_amount bigint, fees_amount bigint, cash_direction text,
      allocation_mode text, is_advance boolean, idempotency_key uuid, request_hash text, created_at timestamptz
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
  end if;
end;
$function$;
