-- The migration RPC only transfers a verified, interest-free principal-only loan.
CREATE OR REPLACE FUNCTION public.migrate_legacy_debt_to_credit(p_legacy_debt_id text, p_credit jsonb, p_schedule jsonb, p_idempotency_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_owner_id uuid := auth.uid();
  v_debt_data jsonb;
  v_credit jsonb;
  v_credit_id uuid;
  v_existing_id uuid;
  v_existing_source text;
  v_linked_id text;
  v_result uuid;
  v_initial_balance bigint;
  v_capital_paid bigint := 0;
  v_unclassified_count integer := 0;
  v_requested_principal bigint;
  v_previous_migration_flag text;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para trasladar una deuda.'; end if;
  if nullif(btrim(coalesce(p_legacy_debt_id, '')), '') is null
     or p_credit is null or jsonb_typeof(p_credit) <> 'object'
     or p_schedule is null or jsonb_typeof(p_schedule) <> 'array'
     or jsonb_array_length(p_schedule) = 0 or p_idempotency_key is null then
    raise exception 'Los datos para trasladar la deuda no son válidos.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));

  select data into v_debt_data from public.app_data
  where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id for update;
  if not found then raise exception 'La deuda tradicional no existe o no pertenece a tu cuenta.'; end if;
  if coalesce(v_debt_data ->> 'kind', 'loan') <> 'loan' then
    raise exception 'Solo se pueden trasladar préstamos tradicionales, no tarjetas ni otras obligaciones.';
  end if;
  if v_debt_data ->> 'balanceType' is distinct from 'principal_only' then
    raise exception 'Solo se pueden trasladar deudas cuyo saldo esté confirmado como capital pendiente.';
  end if;
  if coalesce(v_debt_data ->> 'interestStatus', 'unknown') <> 'none' then
    raise exception 'Solo se pueden trasladar deudas con intereses confirmados como inexistentes.';
  end if;
  if coalesce((v_debt_data ->> 'monthlyInterest')::numeric, 0) > 0
     or coalesce((v_debt_data ->> 'interestRate')::numeric, 0) > 0 then
    raise exception 'El historial contiene intereses; no se puede trasladar como deuda sin intereses.';
  end if;
  if coalesce(v_debt_data ->> 'initialAmount', '') !~ '^[0-9]+
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
     or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0
     or coalesce((p_credit ->> 'fee_per_installment')::bigint, 0) <> 0 then
    raise exception 'La deuda original no genera intereses ni cargos periódicos; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
;
     or coalesce(v_debt_data ->> 'interestRate', '0') !~ '^[0-9]+
  if coalesce(v_debt_data ->> 'initialAmount', '') !~ '^[0-9]+$' then
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if v_debt_data ->> 'interestStatus' = 'none'
     and (coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
       or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0) then
    raise exception 'La deuda original no genera intereses; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
; then
    raise exception 'El historial contiene condiciones de interés no válidas.';
  end if;
  if coalesce((v_debt_data ->> 'monthlyInterest')::numeric, 0) > 0
     or coalesce((v_debt_data ->> 'interestRate')::numeric, 0) > 0 then
    raise exception 'El historial contiene intereses; no se puede trasladar como deuda sin intereses.';
  end if;
  if coalesce(v_debt_data ->> 'initialAmount', '') !~ '^[0-9]+$' then
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if v_debt_data ->> 'interestStatus' = 'none'
     and (coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
       or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0) then
    raise exception 'La deuda original no genera intereses; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
;;
revoke all on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) to authenticated;
 then
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
     or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0
     or coalesce((p_credit ->> 'fee_per_installment')::bigint, 0) <> 0 then
    raise exception 'La deuda original no genera intereses ni cargos periódicos; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
;
     or coalesce(v_debt_data ->> 'interestRate', '0') !~ '^[0-9]+
  if coalesce(v_debt_data ->> 'initialAmount', '') !~ '^[0-9]+$' then
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if v_debt_data ->> 'interestStatus' = 'none'
     and (coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
       or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0) then
    raise exception 'La deuda original no genera intereses; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
; then
    raise exception 'El historial contiene condiciones de interés no válidas.';
  end if;
  if coalesce((v_debt_data ->> 'monthlyInterest')::numeric, 0) > 0
     or coalesce((v_debt_data ->> 'interestRate')::numeric, 0) > 0 then
    raise exception 'El historial contiene intereses; no se puede trasladar como deuda sin intereses.';
  end if;
  if coalesce(v_debt_data ->> 'initialAmount', '') !~ '^[0-9]+$' then
    raise exception 'El saldo inicial de la deuda no tiene un formato válido.';
  end if;
  v_initial_balance := (v_debt_data ->> 'initialAmount')::bigint;

  with payment_rows as (
    select
      p.data,
      case when p.data ? 'parts' and jsonb_typeof(p.data -> 'parts') <> 'null'
        then true else false end as has_parts
    from public.app_data p
    where p.owner_id = v_owner_id and p.collection = 'payments'
      and p.data ->> 'debtId' = p_legacy_debt_id
  ),
  validated as (
    select data, has_parts,
      case
        when has_parts then
          case
            when coalesce(data #>> '{parts,allocationKnown}', 'true') <> 'true' then false
            when coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,capital}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,interest}', '') ~ '^[0-9]+$'
              and coalesce(data #>> '{parts,fees}', '') ~ '^[0-9]+$'
            then (data #>> '{parts,capital}')::numeric
              + (data #>> '{parts,interest}')::numeric
              + (data #>> '{parts,fees}')::numeric = (data ->> 'amount')::numeric
            else false
          end
        else data ->> 'type' in ('capital', 'interes')
          and coalesce(data ->> 'amount', '') ~ '^[0-9]+$'
      end as allocation_known
    from payment_rows
  )
  select count(*) filter (where not allocation_known),
    coalesce(sum(case
      when allocation_known and has_parts then (data #>> '{parts,capital}')::bigint
      when allocation_known and data ->> 'type' = 'capital' then (data ->> 'amount')::bigint
      else 0 end), 0)
  into v_unclassified_count, v_capital_paid
  from validated;

  if v_unclassified_count > 0 then
    raise exception 'Hay pagos históricos sin desglose confirmado; concílialos antes del traslado.';
  end if;
  if v_capital_paid > v_initial_balance then
    raise exception 'Los abonos de capital superan el saldo inicial; la deuda requiere conciliación manual.';
  end if;
  if coalesce(p_credit ->> 'principal', '') !~ '^[0-9]+$' then
    raise exception 'El capital trasladado debe ser un valor entero válido.';
  end if;
  v_requested_principal := (p_credit ->> 'principal')::bigint;
  if v_requested_principal <> v_initial_balance - v_capital_paid
     or v_requested_principal <= 0 then
    raise exception 'El capital del nuevo cronograma no coincide con el saldo de capital pendiente del historial.';
  end if;
  if v_debt_data ->> 'interestStatus' = 'none'
     and (coalesce((p_credit ->> 'rate')::numeric, 0) <> 0
       or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0) <> 0) then
    raise exception 'La deuda original no genera intereses; el nuevo cronograma no puede añadirlos.';
  end if;

  select id, source_legacy_debt_id into v_existing_id, v_existing_source
  from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_source is distinct from p_legacy_debt_id then
      raise exception 'La clave de operación ya está asociada a otro crédito.';
    end if;
    v_credit_id := v_existing_id;
  else
    v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  end if;
  v_linked_id := nullif(v_debt_data ->> 'linkedCreditId', '');
  if v_linked_id is not null and v_linked_id <> v_credit_id::text then
    raise exception 'Esta deuda ya fue trasladada a otro crédito.';
  end if;
  if v_linked_id is null and exists (select 1 from public.credit_contracts c
    where c.owner_id = v_owner_id and c.source_legacy_debt_id = p_legacy_debt_id) then
    raise exception 'Ya existe un crédito asociado a esta deuda; revisa la integridad antes de continuar.';
  end if;

  v_credit := jsonb_set(coalesce(p_credit, '{}'::jsonb), '{id}', to_jsonb(v_credit_id::text), true);
  v_credit := jsonb_set(v_credit, '{direction}', to_jsonb('payable'::text), true);
  v_credit := jsonb_set(v_credit, '{source_legacy_debt_id}', to_jsonb(p_legacy_debt_id), true);
  v_previous_migration_flag := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', 'on', true);
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  perform pg_catalog.set_config('app.nucleo_legacy_migration', coalesce(v_previous_migration_flag, 'off'), true);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$
;;
revoke all on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) to authenticated;
