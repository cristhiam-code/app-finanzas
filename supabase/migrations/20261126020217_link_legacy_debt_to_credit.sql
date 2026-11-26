-- Phase A: one-to-one, transactional legacy debt migration and immutable history.
create unique index if not exists credit_contracts_owner_legacy_debt_unique
  on public.credit_contracts(owner_id, source_legacy_debt_id)
  where source_legacy_debt_id is not null;

create or replace function public.enforce_linked_legacy_debt_immutability()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true) = 'on' then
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
revoke all on function public.enforce_linked_legacy_debt_immutability() from public, anon, authenticated;
drop trigger if exists app_data_legacy_debt_immutable on public.app_data;
create trigger app_data_legacy_debt_immutable before update or delete on public.app_data
for each row execute function public.enforce_linked_legacy_debt_immutability();

create or replace function public.assert_legacy_credit_link_integrity()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner_id uuid;
  v_credit_id uuid;
  v_debt_id text;
  v_linked_id text;
begin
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
revoke all on function public.assert_legacy_credit_link_integrity() from public, anon, authenticated;
drop trigger if exists credit_contracts_legacy_link_integrity on public.credit_contracts;
create constraint trigger credit_contracts_legacy_link_integrity
after insert or update or delete on public.credit_contracts
deferrable initially deferred for each row execute function public.assert_legacy_credit_link_integrity();
drop trigger if exists app_data_legacy_link_integrity on public.app_data;
create constraint trigger app_data_legacy_link_integrity
after insert or update or delete on public.app_data
deferrable initially deferred for each row execute function public.assert_legacy_credit_link_integrity();

create or replace function public.migrate_legacy_debt_to_credit(
  p_legacy_debt_id text, p_credit jsonb, p_schedule jsonb, p_idempotency_key uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_debt_data jsonb;
  v_credit jsonb;
  v_credit_id uuid;
  v_existing_id uuid;
  v_existing_source text;
  v_linked_id text;
  v_result uuid;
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
  v_result := public.create_credit_contract(v_credit, p_schedule, false, p_idempotency_key);
  if v_linked_id is null then
    update public.app_data set data = jsonb_set(data, '{linkedCreditId}', to_jsonb(v_result::text), true),
      updated_at = now()
    where owner_id = v_owner_id and collection = 'debts' and id = p_legacy_debt_id;
    if not found then raise exception 'No se pudo conservar el vínculo con la deuda histórica.'; end if;
  end if;
  return v_result;
end;
$function$;
revoke all on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.migrate_legacy_debt_to_credit(text, jsonb, jsonb, uuid) to authenticated;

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
begin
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
end;
$function$

