create or replace function public.guard_closed_app_data_movements()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_closed_months jsonb;
  v_month text;
begin
  if pg_catalog.current_setting('app.nucleo_restore_user_snapshot', true) = 'on' then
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
revoke all on function public.guard_closed_app_data_movements() from public, anon, authenticated;
drop trigger if exists app_data_closed_period_guard on public.app_data;
create trigger app_data_closed_period_guard
before insert or update or delete on public.app_data
for each row execute function public.guard_closed_app_data_movements();

CREATE OR REPLACE FUNCTION public.record_credit_payment(p_credit_id uuid, p_payment_date date, p_amount bigint, p_allocation_mode text, p_manual_allocations jsonb, p_is_advance boolean, p_extra_principal bigint, p_reduction_mode text, p_revised_installments jsonb, p_idempotency_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_owner_id uuid := auth.uid();
  v_credit public.credit_contracts%rowtype;
  v_transaction_id uuid := gen_random_uuid();
  v_request_hash text;
  v_existing_hash text;
  v_actual_allocations jsonb := '[]'::jsonb;
  v_item jsonb;
  v_row public.credit_installments%rowtype;
  v_left bigint;
  v_scheduled_amount bigint;
  v_principal bigint := 0;
  v_interest bigint := 0;
  v_fees bigint := 0;
  v_component bigint;
  v_existing_principal bigint;
  v_existing_interest bigint;
  v_existing_fees bigint;
  v_balance_after bigint;
  v_frozen_principal bigint;
  v_frozen_max integer;
  v_old_future_count integer;
  v_new_future_count integer;
  v_schedule_principal bigint;
  v_schedule_version integer;
  v_closed_months jsonb;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para registrar pagos.'; end if;
  select data into v_closed_months from public.app_data
  where owner_id = v_owner_id and collection = 'settings' and id = 'closed';
  if coalesce(v_closed_months, '{}'::jsonb) ? to_char(p_payment_date, 'YYYY-MM') then
    raise exception 'El mes de ese pago está cerrado. Reábrelo antes de registrar movimientos.';
  end if;
  if p_credit_id is null or p_payment_date is null or p_amount <= 0
     or p_allocation_mode not in ('automatic', 'manual')
     or p_extra_principal < 0 or p_idempotency_key is null then
    raise exception 'Los datos del pago no son válidos.';
  end if;
  if p_manual_allocations is null or jsonb_typeof(p_manual_allocations) <> 'array'
     or p_revised_installments is null or jsonb_typeof(p_revised_installments) <> 'array' then
    raise exception 'Las asignaciones del pago no tienen un formato válido.';
  end if;
  if p_extra_principal is null then
    raise exception 'El abono extraordinario debe ser cero o un monto positivo.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));

  v_request_hash := md5(concat_ws('|', p_credit_id::text, p_payment_date::text, p_amount::text,
    p_allocation_mode, p_manual_allocations::text, p_is_advance::text,
    p_extra_principal::text, p_reduction_mode, p_revised_installments::text));
  select request_hash into v_existing_hash
  from public.credit_transactions
  where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_hash <> v_request_hash then
      raise exception 'La clave de operación ya se usó con datos diferentes.';
    end if;
    return (select id from public.credit_transactions where owner_id = v_owner_id and idempotency_key = p_idempotency_key);
  end if;

  select * into v_credit
  from public.credit_contracts
  where id = p_credit_id and owner_id = v_owner_id
  for update;
  if not found then raise exception 'No encontramos este crédito.'; end if;
  if v_credit.status <> 'active' then raise exception 'Este crédito ya está liquidado.'; end if;
  if p_extra_principal > 0 and p_reduction_mode not in ('term', 'installment') then
    raise exception 'Selecciona cómo aplicar el abono extraordinario.';
  end if;
  if p_extra_principal = 0 and (p_reduction_mode is not null or jsonb_array_length(p_revised_installments) > 0) then
    raise exception 'No se puede recalcular el cronograma sin un abono extraordinario.';
  end if;
  if p_extra_principal > p_amount then raise exception 'El abono extraordinario supera el pago.'; end if;
  v_scheduled_amount := p_amount - p_extra_principal;
  v_left := v_scheduled_amount;

  if p_allocation_mode = 'automatic' then
    if jsonb_array_length(p_manual_allocations) > 0 then raise exception 'La asignación automática no acepta asignaciones manuales.'; end if;
    for v_row in
      select * from public.credit_installments
      where credit_id = p_credit_id and owner_id = v_owner_id and is_current
        and (p_is_advance or due_date <= p_payment_date)
      order by due_date, installment_no
      for update
    loop
      exit when v_left = 0;
      select coalesce(sum(a.principal_amount), 0), coalesce(sum(a.interest_amount), 0), coalesce(sum(a.fees_amount), 0)
      into v_existing_principal, v_existing_interest, v_existing_fees
      from public.credit_payment_allocations a
      where a.installment_id = v_row.id and a.owner_id = v_owner_id;

      v_item := jsonb_build_object(
        'installment_id', v_row.id, 'allocation_type', 'installment',
        'principal_amount', 0, 'interest_amount', 0, 'fees_amount', 0
      );
      v_component := least(v_left, greatest(0, v_row.fees_due - v_existing_fees));
      v_item := jsonb_set(v_item, '{fees_amount}', to_jsonb(v_component));
      v_fees := v_fees + v_component; v_left := v_left - v_component;
      v_component := least(v_left, greatest(0, v_row.interest_due - v_existing_interest));
      v_item := jsonb_set(v_item, '{interest_amount}', to_jsonb(v_component));
      v_interest := v_interest + v_component; v_left := v_left - v_component;
      v_component := least(v_left, greatest(0, v_row.principal_due - v_existing_principal));
      v_item := jsonb_set(v_item, '{principal_amount}', to_jsonb(v_component));
      v_principal := v_principal + v_component; v_left := v_left - v_component;
      if (v_item ->> 'principal_amount')::bigint
         + (v_item ->> 'interest_amount')::bigint
         + (v_item ->> 'fees_amount')::bigint > 0 then
        v_actual_allocations := v_actual_allocations || jsonb_build_array(v_item);
      end if;
    end loop;
    if v_left <> 0 then raise exception 'El importe no cabe en las cuotas elegibles; ajusta la asignación o registra capital extra.'; end if;
  else
    if jsonb_array_length(p_manual_allocations) = 0 and v_scheduled_amount > 0 then
      raise exception 'Indica cómo distribuir el pago entre las cuotas.';
    end if;
    for v_item in select value from jsonb_array_elements(p_manual_allocations)
    loop
      if nullif(v_item ->> 'installment_id', '') is null then raise exception 'Cada asignación manual requiere una cuota.'; end if;
      select * into v_row from public.credit_installments
      where id = (v_item ->> 'installment_id')::uuid
        and credit_id = p_credit_id and owner_id = v_owner_id and is_current
      for update;
      if not found then raise exception 'La asignación referencia una cuota que no pertenece a este crédito.'; end if;
      if v_row.due_date > p_payment_date and not coalesce(p_is_advance, false) then
        raise exception 'Para aplicar el pago a una cuota futura, marca el pago como anticipado.';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_actual_allocations) existing
        where existing ->> 'installment_id' = v_row.id::text
      ) then raise exception 'Solo se permite una asignación manual por cuota en un pago.'; end if;

      select coalesce(sum(a.principal_amount), 0), coalesce(sum(a.interest_amount), 0), coalesce(sum(a.fees_amount), 0)
      into v_existing_principal, v_existing_interest, v_existing_fees
      from public.credit_payment_allocations a where a.installment_id = v_row.id and a.owner_id = v_owner_id;
      v_component := coalesce((v_item ->> 'principal_amount')::bigint, 0);
      if v_component < 0 or v_component + v_existing_principal > v_row.principal_due then raise exception 'La asignación supera el capital pendiente de la cuota.'; end if;
      v_principal := v_principal + v_component;
      v_item := jsonb_set(v_item, '{principal_amount}', to_jsonb(v_component), true);
      v_component := coalesce((v_item ->> 'interest_amount')::bigint, 0);
      if v_component < 0 or v_component + v_existing_interest > v_row.interest_due then raise exception 'La asignación supera el interés pendiente de la cuota.'; end if;
      v_interest := v_interest + v_component;
      v_item := jsonb_set(v_item, '{interest_amount}', to_jsonb(v_component), true);
      v_component := coalesce((v_item ->> 'fees_amount')::bigint, 0);
      if v_component < 0 or v_component + v_existing_fees > v_row.fees_due then raise exception 'La asignación supera los cargos pendientes de la cuota.'; end if;
      v_fees := v_fees + v_component;
      v_item := jsonb_set(v_item, '{fees_amount}', to_jsonb(v_component), true);
      v_item := jsonb_set(v_item, '{allocation_type}', '"installment"'::jsonb, true);
      if v_principal + v_interest + v_fees > v_scheduled_amount then raise exception 'Las asignaciones superan el importe del pago.'; end if;
      v_actual_allocations := v_actual_allocations || jsonb_build_array(v_item);
    end loop;
    if v_principal + v_interest + v_fees <> v_scheduled_amount then
      raise exception 'Las asignaciones deben sumar el pago, descontando el abono extraordinario.';
    end if;
  end if;

  if p_extra_principal > 0 then
    v_principal := v_principal + p_extra_principal;
    v_actual_allocations := v_actual_allocations || jsonb_build_array(jsonb_build_object(
      'installment_id', null, 'allocation_type', 'extra_principal',
      'principal_amount', p_extra_principal, 'interest_amount', 0, 'fees_amount', 0
    ));
  end if;
  if v_principal + v_interest + v_fees <> p_amount then
    raise exception 'La suma de capital, intereses y cargos debe coincidir con el pago.';
  end if;

  insert into public.credit_transactions (
    id, owner_id, credit_id, transaction_type, transaction_date, amount,
    principal_amount, interest_amount, fees_amount, cash_direction,
    allocation_mode, is_advance, idempotency_key, request_hash
  ) values (
    v_transaction_id, v_owner_id, p_credit_id, 'payment', p_payment_date,
    p_amount, v_principal, v_interest, v_fees,
    case when v_credit.direction = 'payable' then 'outflow' else 'inflow' end,
    p_allocation_mode, coalesce(p_is_advance, false), p_idempotency_key, v_request_hash
  );

  for v_item in select value from jsonb_array_elements(v_actual_allocations)
  loop
    insert into public.credit_payment_allocations (
      id, owner_id, credit_id, transaction_id, installment_id, allocation_type,
      principal_amount, interest_amount, fees_amount
    ) values (
      gen_random_uuid(), v_owner_id, p_credit_id, v_transaction_id,
      nullif(v_item ->> 'installment_id', '')::uuid,
      v_item ->> 'allocation_type',
      (v_item ->> 'principal_amount')::bigint,
      (v_item ->> 'interest_amount')::bigint,
      (v_item ->> 'fees_amount')::bigint
    );
  end loop;

  select v_credit.principal - coalesce(sum(a.principal_amount), 0)
  into v_balance_after
  from public.credit_payment_allocations a
  join public.credit_transactions t
    on t.id = a.transaction_id and t.owner_id = a.owner_id
  where a.credit_id = p_credit_id and a.owner_id = v_owner_id and t.transaction_type = 'payment';
  if v_balance_after < 0 then raise exception 'El pago supera el capital pendiente.'; end if;

  if p_extra_principal > 0 then
    select coalesce(sum(i.principal_due - coalesce((
      select sum(a.principal_amount) from public.credit_payment_allocations a
      where a.installment_id = i.id and a.owner_id = v_owner_id
    ), 0)), 0),
    coalesce(max(i.installment_no), 0)
    into v_frozen_principal, v_frozen_max
    from public.credit_installments i
    where i.credit_id = p_credit_id and i.owner_id = v_owner_id and i.is_current
      and (i.due_date <= p_payment_date or exists (
        select 1 from public.credit_payment_allocations a
        where a.installment_id = i.id and a.owner_id = v_owner_id
      ));
    select count(*) into v_old_future_count
    from public.credit_installments i
    where i.credit_id = p_credit_id and i.owner_id = v_owner_id and i.is_current
      and i.due_date > p_payment_date
      and not exists (
        select 1 from public.credit_payment_allocations a
        where a.installment_id = i.id and a.owner_id = v_owner_id
      );

    select count(*), coalesce(sum((item ->> 'principal_due')::bigint), 0)
    into v_new_future_count, v_schedule_principal
    from jsonb_array_elements(p_revised_installments) as item;
    if v_balance_after = 0 then
      if v_new_future_count > 0 or exists (
        select 1
        from public.credit_installments i
        where i.credit_id = p_credit_id and i.owner_id = v_owner_id and i.is_current
          and (i.due_date <= p_payment_date or exists (
            select 1 from public.credit_payment_allocations a
            where a.installment_id = i.id and a.owner_id = v_owner_id
          ))
          and (
            i.principal_due > coalesce((select sum(a.principal_amount) from public.credit_payment_allocations a where a.installment_id = i.id and a.owner_id = v_owner_id), 0)
            or i.interest_due > coalesce((select sum(a.interest_amount) from public.credit_payment_allocations a where a.installment_id = i.id and a.owner_id = v_owner_id), 0)
            or i.fees_due > coalesce((select sum(a.fees_amount) from public.credit_payment_allocations a where a.installment_id = i.id and a.owner_id = v_owner_id), 0)
          )
      ) then
        raise exception 'Antes de liquidar, completa las cuotas vencidas o que ya tengan pagos asignados.';
      end if;
      update public.credit_installments
      set is_current = false
      where credit_id = p_credit_id and owner_id = v_owner_id and is_current;
      v_schedule_version := v_credit.schedule_version + 1;
      update public.credit_contracts
      set schedule_version = v_schedule_version, status = 'settled'
      where id = p_credit_id and owner_id = v_owner_id;
    elsif v_schedule_principal <> greatest(0, v_balance_after - v_frozen_principal)
       or (v_schedule_principal > 0 and v_new_future_count = 0)
       or (p_reduction_mode = 'installment' and v_new_future_count <> v_old_future_count)
       or (p_reduction_mode = 'term' and v_new_future_count > v_old_future_count) then
      raise exception 'El cronograma recalculado no coincide con el saldo pendiente.';
    end if;
    if v_balance_after > 0 and exists (
      select 1
      from (
        select row_data.installment_no, row_data.due_date, row_data.opening_balance,
          row_data.principal_due, row_data.interest_due, row_data.fees_due, row_data.total_due,
          lag(row_data.due_date) over (order by row_data.installment_no) as previous_due_date
        from jsonb_to_recordset(p_revised_installments) as row_data(
          installment_no integer, due_date date, opening_balance bigint,
          principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
        )
      ) row_data
      where row_data.installment_no <= v_frozen_max
         or row_data.due_date <= p_payment_date
         or row_data.opening_balance < 0
         or row_data.principal_due < 0
         or row_data.interest_due < 0
         or row_data.fees_due < 0
         or row_data.total_due <> row_data.principal_due + row_data.interest_due + row_data.fees_due
         or (row_data.previous_due_date is not null and row_data.due_date <= row_data.previous_due_date)
    ) then raise exception 'El cronograma recalculado contiene una cuota inválida.'; end if;

    update public.credit_installments i
    set is_current = false
    where v_balance_after > 0 and i.credit_id = p_credit_id and i.owner_id = v_owner_id and i.is_current
      and i.due_date > p_payment_date
      and not exists (
        select 1 from public.credit_payment_allocations a
        where a.installment_id = i.id and a.owner_id = v_owner_id
      );
    v_schedule_version := v_credit.schedule_version + 1;
    insert into public.credit_installments (
      id, owner_id, credit_id, installment_no, due_date, opening_balance,
      principal_due, interest_due, fees_due, total_due, schedule_version
    )
    select coalesce(row_data.id, gen_random_uuid()), v_owner_id, p_credit_id,
           row_data.installment_no, row_data.due_date, row_data.opening_balance,
           row_data.principal_due, row_data.interest_due, row_data.fees_due,
           row_data.total_due, v_schedule_version
    from jsonb_to_recordset(p_revised_installments) as row_data(
      id uuid, installment_no integer, due_date date, opening_balance bigint,
      principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
    );
    if v_balance_after > 0 then
      update public.credit_contracts
      set schedule_version = v_schedule_version, status = 'active'
      where id = p_credit_id and owner_id = v_owner_id;
    end if;
  else
    update public.credit_contracts
    set status = case when v_balance_after = 0 then 'settled' else 'active' end
    where id = p_credit_id and owner_id = v_owner_id;
  end if;

  return v_transaction_id;
end;
$function$
;
revoke all on function public.record_credit_payment(uuid,date,bigint,text,jsonb,boolean,bigint,text,jsonb,uuid) from public, anon;
grant execute on function public.record_credit_payment(uuid,date,bigint,text,jsonb,boolean,bigint,text,jsonb,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.reverse_credit_payment(p_transaction_id uuid, p_reason text, p_idempotency_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if p_transaction_id is null or p_idempotency_key is null
     or length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Indica un motivo válido de entre 5 y 500 caracteres.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  v_request_hash := md5(concat_ws('|', p_transaction_id::text, btrim(p_reason)));
  select * into v_existing from public.credit_payment_reversals
  where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_request_hash then raise exception 'La clave de anulación ya se utilizó con datos diferentes.'; end if;
    return v_existing.transaction_id;
  end if;
  select * into v_tx from public.credit_transactions
  where id = p_transaction_id and owner_id = v_owner_id for update;
  if not found then raise exception 'No encontramos ese movimiento de crédito.'; end if;
  if v_tx.transaction_type <> 'payment' then raise exception 'Solo se pueden anular pagos; el desembolso inicial pertenece al contrato.'; end if;
  select data into v_closed_months from public.app_data
  where owner_id = v_owner_id and collection = 'settings' and id = 'closed';
  if coalesce(v_closed_months, '{}'::jsonb) ? to_char(v_tx.transaction_date, 'YYYY-MM') then
    raise exception 'El mes del pago está cerrado. Reábrelo antes de anular movimientos.';
  end if;
  if v_tx.is_voided then raise exception 'Este pago ya fue anulado.'; end if;
  select * into v_credit from public.credit_contracts
  where id = v_tx.credit_id and owner_id = v_owner_id for update;
  if not found then raise exception 'No encontramos el contrato asociado al pago.'; end if;
  if exists (
    select 1 from public.credit_transactions later
    where later.owner_id = v_owner_id and later.credit_id = v_tx.credit_id
      and later.transaction_type = 'payment' and not later.is_voided
      and (later.created_at, later.id) > (v_tx.created_at, v_tx.id)
  ) then raise exception 'Para mantener el cronograma, anula primero los pagos posteriores de este crédito.'; end if;
  select exists (
    select 1 from public.credit_payment_allocations a
    where a.owner_id = v_owner_id and a.credit_id = v_tx.credit_id
      and a.transaction_id = v_tx.id and a.allocation_type = 'extra_principal'
  ) into v_has_extra;
  if v_has_extra then
    raise exception 'Este pago incluye un abono extraordinario que recalculó el cronograma. No se puede anular automáticamente sin reconstruir ese recálculo.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'installment_id', a.installment_id, 'allocation_type', a.allocation_type,
    'principal_amount', a.principal_amount, 'interest_amount', a.interest_amount,
    'fees_amount', a.fees_amount
  ) order by a.created_at), '[]'::jsonb)
  into v_allocations from public.credit_payment_allocations a
  where a.owner_id = v_owner_id and a.credit_id = v_tx.credit_id and a.transaction_id = v_tx.id;
  if coalesce((
    select sum((item ->> 'principal_amount')::bigint + (item ->> 'interest_amount')::bigint + (item ->> 'fees_amount')::bigint)
    from jsonb_array_elements(v_allocations) as rows(item)
  ), 0) <> v_tx.amount then
    raise exception 'Las asignaciones guardadas no coinciden con el pago; se requiere revisión controlada.';
  end if;
  insert into public.credit_payment_reversals (
    owner_id, credit_id, transaction_id, amount, principal_amount, interest_amount,
    fees_amount, reason, allocations_snapshot, idempotency_key, request_hash
  ) values (
    v_owner_id, v_tx.credit_id, v_tx.id, v_tx.amount, v_tx.principal_amount,
    v_tx.interest_amount, v_tx.fees_amount, btrim(p_reason), v_allocations,
    p_idempotency_key, v_request_hash
  );
  delete from public.credit_payment_allocations
  where owner_id = v_owner_id and credit_id = v_tx.credit_id and transaction_id = v_tx.id;
  update public.credit_transactions
  set is_voided = true, voided_at = now(), void_reason = btrim(p_reason)
  where id = v_tx.id and owner_id = v_owner_id;
  select greatest(0, v_credit.principal - coalesce(sum(t.principal_amount), 0))
  into v_balance from public.credit_transactions t
  where t.owner_id = v_owner_id and t.credit_id = v_tx.credit_id
    and t.transaction_type = 'payment' and not t.is_voided;
  update public.credit_contracts
  set status = case when v_balance = 0 then 'settled' else 'active' end
  where id = v_tx.credit_id and owner_id = v_owner_id;
  return v_tx.id;
end;
$function$
;
revoke all on function public.reverse_credit_payment(uuid,text,uuid) from public, anon;
grant execute on function public.reverse_credit_payment(uuid,text,uuid) to authenticated;
