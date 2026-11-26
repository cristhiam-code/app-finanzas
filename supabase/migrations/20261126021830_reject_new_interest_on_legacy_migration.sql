-- Do not let a client add interest or periodic fees while migrating a no-interest debt.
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
    if coalesce(v_migration_flag, 'off') <> 'on'
       and coalesce(v_restore_flag, 'off') <> 'on' then
      raise exception 'Los vínculos de deudas tradicionales solo pueden crearse mediante el proceso de traslado validado.';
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
$function$
;
revoke all on function public.guard_legacy_credit_contract_write() from public, anon, authenticated;
