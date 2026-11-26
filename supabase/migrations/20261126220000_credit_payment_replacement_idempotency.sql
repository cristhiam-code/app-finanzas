-- Reemplazo idempotente de pagos ordinarios.
-- La misma clave se usa en la reversión y en el nuevo pago para que
-- un reintento tras una respuesta de red perdida devuelva el mismo resultado.
create or replace function public.replace_credit_payment(
  p_transaction_id uuid,
  p_payment_date date,
  p_amount bigint,
  p_manual_allocations jsonb,
  p_is_advance boolean,
  p_reason text,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_tx public.credit_transactions%rowtype;
  v_new_id uuid;
begin
  if v_owner_id is null then
    raise exception 'Debes iniciar sesión para editar pagos.';
  end if;
  if p_transaction_id is null or p_payment_date is null
     or p_amount is null or p_amount <= 0
     or p_idempotency_key is null
     or p_manual_allocations is null
     or jsonb_typeof(p_manual_allocations) <> 'array'
     or length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Los datos para editar el pago no son válidos.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner_id::text, 78123641)
  );

  select * into v_tx
  from public.credit_transactions
  where id = p_transaction_id and owner_id = v_owner_id
  for update;

  if not found or v_tx.transaction_type <> 'payment' then
    raise exception 'No encontramos un pago editable de esta cuenta.';
  end if;

  if exists (
    select 1 from public.credit_payment_allocations a
    where a.owner_id = v_owner_id
      and a.transaction_id = p_transaction_id
      and a.allocation_type = 'extra_principal'
  ) then
    raise exception 'Este pago incluye un abono extraordinario; requiere una corrección especializada.';
  end if;

  -- reverse_credit_payment comprueba primero la clave y devuelve el mismo
  -- movimiento si esta reversión ya fue confirmada.
  perform public.reverse_credit_payment(
    p_transaction_id,
    btrim(p_reason),
    p_idempotency_key
  );

  -- record_credit_payment comprueba la misma clave y el hash de la solicitud:
  -- reintento idéntico devuelve el pago corregido; payload distinto se rechaza.
  v_new_id := public.record_credit_payment(
    v_tx.credit_id,
    p_payment_date,
    p_amount,
    'manual',
    p_manual_allocations,
    coalesce(p_is_advance, false),
    0,
    null,
    '[]'::jsonb,
    p_idempotency_key
  );

  return v_new_id;
end;
$function$;

revoke all on function public.replace_credit_payment(uuid,date,bigint,jsonb,boolean,text,uuid) from public, anon;
grant execute on function public.replace_credit_payment(uuid,date,bigint,jsonb,boolean,text,uuid) to authenticated;
