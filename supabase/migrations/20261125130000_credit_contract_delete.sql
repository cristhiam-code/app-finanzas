-- Permite eliminar un contrato creado por error solo si no existe ningún pago.
-- Se conserva un snapshot auditable aunque el contrato y sus movimientos se eliminen.
create table if not exists public.credit_contract_deletions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  credit_id uuid not null,
  reason text not null check (length(btrim(reason)) between 5 and 500),
  snapshot jsonb not null,
  idempotency_key uuid not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key),
  unique (owner_id, credit_id)
);
alter table public.credit_contract_deletions enable row level security;
revoke all privileges on table public.credit_contract_deletions from public, anon, authenticated;

create or replace function public.delete_credit_contract(
  p_credit_id uuid, p_reason text, p_idempotency_key uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_credit public.credit_contracts%rowtype;
  v_existing public.credit_contract_deletions%rowtype;
  v_snapshot jsonb;
  v_request_hash text;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para eliminar un crédito.'; end if;
  if p_credit_id is null or p_idempotency_key is null
     or length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Indica un motivo válido de entre 5 y 500 caracteres.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  v_request_hash := md5(concat_ws('|', p_credit_id::text, btrim(p_reason)));
  select * into v_existing from public.credit_contract_deletions
  where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_request_hash then raise exception 'La clave de eliminación ya se utilizó con datos diferentes.'; end if;
    return v_existing.credit_id;
  end if;
  select * into v_credit from public.credit_contracts
  where id = p_credit_id and owner_id = v_owner_id for update;
  if not found then raise exception 'No encontramos ese crédito.'; end if;
  if exists (
    select 1 from public.credit_transactions t
    where t.owner_id = v_owner_id and t.credit_id = p_credit_id
      and t.transaction_type = 'payment'
  ) then
    raise exception 'Este crédito ya tiene historial de pagos. Anula los pagos desde la aplicación; el contrato no se puede eliminar.';
  end if;
  select jsonb_build_object(
    'contract', to_jsonb(v_credit),
    'installments', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.installment_no, i.schedule_version)
      from public.credit_installments i
      where i.owner_id = v_owner_id and i.credit_id = p_credit_id
    ), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.created_at)
      from public.credit_transactions t
      where t.owner_id = v_owner_id and t.credit_id = p_credit_id
    ), '[]'::jsonb)
  ) into v_snapshot;
  insert into public.credit_contract_deletions (
    owner_id, credit_id, reason, snapshot, idempotency_key, request_hash
  ) values (
    v_owner_id, p_credit_id, btrim(p_reason), v_snapshot, p_idempotency_key, v_request_hash
  );
  delete from public.credit_contracts where id = p_credit_id and owner_id = v_owner_id;
  return p_credit_id;
end;
$function$;
revoke all on function public.delete_credit_contract(uuid, text, uuid) from public, anon;
grant execute on function public.delete_credit_contract(uuid, text, uuid) to authenticated;
