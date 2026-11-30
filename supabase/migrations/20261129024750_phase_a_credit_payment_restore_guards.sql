-- Allow normal lifecycle updates on already-migrated legacy credits.
-- New legacy links remain restricted to the validated migration/restore paths.
CREATE OR REPLACE FUNCTION public.guard_legacy_credit_contract_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_migration_flag text := pg_catalog.current_setting('app.nucleo_legacy_migration', true);
  v_restore_flag text := pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true);
  v_debt_data jsonb;
begin
  if new.source_legacy_debt_id is not null then
    if tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.source_legacy_debt_id is null) then
      if coalesce(v_migration_flag, 'off') <> 'on'
         and coalesce(v_restore_flag, 'off') <> 'on' then
        raise exception 'Los vínculos de deudas tradicionales solo pueden crearse mediante el proceso de traslado validado.';
      end if;
    end if;

    select data into v_debt_data from public.app_data
    where owner_id = new.owner_id and collection = 'debts' and id = new.source_legacy_debt_id;
    if not found
       or coalesce(v_debt_data ->> 'kind', 'loan') <> 'loan'
       or v_debt_data ->> 'balanceType' is distinct from 'principal_only'
       or v_debt_data ->> 'interestStatus' is distinct from 'none'
       or coalesce((v_debt_data ->> 'monthlyInterest')::numeric, 0) > 0
       or coalesce((v_debt_data ->> 'interestRate')::numeric, 0) > 0
       or coalesce(new.rate, 0) <> 0
       or coalesce(new.fixed_interest_amount, 0) <> 0
       or coalesce(new.fee_per_installment, 0) <> 0
       or new.direction <> 'payable' or new.originated_cash then
      raise exception 'Solo se pueden vincular préstamos de capital confirmado, sin intereses y sin desembolso nuevo.';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.source_legacy_debt_id is not null
     and coalesce(v_restore_flag, 'off') <> 'on'
     and (
       new.source_legacy_debt_id is distinct from old.source_legacy_debt_id
       or new.owner_id is distinct from old.owner_id
       or new.id is distinct from old.id
       or new.direction is distinct from old.direction
       or new.originated_cash is distinct from old.originated_cash
     ) then
    raise exception 'El vínculo de una deuda migrada es inmutable; utiliza el proceso controlado de restauración.';
  end if;
  return new;
end;
$function$;

-- During snapshot restoration, temporary delete/reinsert steps are not a
-- user-visible unlink. restore_user_snapshot validates reciprocal links
-- before it completes, so skip the row-level invariant mid-restore.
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
  if coalesce(pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true), 'off') = 'on' then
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
