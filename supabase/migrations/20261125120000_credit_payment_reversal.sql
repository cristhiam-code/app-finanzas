-- Reversión auditada de pagos de créditos. Solo permite revertir el último pago activo
-- y no permite pagos con abonos extraordinarios que hayan recalculado el cronograma.
alter table public.credit_transactions
  add column if not exists is_voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

create table if not exists public.credit_payment_reversals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  credit_id uuid not null,
  transaction_id uuid not null,
  amount bigint not null,
  principal_amount bigint not null,
  interest_amount bigint not null,
  fees_amount bigint not null,
  reason text not null check (length(btrim(reason)) between 5 and 500),
  allocations_snapshot jsonb not null default '[]'::jsonb,
  idempotency_key uuid not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key),
  unique (transaction_id, owner_id),
  foreign key (transaction_id, credit_id, owner_id)
    references public.credit_transactions(id, credit_id, owner_id) on delete cascade,
  foreign key (credit_id, owner_id)
    references public.credit_contracts(id, owner_id) on delete cascade
);

alter table public.credit_payment_reversals enable row level security;
revoke all privileges on table public.credit_payment_reversals from public, anon, authenticated;

create or replace function public.reverse_credit_payment(
  p_transaction_id uuid,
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
  v_credit public.credit_contracts%rowtype;
  v_existing public.credit_payment_reversals%rowtype;
  v_allocations jsonb;
  v_has_extra boolean;
  v_balance bigint;
  v_request_hash text;
begin
  if v_owner_id is null then
    raise exception 'Debes iniciar sesión para anular un pago.';
  end if;
  if p_transaction_id is null or p_idempotency_key is null
     or length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Indica un motivo válido de entre 5 y 500 caracteres.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));

  v_request_hash := md5(concat_ws('|', p_transaction_id::text, btrim(p_reason)));
  select * into v_existing
  from public.credit_payment_reversals
  where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_request_hash then
      raise exception 'La clave de anulación ya se utilizó con datos diferentes.';
    end if;
    return v_existing.transaction_id;
  end if;

  select * into v_tx
  from public.credit_transactions
  where id = p_transaction_id and owner_id = v_owner_id
  for update;
  if not found then
    raise exception 'No encontramos ese movimiento de crédito.';
  end if;
  if v_tx.transaction_type <> 'payment' then
    raise exception 'Solo se pueden anular pagos; el desembolso inicial pertenece al contrato.';
  end if;
  if v_tx.is_voided then
    raise exception 'Este pago ya fue anulado.';
  end if;

  select * into v_credit
  from public.credit_contracts
  where id = v_tx.credit_id and owner_id = v_owner_id
  for update;
  if not found then
    raise exception 'No encontramos el contrato asociado al pago.';
  end if;

  if exists (
    select 1
    from public.credit_transactions later
    where later.owner_id = v_owner_id
      and later.credit_id = v_tx.credit_id
      and later.transaction_type = 'payment'
      and not later.is_voided
      and (later.created_at, later.id) > (v_tx.created_at, v_tx.id)
  ) then
    raise exception 'Para mantener el cronograma, anula primero los pagos posteriores de este crédito.';
  end if;

  select exists (
    select 1 from public.credit_payment_allocations a
    where a.owner_id = v_owner_id
      and a.credit_id = v_tx.credit_id
      and a.transaction_id = v_tx.id
      and a.allocation_type = 'extra_principal'
  ) into v_has_extra;
  if v_has_extra then
    raise exception 'Este pago incluye un abono extraordinario que recalculó el cronograma. No se puede anular automáticamente sin reconstruir ese recálculo.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'installment_id', a.installment_id,
    'allocation_type', a.allocation_type,
    'principal_amount', a.principal_amount,
    'interest_amount', a.interest_amount,
    'fees_amount', a.fees_amount
  ) order by a.created_at), '[]'::jsonb)
  into v_allocations
  from public.credit_payment_allocations a
  where a.owner_id = v_owner_id and a.credit_id = v_tx.credit_id and a.transaction_id = v_tx.id;

  if coalesce((
    select sum((item ->> 'principal_amount')::bigint
      + (item ->> 'interest_amount')::bigint
      + (item ->> 'fees_amount')::bigint)
    from jsonb_array_elements(v_allocations) as rows(item)
  ), 0) <> v_tx.amount then
    raise exception 'Las asignaciones guardadas no coinciden con el pago; se requiere revisión controlada.';
  end if;

  insert into public.credit_payment_reversals (
    owner_id, credit_id, transaction_id, amount, principal_amount,
    interest_amount, fees_amount, reason, allocations_snapshot,
    idempotency_key, request_hash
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
  into v_balance
  from public.credit_transactions t
  where t.owner_id = v_owner_id
    and t.credit_id = v_tx.credit_id
    and t.transaction_type = 'payment'
    and not t.is_voided;

  update public.credit_contracts
  set status = case when v_balance = 0 then 'settled' else 'active' end
  where id = v_tx.credit_id and owner_id = v_owner_id;

  return v_tx.id;
end;
$function$;

revoke all on function public.reverse_credit_payment(uuid, text, uuid) from public, anon;
grant execute on function public.reverse_credit_payment(uuid, text, uuid) to authenticated;
