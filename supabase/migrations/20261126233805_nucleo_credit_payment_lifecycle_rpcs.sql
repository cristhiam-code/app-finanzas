-- Owner-scoped RPCs for credit payment reversal, replacement and contract deletion.
create or replace function public.reverse_credit_payment(p_transaction_id uuid, p_reason text, p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_tx public.credit_transactions%rowtype;
  v_credit public.credit_contracts%rowtype;
  v_existing public.credit_payment_reversals%rowtype;
  v_allocations jsonb;
  v_has_extra boolean;
  v_balance bigint;
  v_request_hash text;
  v_closed_months jsonb;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para anular un pago.'; end if;
  if p_transaction_id is null or p_idempotency_key is null or length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Indica un motivo válido de entre 5 y 500 caracteres.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  v_request_hash := md5(concat_ws('|', p_transaction_id::text, btrim(p_reason)));
  select * into v_existing from public.credit_payment_reversals where owner_id=v_owner_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_request_hash then raise exception 'La clave de anulación ya se utilizó con datos diferentes.'; end if;
    return v_existing.transaction_id;
  end if;
  select * into v_tx from public.credit_transactions where id=p_transaction_id and owner_id=v_owner_id for update;
  if not found then raise exception 'No encontramos ese movimiento de crédito.'; end if;
  if v_tx.transaction_type <> 'payment' then raise exception 'Solo se pueden anular pagos; el desembolso inicial pertenece al contrato.'; end if;
  select data into v_closed_months from public.app_data where owner_id=v_owner_id and collection='settings' and id='closed';
  if coalesce(v_closed_months,'{}'::jsonb) ? to_char(v_tx.transaction_date,'YYYY-MM') then
    raise exception 'El mes del pago está cerrado. Reábrelo antes de anular movimientos.';
  end if;
  if v_tx.is_voided then raise exception 'Este pago ya fue anulado.'; end if;
  select * into v_credit from public.credit_contracts where id=v_tx.credit_id and owner_id=v_owner_id for update;
  if not found then raise exception 'No encontramos el contrato asociado al pago.'; end if;
  if exists(select 1 from public.credit_transactions later where later.owner_id=v_owner_id and later.credit_id=v_tx.credit_id
    and later.transaction_type='payment' and not later.is_voided and (later.created_at,later.id)>(v_tx.created_at,v_tx.id)) then
    raise exception 'Para mantener el cronograma, anula primero los pagos posteriores de este crédito.';
  end if;
  select exists(select 1 from public.credit_payment_allocations a where a.owner_id=v_owner_id and a.credit_id=v_tx.credit_id
    and a.transaction_id=v_tx.id and a.allocation_type='extra_principal') into v_has_extra;
  if v_has_extra then raise exception 'Este pago incluye un abono extraordinario que recalculó el cronograma. No se puede anular automáticamente sin reconstruir ese recálculo.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'installment_id',a.installment_id,'allocation_type',a.allocation_type,
    'principal_amount',a.principal_amount,'interest_amount',a.interest_amount,'fees_amount',a.fees_amount) order by a.created_at),'[]'::jsonb)
  into v_allocations from public.credit_payment_allocations a where a.owner_id=v_owner_id and a.credit_id=v_tx.credit_id and a.transaction_id=v_tx.id;
  if coalesce((select sum((item->>'principal_amount')::bigint+(item->>'interest_amount')::bigint+(item->>'fees_amount')::bigint)
    from jsonb_array_elements(v_allocations) as rows(item)),0) <> v_tx.amount then
    raise exception 'Las asignaciones guardadas no coinciden con el pago; se requiere revisión controlada.';
  end if;
  insert into public.credit_payment_reversals(owner_id,credit_id,transaction_id,amount,principal_amount,interest_amount,fees_amount,reason,allocations_snapshot,idempotency_key,request_hash)
  values(v_owner_id,v_tx.credit_id,v_tx.id,v_tx.amount,v_tx.principal_amount,v_tx.interest_amount,v_tx.fees_amount,btrim(p_reason),v_allocations,p_idempotency_key,v_request_hash);
  delete from public.credit_payment_allocations where owner_id=v_owner_id and credit_id=v_tx.credit_id and transaction_id=v_tx.id;
  update public.credit_transactions set is_voided=true,voided_at=now(),void_reason=btrim(p_reason) where id=v_tx.id and owner_id=v_owner_id;
  select greatest(0,v_credit.principal-coalesce(sum(t.principal_amount),0)) into v_balance
  from public.credit_transactions t where t.owner_id=v_owner_id and t.credit_id=v_tx.credit_id and t.transaction_type='payment' and not t.is_voided;
  update public.credit_contracts set status=case when v_balance=0 then 'settled' else 'active' end where id=v_tx.credit_id and owner_id=v_owner_id;
  return v_tx.id;
end;
$function$;
create or replace function public.replace_credit_payment(p_transaction_id uuid,p_payment_date date,p_amount bigint,p_manual_allocations jsonb,p_is_advance boolean,p_reason text,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=''
as $function$
declare v_owner_id uuid:=auth.uid(); v_tx public.credit_transactions%rowtype; v_new_id uuid;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para editar pagos.'; end if;
  if p_transaction_id is null or p_payment_date is null or p_amount is null or p_amount<=0 or p_idempotency_key is null
    or p_manual_allocations is null or jsonb_typeof(p_manual_allocations)<>'array'
    or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Los datos para editar el pago no son válidos.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text,78123641));
  select * into v_tx from public.credit_transactions where id=p_transaction_id and owner_id=v_owner_id for update;
  if not found or v_tx.transaction_type<>'payment' then raise exception 'No encontramos un pago editable de esta cuenta.'; end if;
  if exists(select 1 from public.credit_payment_allocations a where a.owner_id=v_owner_id and a.transaction_id=p_transaction_id and a.allocation_type='extra_principal') then
    raise exception 'Este pago incluye un abono extraordinario; requiere una corrección especializada.';
  end if;
  perform public.reverse_credit_payment(p_transaction_id,btrim(p_reason),p_idempotency_key);
  v_new_id:=public.record_credit_payment(v_tx.credit_id,p_payment_date,p_amount,'manual',p_manual_allocations,coalesce(p_is_advance,false),0,null,'[]'::jsonb,p_idempotency_key);
  return v_new_id;
end;
$function$;
create or replace function public.delete_credit_contract(p_credit_id uuid,p_reason text,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=''
as $function$
declare v_owner_id uuid:=auth.uid(); v_credit public.credit_contracts%rowtype; v_existing public.credit_contract_deletions%rowtype; v_snapshot jsonb; v_request_hash text;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para eliminar un crédito.'; end if;
  if p_credit_id is null or p_idempotency_key is null or length(btrim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Indica un motivo válido de entre 5 y 500 caracteres.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text,78123641));
  v_request_hash:=md5(concat_ws('|',p_credit_id::text,btrim(p_reason)));
  select * into v_existing from public.credit_contract_deletions where owner_id=v_owner_id and idempotency_key=p_idempotency_key;
  if found then if v_existing.request_hash<>v_request_hash then raise exception 'La clave de eliminación ya se utilizó con datos diferentes.'; end if; return v_existing.credit_id; end if;
  select * into v_credit from public.credit_contracts where id=p_credit_id and owner_id=v_owner_id for update;
  if not found then raise exception 'No encontramos ese crédito.'; end if;
  if exists(select 1 from public.credit_transactions t where t.owner_id=v_owner_id and t.credit_id=p_credit_id and t.transaction_type='payment') then
    raise exception 'Este crédito ya tiene historial de pagos. Anula los pagos desde la aplicación; el contrato no se puede eliminar.';
  end if;
  select jsonb_build_object('contract',to_jsonb(v_credit),
    'installments',coalesce((select jsonb_agg(to_jsonb(i) order by i.installment_no,i.schedule_version) from public.credit_installments i where i.owner_id=v_owner_id and i.credit_id=p_credit_id),'[]'::jsonb),
    'transactions',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.credit_transactions t where t.owner_id=v_owner_id and t.credit_id=p_credit_id),'[]'::jsonb))
  into v_snapshot;
  insert into public.credit_contract_deletions(owner_id,credit_id,reason,snapshot,idempotency_key,request_hash)
  values(v_owner_id,p_credit_id,btrim(p_reason),v_snapshot,p_idempotency_key,v_request_hash);
  delete from public.credit_contracts where id=p_credit_id and owner_id=v_owner_id;
  return p_credit_id;
end;
$function$;
create or replace function public.create_credit_contract_with_interest_classification(p_credit jsonb,p_schedule jsonb,p_record_disbursement boolean,p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path=''
as $function$
declare v_owner_id uuid:=auth.uid(); v_credit_id uuid; v_status text:=coalesce(p_credit->>'interest_status','estimated'); v_evidence text:=btrim(coalesce(p_credit->>'interest_evidence',''));
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para crear un crédito.'; end if;
  if v_status not in ('estimated','confirmed') or length(v_evidence)>500 or (v_status='confirmed' and length(v_evidence)=0) then
    raise exception 'La clasificación del interés o su soporte no son válidos.';
  end if;
  v_credit_id:=public.create_credit_contract(p_credit,p_schedule,p_record_disbursement,p_idempotency_key);
  update public.credit_contracts set interest_status=v_status,interest_evidence=v_evidence where id=v_credit_id and owner_id=v_owner_id;
  if not found then raise exception 'No fue posible guardar la clasificación del interés.'; end if;
  return v_credit_id;
end;
$function$;
revoke all on function public.reverse_credit_payment(uuid,text,uuid) from public,anon;
revoke all on function public.replace_credit_payment(uuid,date,bigint,jsonb,boolean,text,uuid) from public,anon;
revoke all on function public.delete_credit_contract(uuid,text,uuid) from public,anon;
revoke all on function public.create_credit_contract_with_interest_classification(jsonb,jsonb,boolean,uuid) from public,anon;
grant execute on function public.reverse_credit_payment(uuid,text,uuid) to authenticated;
grant execute on function public.replace_credit_payment(uuid,date,bigint,jsonb,boolean,text,uuid) to authenticated;
grant execute on function public.delete_credit_contract(uuid,text,uuid) to authenticated;
grant execute on function public.create_credit_contract_with_interest_classification(jsonb,jsonb,boolean,uuid) to authenticated;