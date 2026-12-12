-- 1. Actualizar restore_user_snapshot (borra credit_payment_reversals antes de credit_contracts)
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
      delete from public.credit_payment_reversals where owner_id = v_owner_id;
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
  exception
    when others then
      perform pg_catalog.set_config('app.nucleo_restore_user_snapshot', coalesce(v_previous_restore_flag, 'off'), true);
      raise;
  end;
end;
$function$;

-- 2. Actualizar handle_auth_user_before_delete con bandera controlada y orden limpio
CREATE OR REPLACE FUNCTION public.handle_auth_user_before_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev_delete_flag text;
begin
  v_prev_delete_flag := pg_catalog.current_setting('app.nucleo_deleting_auth_user', true);
  perform pg_catalog.set_config('app.nucleo_deleting_auth_user', 'on', true);

  begin
    delete from public.credit_payment_reversals where owner_id = old.id;
    delete from public.credit_contract_edits where owner_id = old.id;
    delete from public.credit_contract_deletions where owner_id = old.id;
    delete from public.credit_contracts where owner_id = old.id;
    delete from public.app_data where owner_id = old.id;
    delete from public.user_profiles where id = old.id;
    delete from public.consent_acceptances where owner_id = old.id;

    perform pg_catalog.set_config('app.nucleo_deleting_auth_user', coalesce(v_prev_delete_flag, 'off'), true);
    return old;
  exception
    when others then
      perform pg_catalog.set_config('app.nucleo_deleting_auth_user', coalesce(v_prev_delete_flag, 'off'), true);
      raise;
  end;
end;
$function$;

-- 3. Permitir excepción controlada en guard_closed_app_data_movements al borrar cuenta
CREATE OR REPLACE FUNCTION public.guard_closed_app_data_movements()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_closed_months jsonb;
  v_month text;
begin
  if pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true) = 'on'
     or pg_catalog.current_setting('app.nucleo_deleting_auth_user', true) = 'on' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    if old.collection in ('payments', 'incomes', 'expenses') then
      v_month := left(coalesce(old.data ->> 'date', ''), 7);
      if length(v_month) = 7 then
        select data into v_closed_months from public.app_data
        where owner_id = old.owner_id and collection = 'settings' and id = 'closed';
        if coalesce(v_closed_months, '{}'::jsonb) ? v_month then
          raise exception 'El mes % está cerrado. Reábrelo antes de modificar o eliminar movimientos.', v_month;
        end if;
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    if new.collection in ('payments', 'incomes', 'expenses') then
      v_month := left(coalesce(new.data ->> 'date', ''), 7);
      if length(v_month) = 7 then
        select data into v_closed_months from public.app_data
        where owner_id = new.owner_id and collection = 'settings' and id = 'closed';
        if coalesce(v_closed_months, '{}'::jsonb) ? v_month then
          raise exception 'El mes % está cerrado. Reábrelo antes de registrar o mover movimientos.', v_month;
        end if;
      end if;
    end if;
    return new;
  end if;
  return old;
end;
$function$;

-- 4. Permitir excepción controlada en enforce_linked_legacy_debt_immutability al borrar cuenta
CREATE OR REPLACE FUNCTION public.enforce_linked_legacy_debt_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true) = 'on'
     or pg_catalog.current_setting('app.nucleo_deleting_auth_user', true) = 'on' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if tg_op = 'DELETE' then
    if old.collection = 'debts' and nullif(old.data ->> 'linkedCreditId', '') is not null then
      raise exception 'Esta deuda fue trasladada al módulo de créditos y su historial está protegido.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.collection = 'debts'
     and nullif(old.data ->> 'linkedCreditId', '') is not null
     and (new.owner_id is distinct from old.owner_id
       or new.collection is distinct from old.collection
       or new.id is distinct from old.id
       or new.data is distinct from old.data) then
    raise exception 'Esta deuda fue trasladada al módulo de créditos y su historial está protegido.';
  end if;
  return new;
end;
$function$;

-- 5. Permitir excepción controlada en assert_legacy_credit_link_integrity al borrar cuenta
CREATE OR REPLACE FUNCTION public.assert_legacy_credit_link_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_owner_id uuid;
  v_credit_id uuid;
  v_debt_id text;
  v_linked_id text;
begin
  if coalesce(pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true), 'off') = 'on'
     or coalesce(pg_catalog.current_setting('app.nucleo_deleting_auth_user', true), 'off') = 'on' then
    return null;
  end if;

  if tg_table_name = 'credit_contracts' then
    if tg_op = 'DELETE' then
      v_owner_id := old.owner_id;
      v_credit_id := old.id;
      if exists (select 1 from public.app_data d where d.owner_id = v_owner_id
        and d.collection = 'debts' and d.data ->> 'linkedCreditId' = v_credit_id::text) then
        raise exception 'No se puede eliminar un crédito mientras su deuda histórica siga vinculada.';
      end if;
      return null;
    end if;
    v_owner_id := new.owner_id;
    v_credit_id := new.id;
    v_debt_id := new.source_legacy_debt_id;
    if v_debt_id is null then
      if exists (select 1 from public.app_data d where d.owner_id = v_owner_id
        and d.collection = 'debts' and d.data ->> 'linkedCreditId' = v_credit_id::text) then
        raise exception 'La deuda tradicional apunta a un crédito que no declara su origen.';
      end if;
      return null;
    end if;
    if new.direction <> 'payable' or new.originated_cash then
      raise exception 'Una deuda migrada debe ser por pagar y no puede generar un desembolso ficticio.';
    end if;
    if not exists (select 1 from public.app_data d where d.owner_id = v_owner_id
      and d.collection = 'debts' and d.id = v_debt_id) then
      raise exception 'La deuda tradicional de origen no existe o no pertenece al usuario.';
    end if;
    select d.data ->> 'linkedCreditId' into v_linked_id from public.app_data d
    where d.owner_id = v_owner_id and d.collection = 'debts' and d.id = v_debt_id;
    if v_linked_id is not null and v_linked_id <> v_credit_id::text then
      raise exception 'La deuda tradicional ya está vinculada a otro crédito.';
    end if;
    return null;
  end if;

  if tg_table_name = 'app_data' then
    if tg_op = 'DELETE' then
      v_owner_id := old.owner_id;
      v_debt_id := old.id;
      v_linked_id := nullif(old.data ->> 'linkedCreditId', '');
      if exists (select 1 from public.credit_contracts c where c.owner_id = v_owner_id
        and c.source_legacy_debt_id = v_debt_id)
        and not exists (select 1 from public.credit_contracts c where c.owner_id = v_owner_id
          and c.source_legacy_debt_id = v_debt_id and c.id::text = v_linked_id) then
        raise exception 'No se puede eliminar una deuda tradicional con un crédito migrado asociado.';
      end if;
      if v_linked_id is not null and not exists (select 1 from public.credit_contracts c
        where c.owner_id = v_owner_id and c.id::text = v_linked_id and c.source_legacy_debt_id = v_debt_id) then
        raise exception 'La deuda histórica contiene un vínculo de crédito inválido.';
      end if;
      return null;
    end if;
    if new.collection <> 'debts' then return null; end if;
    v_owner_id := new.owner_id;
    v_debt_id := new.id;
    v_linked_id := nullif(new.data ->> 'linkedCreditId', '');
    if v_linked_id is null then
      if exists (select 1 from public.credit_contracts c where c.owner_id = v_owner_id
        and c.source_legacy_debt_id = v_debt_id) then
        raise exception 'No se puede desvincular una deuda que ya tiene un crédito migrado.';
      end if;
      return null;
    end if;
    if not exists (select 1 from public.credit_contracts c where c.owner_id = v_owner_id
      and c.id::text = v_linked_id and c.source_legacy_debt_id = v_debt_id
      and c.direction = 'payable' and not c.originated_cash) then
      raise exception 'El vínculo de deuda tradicional y crédito no es recíproco o no es válido.';
    end if;
    return null;
  end if;
  return null;
end;
$function$;

-- 6. Revocar ejecución pública/autenticada de la función obsoleta restore_app_data
REVOKE EXECUTE ON FUNCTION public.restore_app_data(jsonb) FROM PUBLIC, anon, authenticated;