create table public.credit_contracts (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  direction text not null check (direction in ('payable', 'receivable')),
  name text not null check (length(btrim(name)) between 1 and 120),
  principal bigint not null check (principal > 0),
  interest_mode text not null check (interest_mode in ('balance', 'fixed_period', 'fixed_installment', 'single_due')),
  frequency text not null check (frequency in ('monthly', 'biweekly', 'weekly', 'once')),
  start_date date not null,
  first_due_date date not null,
  installment_count integer not null check (installment_count between 1 and 600),
  rate numeric(12, 9) not null default 0 check (rate >= 0 and rate < 10),
  rate_unit text not null check (rate_unit in ('annual_effective', 'monthly_effective', 'period_effective')),
  fixed_interest_amount bigint not null default 0 check (fixed_interest_amount >= 0),
  fee_per_installment bigint not null default 0 check (fee_per_installment >= 0),
  single_interest_mode text not null default 'simple' check (single_interest_mode in ('simple', 'compound')),
  originated_cash boolean not null default false,
  source_legacy_debt_id text,
  status text not null default 'active' check (status in ('active', 'settled')),
  schedule_version integer not null default 1 check (schedule_version > 0),
  idempotency_key uuid not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (owner_id, idempotency_key),
  check (first_due_date >= start_date),
  check ((interest_mode = 'single_due' and frequency = 'once' and installment_count = 1)
      or (interest_mode <> 'single_due' and frequency <> 'once'))
);

create table public.credit_installments (
  id uuid primary key,
  owner_id uuid not null,
  credit_id uuid not null,
  installment_no integer not null check (installment_no > 0),
  due_date date not null,
  opening_balance bigint not null check (opening_balance >= 0),
  principal_due bigint not null check (principal_due >= 0),
  interest_due bigint not null check (interest_due >= 0),
  fees_due bigint not null check (fees_due >= 0),
  total_due bigint not null check (total_due >= 0),
  schedule_version integer not null check (schedule_version > 0),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, credit_id, owner_id),
  foreign key (credit_id, owner_id)
    references public.credit_contracts(id, owner_id) on delete cascade,
  check (total_due = principal_due + interest_due + fees_due)
);

create unique index credit_installments_current_number
  on public.credit_installments(owner_id, credit_id, installment_no)
  where is_current;
create index credit_installments_due
  on public.credit_installments(owner_id, due_date)
  where is_current;

create table public.credit_transactions (
  id uuid primary key,
  owner_id uuid not null,
  credit_id uuid not null,
  transaction_type text not null check (transaction_type in ('disbursement', 'payment')),
  transaction_date date not null,
  amount bigint not null check (amount > 0),
  principal_amount bigint not null check (principal_amount >= 0),
  interest_amount bigint not null check (interest_amount >= 0),
  fees_amount bigint not null check (fees_amount >= 0),
  cash_direction text not null check (cash_direction in ('inflow', 'outflow')),
  allocation_mode text check (allocation_mode in ('automatic', 'manual')),
  is_advance boolean not null default false,
  idempotency_key uuid not null,
  request_hash text not null,
  created_at timestamptz not null default now(),
  unique (id, credit_id, owner_id),
  unique (owner_id, idempotency_key),
  foreign key (credit_id, owner_id)
    references public.credit_contracts(id, owner_id) on delete cascade,
  check (
    (transaction_type = 'disbursement' and principal_amount = amount and interest_amount = 0 and fees_amount = 0 and allocation_mode is null)
    or
    (transaction_type = 'payment' and principal_amount + interest_amount + fees_amount = amount and allocation_mode is not null)
  )
);
create index credit_transactions_date
  on public.credit_transactions(owner_id, transaction_date);

create table public.credit_payment_allocations (
  id uuid primary key,
  owner_id uuid not null,
  credit_id uuid not null,
  transaction_id uuid not null,
  installment_id uuid,
  allocation_type text not null check (allocation_type in ('installment', 'extra_principal')),
  principal_amount bigint not null check (principal_amount >= 0),
  interest_amount bigint not null check (interest_amount >= 0),
  fees_amount bigint not null check (fees_amount >= 0),
  created_at timestamptz not null default now(),
  foreign key (transaction_id, credit_id, owner_id)
    references public.credit_transactions(id, credit_id, owner_id) on delete cascade,
  foreign key (installment_id, credit_id, owner_id)
    references public.credit_installments(id, credit_id, owner_id) on delete cascade,
  check (
    (allocation_type = 'installment' and installment_id is not null
      and principal_amount + interest_amount + fees_amount > 0)
    or
    (allocation_type = 'extra_principal' and installment_id is null
      and principal_amount > 0 and interest_amount = 0 and fees_amount = 0)
  )
);
create unique index credit_payment_one_installment_allocation
  on public.credit_payment_allocations(transaction_id, installment_id)
  where allocation_type = 'installment';
create index credit_payment_allocations_installment
  on public.credit_payment_allocations(owner_id, installment_id)
  where installment_id is not null;

alter table public.credit_contracts enable row level security;
alter table public.credit_installments enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.credit_payment_allocations enable row level security;

revoke all privileges on table public.credit_contracts from public, anon, authenticated;
revoke all privileges on table public.credit_installments from public, anon, authenticated;
revoke all privileges on table public.credit_transactions from public, anon, authenticated;
revoke all privileges on table public.credit_payment_allocations from public, anon, authenticated;
grant select on table public.credit_contracts to authenticated;
grant select on table public.credit_installments to authenticated;
grant select on table public.credit_transactions to authenticated;
grant select on table public.credit_payment_allocations to authenticated;

create policy credit_contracts_select_owner
on public.credit_contracts for select to authenticated
using (owner_id = (select auth.uid()));
create policy credit_installments_select_owner
on public.credit_installments for select to authenticated
using (owner_id = (select auth.uid()));
create policy credit_transactions_select_owner
on public.credit_transactions for select to authenticated
using (owner_id = (select auth.uid()));
create policy credit_allocations_select_owner
on public.credit_payment_allocations for select to authenticated
using (owner_id = (select auth.uid()));

create or replace function public.create_credit_contract(
  p_credit jsonb,
  p_schedule jsonb,
  p_record_disbursement boolean,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_credit_id uuid;
  v_direction text;
  v_principal bigint;
  v_interest_mode text;
  v_frequency text;
  v_start_date date;
  v_first_due_date date;
  v_installment_count integer;
  v_request_hash text;
  v_existing_hash text;
  v_schedule_count integer;
  v_schedule_principal bigint;
begin
  if v_owner_id is null then
    raise exception 'Debes iniciar sesión para crear un crédito.';
  end if;
  if p_credit is null or jsonb_typeof(p_credit) <> 'object'
     or p_schedule is null or jsonb_typeof(p_schedule) <> 'array'
     or jsonb_array_length(p_schedule) = 0
     or p_idempotency_key is null then
    raise exception 'Los datos del crédito o su cronograma no son válidos.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner_id::text, 78123641));

  v_credit_id := coalesce(nullif(p_credit ->> 'id', '')::uuid, gen_random_uuid());
  v_direction := p_credit ->> 'direction';
  v_principal := (p_credit ->> 'principal')::bigint;
  v_interest_mode := p_credit ->> 'interest_mode';
  v_frequency := p_credit ->> 'frequency';
  v_start_date := (p_credit ->> 'start_date')::date;
  v_first_due_date := (p_credit ->> 'first_due_date')::date;
  v_installment_count := (p_credit ->> 'installment_count')::integer;
  v_request_hash := md5(p_credit::text || p_schedule::text || coalesce(p_record_disbursement::text, 'false'));

  select request_hash into v_existing_hash
  from public.credit_contracts
  where owner_id = v_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing_hash <> v_request_hash then
      raise exception 'La clave de operación ya se usó con datos diferentes.';
    end if;
    return (select id from public.credit_contracts where owner_id = v_owner_id and idempotency_key = p_idempotency_key);
  end if;

  if v_direction not in ('payable', 'receivable')
     or v_principal <= 0
     or v_interest_mode not in ('balance', 'fixed_period', 'fixed_installment', 'single_due')
     or v_frequency not in ('monthly', 'biweekly', 'weekly', 'once')
     or v_installment_count < 1 or v_installment_count > 600
     or v_first_due_date < v_start_date
     or (v_interest_mode = 'single_due' and (v_frequency <> 'once' or v_installment_count <> 1))
     or (v_interest_mode <> 'single_due' and v_frequency = 'once') then
    raise exception 'Las condiciones del crédito son contradictorias.';
  end if;
  if length(btrim(coalesce(p_credit ->> 'name', ''))) not between 1 and 120 then
    raise exception 'Indica un nombre válido para el crédito.';
  end if;

  select count(*), coalesce(sum((item ->> 'principal_due')::bigint), 0)
  into v_schedule_count, v_schedule_principal
  from jsonb_array_elements(p_schedule) as item;
  if v_schedule_count <> v_installment_count or v_schedule_principal <> v_principal then
    raise exception 'El cronograma debe cubrir exactamente el capital y el plazo.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_schedule) as row_data(
      installment_no integer, due_date date, opening_balance bigint,
      principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
    )
    where row_data.installment_no < 1
       or row_data.due_date < v_first_due_date
       or row_data.opening_balance < 0
       or row_data.principal_due < 0
       or row_data.interest_due < 0
       or row_data.fees_due < 0
       or row_data.total_due <> row_data.principal_due + row_data.interest_due + row_data.fees_due
  ) then
    raise exception 'El cronograma contiene una cuota inválida.';
  end if;
  if (select min((item ->> 'due_date')::date) from jsonb_array_elements(p_schedule) as item) <> v_first_due_date
     or (select count(distinct (item ->> 'installment_no')::integer) from jsonb_array_elements(p_schedule) as item) <> v_schedule_count
     or exists (
       select 1
       from (
         select installment_no, due_date,
           lag(due_date) over (order by installment_no) as previous_due_date
         from jsonb_to_recordset(p_schedule) as row_data(installment_no integer, due_date date)
       ) ordered
       where ordered.installment_no < 1 or ordered.installment_no > v_schedule_count
         or (ordered.previous_due_date is not null and ordered.due_date <= ordered.previous_due_date)
     ) then
    raise exception 'Las fechas y números de cuota del cronograma no son válidos.';
  end if;

  insert into public.credit_contracts (
    id, owner_id, direction, name, principal, interest_mode, frequency,
    start_date, first_due_date, installment_count, rate, rate_unit,
    fixed_interest_amount, fee_per_installment, single_interest_mode,
    originated_cash, source_legacy_debt_id, idempotency_key, request_hash
  ) values (
    v_credit_id, v_owner_id, v_direction, btrim(p_credit ->> 'name'), v_principal,
    v_interest_mode, v_frequency, v_start_date, v_first_due_date,
    v_installment_count, coalesce((p_credit ->> 'rate')::numeric, 0),
    coalesce(p_credit ->> 'rate_unit', 'annual_effective'),
    coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0),
    coalesce((p_credit ->> 'fee_per_installment')::bigint, 0),
    coalesce(p_credit ->> 'single_interest_mode', 'simple'),
    coalesce(p_record_disbursement, false),
    nullif(p_credit ->> 'source_legacy_debt_id', ''),
    p_idempotency_key, v_request_hash
  );

  insert into public.credit_installments (
    id, owner_id, credit_id, installment_no, due_date, opening_balance,
    principal_due, interest_due, fees_due, total_due, schedule_version
  )
  select coalesce(row_data.id, gen_random_uuid()), v_owner_id, v_credit_id,
         row_data.installment_no, row_data.due_date, row_data.opening_balance,
         row_data.principal_due, row_data.interest_due, row_data.fees_due,
         row_data.total_due, 1
  from jsonb_to_recordset(p_schedule) as row_data(
    id uuid, installment_no integer, due_date date, opening_balance bigint,
    principal_due bigint, interest_due bigint, fees_due bigint, total_due bigint
  );

  if coalesce(p_record_disbursement, false) then
    insert into public.credit_transactions (
      id, owner_id, credit_id, transaction_type, transaction_date, amount,
      principal_amount, interest_amount, fees_amount, cash_direction,
      idempotency_key, request_hash
    ) values (
      gen_random_uuid(), v_owner_id, v_credit_id, 'disbursement', v_start_date,
      v_principal, v_principal, 0, 0,
      case when v_direction = 'payable' then 'inflow' else 'outflow' end,
      p_idempotency_key, v_request_hash
    );
  end if;
  return v_credit_id;
end;
$function$;

create or replace function public.record_credit_payment(
  p_credit_id uuid,
  p_payment_date date,
  p_amount bigint,
  p_allocation_mode text,
  p_manual_allocations jsonb,
  p_is_advance boolean,
  p_extra_principal bigint,
  p_reduction_mode text,
  p_revised_installments jsonb,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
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
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para registrar pagos.'; end if;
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
$function$;

create or replace function public.export_user_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_collection text;
  v_records jsonb;
  v_snapshot jsonb := '{}'::jsonb;
begin
  if v_owner_id is null then raise exception 'Debes iniciar sesión para exportar tus datos.'; end if;
  foreach v_collection in array array['debts', 'payments', 'incomes', 'expenses', 'settings'] loop
    select coalesce(jsonb_object_agg(id, data), '{}'::jsonb)
    into v_records
    from public.app_data
    where owner_id = v_owner_id and collection = v_collection;
    v_snapshot := jsonb_set(v_snapshot, array[v_collection], v_records, true);
  end loop;
  v_snapshot := jsonb_set(v_snapshot, '{credits}', jsonb_build_object(
    'contracts', coalesce((select jsonb_agg(to_jsonb(c) - 'owner_id' order by c.created_at) from public.credit_contracts c where c.owner_id = v_owner_id), '[]'::jsonb),
    'installments', coalesce((select jsonb_agg(to_jsonb(i) - 'owner_id' order by i.credit_id, i.installment_no, i.schedule_version) from public.credit_installments i where i.owner_id = v_owner_id), '[]'::jsonb),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) - 'owner_id' order by t.transaction_date, t.created_at) from public.credit_transactions t where t.owner_id = v_owner_id), '[]'::jsonb),
    'allocations', coalesce((select jsonb_agg(to_jsonb(a) - 'owner_id' order by a.created_at) from public.credit_payment_allocations a where a.owner_id = v_owner_id), '[]'::jsonb)
  ), true);
  return v_snapshot;
end;
$function$;

create or replace function public.restore_user_snapshot(p_snapshot jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_collection text;
  v_allowed text[] := array['debts', 'payments', 'incomes', 'expenses', 'settings', 'credits'];
begin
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
end;
$function$;

revoke all on function public.create_credit_contract(jsonb, jsonb, boolean, uuid) from public, anon;
revoke all on function public.record_credit_payment(uuid, date, bigint, text, jsonb, boolean, bigint, text, jsonb, uuid) from public, anon;
revoke all on function public.export_user_snapshot() from public, anon;
revoke all on function public.restore_user_snapshot(jsonb) from public, anon;
grant execute on function public.create_credit_contract(jsonb, jsonb, boolean, uuid) to authenticated;
grant execute on function public.record_credit_payment(uuid, date, bigint, text, jsonb, boolean, bigint, text, jsonb, uuid) to authenticated;
grant execute on function public.export_user_snapshot() to authenticated;
grant execute on function public.restore_user_snapshot(jsonb) to authenticated;
