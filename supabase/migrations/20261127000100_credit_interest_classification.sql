-- Clasificación documental de intereses para créditos nuevos.
-- Los contratos existentes quedan como estimados; no se recalculan cronogramas ni pagos.
alter table public.credit_contracts
  add column interest_status text not null default 'estimated'
    check (interest_status in ('estimated', 'confirmed')),
  add column interest_evidence text not null default ''
    check (length(interest_evidence) <= 500),
  add constraint credit_contracts_confirmed_interest_has_evidence
    check (interest_status <> 'confirmed' or length(btrim(interest_evidence)) > 0);

create or replace function public.create_credit_contract_with_interest_classification(
  p_credit jsonb, p_schedule jsonb, p_record_disbursement boolean, p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_credit_id uuid;
  v_status text := coalesce(p_credit ->> 'interest_status', 'estimated');
  v_evidence text := btrim(coalesce(p_credit ->> 'interest_evidence', ''));
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para crear un crédito.'; end if;
  if v_status not in ('estimated', 'confirmed') or length(v_evidence) > 500
     or (v_status = 'confirmed' and length(v_evidence) = 0) then
    raise exception 'La clasificación del interés o su soporte no son válidos.';
  end if;

  -- Reutiliza el RPC original y sus validaciones/idempotencia. La operación completa
  -- permanece dentro de esta transacción, incluido el guardado de la metadata.
  v_credit_id := public.create_credit_contract(
    p_credit - 'interest_status' - 'interest_evidence',
    p_schedule, p_record_disbursement, p_idempotency_key
  );
  update public.credit_contracts
  set interest_status = v_status, interest_evidence = v_evidence
  where id = v_credit_id and owner_id = v_owner_id;
  if not found then raise exception 'No fue posible guardar la clasificación del interés.'; end if;
  return v_credit_id;
end;
$function$;

revoke all on function public.create_credit_contract_with_interest_classification(jsonb,jsonb,boolean,uuid) from public, anon;
grant execute on function public.create_credit_contract_with_interest_classification(jsonb,jsonb,boolean,uuid) to authenticated;
