-- Edición transaccional de créditos sin historial de pagos.
-- Conserva el cronograma anterior y registra una instantánea auditable.
create table if not exists public.credit_contract_edits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  credit_id uuid not null,
  snapshot jsonb not null,
  idempotency_key uuid not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);
alter table public.credit_contract_edits enable row level security;
revoke all privileges on table public.credit_contract_edits from public, anon, authenticated;

create or replace function public.update_credit_contract_without_payments(
  p_credit_id uuid, p_credit jsonb, p_schedule jsonb, p_idempotency_key uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_credit public.credit_contracts%rowtype;
  v_existing public.credit_contract_edits%rowtype;
  v_snapshot jsonb;
  v_hash text;
  v_count integer;
  v_principal bigint;
  v_version integer;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para editar un crédito.'; end if;
  if p_credit_id is null or p_idempotency_key is null
     or p_credit is null or jsonb_typeof(p_credit) <> 'object'
     or p_schedule is null or jsonb_typeof(p_schedule) <> 'array'
     or jsonb_array_length(p_schedule) = 0 then
    raise exception 'Las condiciones o el cronograma no son válidos.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));
  v_hash := md5(p_credit::text || p_schedule::text);
  select * into v_existing from public.credit_contract_edits
    where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash <> v_hash then raise exception 'La clave de edición ya se utilizó con datos diferentes.'; end if;
    return v_existing.credit_id;
  end if;
  select * into v_credit from public.credit_contracts
    where id = p_credit_id and owner_id = v_owner_id for update;
  if not found then raise exception 'No encontramos ese crédito.'; end if;
  if v_credit.status <> 'active' then raise exception 'Solo puedes editar créditos activos sin pagos.'; end if;
  if exists (
    select 1 from public.credit_transactions
    where owner_id = v_owner_id and credit_id = p_credit_id and transaction_type = 'payment'
  ) then raise exception 'Este crédito ya tiene pagos registrados. Sus condiciones no se pueden editar.'; end if;

  if coalesce(p_credit ->> 'id', '') <> p_credit_id::text
     or coalesce(p_credit ->> 'direction', '') not in ('payable', 'receivable')
     or length(btrim(coalesce(p_credit ->> 'name', ''))) not between 1 and 120
     or coalesce((p_credit ->> 'principal')::bigint, 0) <= 0
     or coalesce(p_credit ->> 'interest_mode', '') not in ('balance', 'fixed_period', 'fixed_installment', 'single_due')
     or coalesce(p_credit ->> 'frequency', '') not in ('monthly', 'biweekly', 'weekly', 'once')
     or coalesce(p_credit ->> 'rate_unit', '') not in ('annual_effective', 'monthly_effective', 'period_effective')
     or coalesce((p_credit ->> 'rate')::numeric, -1) < 0
     or coalesce((p_credit ->> 'rate')::numeric, 10) >= 10
     or coalesce((p_credit ->> 'fixed_interest_amount')::bigint, -1) < 0
     or coalesce((p_credit ->> 'fee_per_installment')::bigint, -1) < 0
     or coalesce(p_credit ->> 'single_interest_mode', '') not in ('simple', 'compound')
     or (p_credit ->> 'first_due_date')::date < (p_credit ->> 'start_date')::date
     or ((p_credit ->> 'interest_mode') = 'single_due'
         and (p_credit ->> 'frequency' <> 'once' or (p_credit ->> 'installment_count')::integer <> 1))
     or ((p_credit ->> 'interest_mode') <> 'single_due' and p_credit ->> 'frequency' = 'once') then
    raise exception 'Las condiciones del crédito son inválidas o contradictorias.';
  end if;

  select count(*), coalesce(sum((item ->> 'principal_due')::bigint), 0)
    into v_count, v_principal from jsonb_array_elements(p_schedule) item;
  if v_count <> (p_credit ->> 'installment_count')::integer
     or v_count < 1 or v_count > 600
     or v_principal <> (p_credit ->> 'principal')::bigint then
    raise exception 'El cronograma debe cubrir exactamente el capital y el número de cuotas.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_schedule) as r(
      installment_no integer, due_date date, opening_balance bigint,
      principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
    )
    where r.installment_no < 1 or r.installment_no > v_count
       or r.due_date < (p_credit ->> 'first_due_date')::date
       or r.opening_balance < 0 or r.principal_due < 0
       or r.interest_due < 0 or r.fees_due < 0
       or r.total_due <> r.principal_due + r.interest_due + r.fees_due
  ) then raise exception 'El cronograma contiene cuotas inválidas.'; end if;
  if (select min((item ->> 'due_date')::date) from jsonb_array_elements(p_schedule) item)
       <> (p_credit ->> 'first_due_date')::date
     or (select count(distinct (item ->> 'installment_no')::integer) from jsonb_array_elements(p_schedule) item) <> v_count
     or exists (
       select 1 from (
         select installment_no, due_date,
           lag(due_date) over (order by installment_no) as previous_due_date
         from jsonb_to_recordset(p_schedule) as r(installment_no integer, due_date date)
       ) ordered where previous_due_date is not null and due_date <= previous_due_date
     ) then raise exception 'Las fechas y números del cronograma no son válidos.'; end if;

  select jsonb_build_object(
    'contract', to_jsonb(v_credit),
    'installments', coalesce((select jsonb_agg(to_jsonb(i) order by i.installment_no, i.schedule_version)
      from public.credit_installments i where i.owner_id = v_owner_id and i.credit_id = p_credit_id), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at)
      from public.credit_transactions t where t.owner_id = v_owner_id and t.credit_id = p_credit_id), '[]'::jsonb)
  ) into v_snapshot;
  insert into public.credit_contract_edits(owner_id, credit_id, snapshot, idempotency_key, request_hash)
    values (v_owner_id, p_credit_id, v_snapshot, p_idempotency_key, v_hash);

  v_version := v_credit.schedule_version + 1;
  update public.credit_contracts set
    direction = p_credit ->> 'direction', name = btrim(p_credit ->> 'name'),
    principal = (p_credit ->> 'principal')::bigint,
    interest_mode = p_credit ->> 'interest_mode', frequency = p_credit ->> 'frequency',
    start_date = (p_credit ->> 'start_date')::date,
    first_due_date = (p_credit ->> 'first_due_date')::date,
    installment_count = (p_credit ->> 'installment_count')::integer,
    rate = (p_credit ->> 'rate')::numeric, rate_unit = p_credit ->> 'rate_unit',
    fixed_interest_amount = (p_credit ->> 'fixed_interest_amount')::bigint,
    fee_per_installment = (p_credit ->> 'fee_per_installment')::bigint,
    single_interest_mode = p_credit ->> 'single_interest_mode', schedule_version = v_version
  where id = p_credit_id and owner_id = v_owner_id;

  update public.credit_installments set is_current = false
    where owner_id = v_owner_id and credit_id = p_credit_id and is_current;
  insert into public.credit_installments(
    id, owner_id, credit_id, installment_no, due_date, opening_balance,
    principal_due, interest_due, fees_due, total_due, schedule_version, is_current
  )
  select coalesce(r.id, gen_random_uuid()), v_owner_id, p_credit_id,
    r.installment_no, r.due_date, r.opening_balance, r.principal_due,
    r.interest_due, r.fees_due, r.total_due, v_version, true
  from jsonb_to_recordset(p_schedule) as r(
    id uuid, installment_no integer, due_date date, opening_balance bigint,
    principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
  );

  update public.credit_transactions set
    transaction_date = (p_credit ->> 'start_date')::date,
    amount = (p_credit ->> 'principal')::bigint,
    principal_amount = (p_credit ->> 'principal')::bigint,
    cash_direction = case when p_credit ->> 'direction' = 'payable' then 'inflow' else 'outflow' end
  where owner_id = v_owner_id and credit_id = p_credit_id and transaction_type = 'disbursement';
  return p_credit_id;
end;
$function$;
revoke all on function public.update_credit_contract_without_payments(uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.update_credit_contract_without_payments(uuid, jsonb, jsonb, uuid) to authenticated;
