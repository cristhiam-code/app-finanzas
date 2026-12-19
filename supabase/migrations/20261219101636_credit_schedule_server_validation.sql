-- F6-001: validación en el servidor de los cronogramas de crédito.
-- El servidor recalcula intereses, capital, cargos y fechas con las condiciones guardadas del crédito
-- (reglas de js/core/credit-engine.js) y rechaza cronogramas que no coincidan. Tolerancia: ±1 peso en intereses.
-- Se aplica en: create_credit_contract (que también usan las variantes de clasificación de interés y de traslado
-- de deudas), update_credit_contract_without_payments y record_credit_payment (abono extraordinario).

-- F6-001: el servidor recalcula y valida los cronogramas de crédito.
-- Reglas portadas de js/core/credit-engine.js. Tolerancia de ±1 peso en intereses por redondeo.

create or replace function public.credit_jround(p_value float8) returns bigint
language sql immutable set search_path = '' as $$ select pg_catalog.floor(p_value + 0.5)::bigint $$;

create or replace function public.credit_month_date(p_year int, p_month0 int, p_day int) returns date
language sql immutable set search_path = '' as $$
  select (s.m + (least(p_day, extract(day from (s.m + interval '1 month' - interval '1 day'))::int) - 1))::date
  from (select (pg_catalog.make_date(p_year, 1, 1) + (p_month0 * interval '1 month'))::date as m) s
$$;

create or replace function public.credit_due_date_at(p_frequency text, p_first date, p_index int, p_anchor int) returns date
language sql immutable set search_path = '' as $$
  select case p_frequency
    when 'once' then p_first
    when 'weekly' then p_first + 7 * p_index
    when 'biweekly' then p_first + 15 * p_index
    else public.credit_month_date(extract(year from p_first)::int, extract(month from p_first)::int - 1 + p_index, p_anchor)
  end
$$;

create or replace function public.credit_annual_rate(p_rate float8, p_unit text, p_frequency text) returns float8
language plpgsql immutable set search_path = '' as $$
declare v_days float8;
begin
  if p_rate is null or p_rate < 0 or p_rate >= 10 then raise exception 'La tasa debe ser válida y menor que 1.000%%.'; end if;
  if p_unit = 'annual_effective' then return p_rate; end if;
  if p_unit = 'monthly_effective' then return pg_catalog.power(1 + p_rate, 12) - 1; end if;
  if p_unit = 'period_effective' then
    v_days := case p_frequency when 'weekly' then 7 when 'biweekly' then 15 when 'monthly' then 365.0 / 12 else null end;
    if v_days is null then raise exception 'El pago único requiere una tasa anual o mensual.'; end if;
    return pg_catalog.power(1 + p_rate, 365 / v_days) - 1;
  end if;
  raise exception 'Selecciona la unidad efectiva de la tasa.';
end $$;

create or replace function public.credit_period_rate(p_rate float8, p_unit text, p_frequency text, p_days int) returns float8
language plpgsql immutable set search_path = '' as $$
declare v_annual float8 := public.credit_annual_rate(p_rate, p_unit, p_frequency);
begin
  if p_days < 0 then raise exception 'La fecha de vencimiento no puede preceder el inicio del período.'; end if;
  if p_unit = 'period_effective' then return p_rate; end if;
  if p_unit = 'monthly_effective' and p_frequency = 'monthly' then return p_rate; end if;
  return pg_catalog.power(1 + v_annual, p_days / 365.0) - 1;
end $$;

create or replace function public.credit_month_fraction(p_from date, p_to date) returns float8
language plpgsql immutable set search_path = '' as $$
declare
  v_whole int; v_year int := extract(year from p_from)::int;
  v_month0 int := extract(month from p_from)::int - 1;
  v_day int := extract(day from p_from)::int;
  v_last date; v_next date;
begin
  if p_to < p_from then raise exception 'El período mensual no es válido.'; end if;
  v_whole := (extract(year from p_to)::int - v_year) * 12 + extract(month from p_to)::int - 1 - v_month0;
  if public.credit_month_date(v_year, v_month0 + v_whole, v_day) > p_to then v_whole := v_whole - 1; end if;
  v_last := public.credit_month_date(v_year, v_month0 + v_whole, v_day);
  if v_last = p_to then return v_whole; end if;
  v_next := public.credit_month_date(v_year, v_month0 + v_whole + 1, v_day);
  return v_whole + (p_to - v_last)::float8 / (v_next - v_last);
end $$;

-- Interés de un pago único (simple o compuesto), sobre el capital y los días indicados.
create or replace function public.credit_single_interest(p_credit jsonb) returns bigint
language plpgsql immutable set search_path = '' as $$
declare
  v_rate float8 := coalesce((p_credit ->> 'rate')::float8, 0);
  v_unit text := coalesce(p_credit ->> 'rate_unit', 'annual_effective');
  v_freq text := p_credit ->> 'frequency';
  v_start date := (p_credit ->> 'start_date')::date;
  v_first date := (p_credit ->> 'first_due_date')::date;
  v_compound boolean := coalesce(p_credit ->> 'single_interest_mode', 'simple') = 'compound';
  v_annual float8 := public.credit_annual_rate(v_rate, v_unit, v_freq);
  v_factor float8; v_periods float8;
begin
  if v_unit = 'monthly_effective' then
    v_periods := public.credit_month_fraction(v_start, v_first);
    v_factor := case when v_compound then pg_catalog.power(1 + v_rate, v_periods) - 1 else v_rate * v_periods end;
  else
    v_factor := case when v_compound then public.credit_period_rate(v_rate, v_unit, v_freq, v_first - v_start)
                     else v_annual * (v_first - v_start) / 365.0 end;
  end if;
  return public.credit_jround((p_credit ->> 'principal')::bigint * v_factor);
end $$;

-- Valida que un cronograma nuevo corresponda a las condiciones del crédito.
create or replace function public.credit_validate_schedule(p_credit jsonb, p_schedule jsonb) returns void
language plpgsql stable set search_path = '' as $$
declare
  v_mode text := p_credit ->> 'interest_mode';
  v_freq text := p_credit ->> 'frequency';
  v_principal bigint := (p_credit ->> 'principal')::bigint;
  v_start date := (p_credit ->> 'start_date')::date;
  v_first date := (p_credit ->> 'first_due_date')::date;
  v_count int := case when p_credit ->> 'interest_mode' = 'single_due' then 1 else (p_credit ->> 'installment_count')::int end;
  v_rate float8 := coalesce((p_credit ->> 'rate')::float8, 0);
  v_unit text := coalesce(p_credit ->> 'rate_unit', 'annual_effective');
  v_fixed bigint := coalesce((p_credit ->> 'fixed_interest_amount')::bigint, 0);
  v_fee bigint := coalesce((p_credit ->> 'fee_per_installment')::bigint, 0);
  v_single text := coalesce(p_credit ->> 'single_interest_mode', 'simple');
  v_anchor int := extract(day from (p_credit ->> 'first_due_date')::date)::int;
  v_dates date[] := '{}'; v_rates float8[] := '{}';
  v_prev date; v_growth float8 := 1; v_discount float8 := 0; v_installment bigint;
  v_balance bigint := (p_credit ->> 'principal')::bigint;
  v_base bigint; v_tol_i int; v_tol_p int; v_exp bigint; v_k int := 0; v_expected_principal bigint;
  r record;
  v_msg text := 'El cronograma no corresponde a las condiciones pactadas';
begin
  if v_mode not in ('balance', 'fixed_period', 'fixed_installment', 'single_due')
     or v_freq not in ('monthly', 'biweekly', 'weekly', 'once')
     or v_principal <= 0 or v_principal > 9007199254740991
     or v_count < 1 or v_count > 600
     or v_first < v_start
     or v_fixed < 0 or v_fee < 0
     or v_single not in ('simple', 'compound') then
    raise exception 'Las condiciones del crédito son contradictorias.';
  end if;
  if v_mode <> 'fixed_period' then perform public.credit_annual_rate(v_rate, v_unit, v_freq); end if;
  if pg_catalog.jsonb_array_length(p_schedule) <> v_count then
    raise exception '% (el número de cuotas no coincide).', v_msg;
  end if;

  for i in 0 .. v_count - 1 loop
    v_dates := v_dates || public.credit_due_date_at(v_freq, v_first, i, v_anchor);
    if i > 0 and v_dates[i + 1] <= v_dates[i] then raise exception 'Las fechas de vencimiento deben ser crecientes.'; end if;
  end loop;

  if v_mode = 'fixed_installment' then
    v_prev := v_start;
    for i in 1 .. v_count loop
      v_rates := v_rates || public.credit_period_rate(v_rate, v_unit, v_freq, v_dates[i] - v_prev);
      v_growth := v_growth * (1 + v_rates[i]);
      v_discount := v_discount + 1 / v_growth;
      v_prev := v_dates[i];
    end loop;
    if v_discount is null or v_discount <= 0 then raise exception 'No se pudo calcular la cuota con las condiciones indicadas.'; end if;
    v_installment := public.credit_jround(v_principal / v_discount);
  end if;
  v_base := v_principal / v_count;
  v_prev := v_start;

  for r in
    select * from pg_catalog.jsonb_to_recordset(p_schedule) as x(
      installment_no int, due_date date, opening_balance bigint, principal_due bigint,
      interest_due bigint, fees_due bigint, total_due bigint)
    order by installment_no
  loop
    v_k := v_k + 1;
    if r.installment_no is distinct from v_k or r.due_date is distinct from v_dates[v_k] then
      raise exception '% (cuota %: la fecha o el número no coinciden).', v_msg, v_k;
    end if;
    if r.opening_balance is distinct from v_balance then
      raise exception '% (cuota %: el saldo inicial no coincide).', v_msg, v_k;
    end if;
    if r.fees_due is distinct from v_fee then
      raise exception '% (cuota %: el cargo esperado es % y se recibió %).', v_msg, v_k, v_fee, r.fees_due;
    end if;
    if r.total_due is distinct from r.principal_due + r.interest_due + r.fees_due then
      raise exception '% (cuota %: el total no suma sus componentes).', v_msg, v_k;
    end if;

    if v_mode = 'single_due' then
      v_exp := public.credit_single_interest(p_credit);
      v_expected_principal := v_principal;
    elsif v_mode = 'fixed_period' then
      v_exp := v_fixed;
      v_expected_principal := case when v_k = v_count then v_balance else least(v_balance, v_base) end;
    elsif v_mode = 'balance' then
      v_exp := public.credit_jround(v_balance * public.credit_period_rate(v_rate, v_unit, v_freq, v_dates[v_k] - v_prev));
      v_expected_principal := case when v_k = v_count then v_balance else least(v_balance, v_base) end;
    else
      v_exp := public.credit_jround(v_balance * v_rates[v_k]);
      if v_installment <= v_exp and v_balance > 0 then raise exception 'La cuota no cubre los intereses del período.'; end if;
      v_expected_principal := case when v_k = v_count then v_balance else least(v_balance, v_installment - r.interest_due) end;
    end if;

    v_tol_i := case when v_mode = 'fixed_period' then 0 else 1 end;
    v_tol_p := case when v_mode = 'fixed_installment' and v_k < v_count then 1 else 0 end;
    if abs(r.interest_due - v_exp) > v_tol_i then
      raise exception '% (cuota %: interés esperado $%, recibido $%).', v_msg, v_k, v_exp, r.interest_due;
    end if;
    if abs(r.principal_due - v_expected_principal) > v_tol_p then
      raise exception '% (cuota %: capital esperado $%, recibido $%).', v_msg, v_k, v_expected_principal, r.principal_due;
    end if;
    v_balance := v_balance - r.principal_due;
    v_prev := v_dates[v_k];
  end loop;
  if v_k <> v_count or v_balance <> 0 then raise exception '% (el capital no queda saldado).', v_msg; end if;
end $$;

-- Valida las cuotas futuras que reemplazan el cronograma tras un abono extraordinario.
-- Se llama desde record_credit_payment cuando ya están registradas las asignaciones del pago.
create or replace function public.credit_validate_recast(
  p_credit_id uuid, p_owner_id uuid, p_payment_date date, p_reduction_mode text,
  p_balance_after bigint, p_revised jsonb
) returns void
language plpgsql stable set search_path = '' as $$
declare
  v_credit jsonb;
  v_mode text; v_freq text; v_principal bigint; v_start date;
  v_rate float8; v_unit text; v_fixed bigint; v_fee bigint; v_single text;
  v_frozen_remaining bigint; v_frozen_last date; v_future bigint;
  v_old_dates date[]; v_old_count int; v_old_sum bigint; v_old_first_total bigint;
  v_m int; v_expected_m int; v_cands date[]; v_cand date; v_err text;
  v_k int; v_prev date; v_balance bigint; v_exp bigint; v_installment bigint;
  v_growth float8; v_discount float8; v_rates float8[]; v_first_no int;
  v_base bigint; v_expected_principal bigint; v_tol_i int; v_tol_p int;
  v_accrued bigint; v_future_int bigint; v_annual float8;
  r record;
  v_msg text := 'El cronograma recalculado no corresponde a las condiciones pactadas';
begin
  select to_jsonb(c) into v_credit from public.credit_contracts c where c.id = p_credit_id and c.owner_id = p_owner_id;
  if v_credit is null then raise exception 'No encontramos este crédito.'; end if;
  v_mode := v_credit ->> 'interest_mode'; v_freq := v_credit ->> 'frequency';
  v_principal := (v_credit ->> 'principal')::bigint; v_start := (v_credit ->> 'start_date')::date;
  v_rate := coalesce((v_credit ->> 'rate')::float8, 0); v_unit := coalesce(v_credit ->> 'rate_unit', 'annual_effective');
  v_fixed := coalesce((v_credit ->> 'fixed_interest_amount')::bigint, 0);
  v_fee := coalesce((v_credit ->> 'fee_per_installment')::bigint, 0);
  v_single := coalesce(v_credit ->> 'single_interest_mode', 'simple');
  v_m := pg_catalog.jsonb_array_length(p_revised);

  select coalesce(sum(i.principal_due - coalesce((select sum(a.principal_amount) from public.credit_payment_allocations a
           where a.installment_id = i.id and a.owner_id = p_owner_id), 0)), 0)
  into v_frozen_remaining
  from public.credit_installments i
  where i.credit_id = p_credit_id and i.owner_id = p_owner_id and i.is_current
    and (i.due_date <= p_payment_date or exists (select 1 from public.credit_payment_allocations a where a.installment_id = i.id and a.owner_id = p_owner_id));
  select i.due_date into v_frozen_last
  from public.credit_installments i
  where i.credit_id = p_credit_id and i.owner_id = p_owner_id and i.is_current
    and (i.due_date <= p_payment_date or exists (select 1 from public.credit_payment_allocations a where a.installment_id = i.id and a.owner_id = p_owner_id))
  order by i.due_date desc, i.installment_no desc limit 1;

  select coalesce(array_agg(f.due_date order by f.due_date, f.installment_no), '{}'), count(*)::int, coalesce(sum(f.principal_due), 0)
  into v_old_dates, v_old_count, v_old_sum
  from public.credit_installments f
  where f.credit_id = p_credit_id and f.owner_id = p_owner_id and f.is_current and f.due_date > p_payment_date
    and not exists (select 1 from public.credit_payment_allocations a where a.installment_id = f.id and a.owner_id = p_owner_id);
  select f.principal_due + f.interest_due into v_old_first_total
  from public.credit_installments f
  where f.credit_id = p_credit_id and f.owner_id = p_owner_id and f.is_current and f.due_date > p_payment_date
    and not exists (select 1 from public.credit_payment_allocations a where a.installment_id = f.id and a.owner_id = p_owner_id)
  order by f.due_date, f.installment_no limit 1;

  v_future := p_balance_after - v_frozen_remaining;
  if v_m = 0 or v_future <= 0 then return; end if;
  if v_m > v_old_count then raise exception '% (hay más cuotas que antes del abono).', v_msg; end if;
  if v_mode = 'single_due' and v_m <> 1 then raise exception '% (un pago único solo tiene una cuota).', v_msg; end if;

  v_expected_m := case
    when v_mode = 'single_due' or p_reduction_mode = 'installment' or v_mode = 'fixed_installment' then v_old_count
    else greatest(1, least(v_old_count, ceil(v_future::float8 / greatest(1, v_old_sum::float8 / v_old_count))::int)) end;
  if v_mode <> 'single_due' and v_mode <> 'fixed_installment' and abs(v_m - v_expected_m) > 1 and p_reduction_mode = 'term' then
    raise exception '% (el número de cuotas recalculadas no coincide).', v_msg;
  end if;
  if p_reduction_mode = 'installment' and v_m <> v_old_count then
    raise exception '% (el plazo debe conservarse).', v_msg;
  end if;

  v_cands := case when v_frozen_last is null then array[p_payment_date] else array[v_frozen_last, p_payment_date] end;
  foreach v_cand in array v_cands loop
    v_err := null; v_k := 0; v_prev := v_cand; v_balance := v_future; v_rates := '{}'; v_growth := 1; v_discount := 0;
    v_base := v_future / v_m; v_installment := null;

    if v_mode = 'fixed_installment' and p_reduction_mode = 'installment' then
      for r in select (x ->> 'due_date')::date as d from pg_catalog.jsonb_array_elements(p_revised) with ordinality as t(x, n) order by n loop
        v_rates := v_rates || public.credit_period_rate(v_rate, v_unit, v_freq, r.d - v_prev);
        v_growth := v_growth * (1 + v_rates[array_length(v_rates, 1)]);
        v_discount := v_discount + 1 / v_growth;
        v_prev := r.d;
      end loop;
      v_installment := public.credit_jround(v_future / v_discount);
      v_prev := v_cand;
    elsif v_mode = 'fixed_installment' then
      v_prev := p_payment_date;
      v_installment := v_old_first_total;
    end if;

    for r in
      select * from pg_catalog.jsonb_to_recordset(p_revised) as x(
        installment_no int, due_date date, opening_balance bigint, principal_due bigint,
        interest_due bigint, fees_due bigint, total_due bigint)
      order by installment_no
    loop
      v_k := v_k + 1;
      if v_k = 1 then v_first_no := r.installment_no; end if;
      if r.installment_no <> v_first_no + v_k - 1 or r.due_date is distinct from v_old_dates[v_k] then
        v_err := format('cuota %s: la fecha o el número no coinciden', v_k); exit;
      end if;
      if r.opening_balance is distinct from v_balance then v_err := format('cuota %s: el saldo inicial no coincide', v_k); exit; end if;
      if r.fees_due is distinct from v_fee then v_err := format('cuota %s: el cargo esperado es %s y se recibió %s', v_k, v_fee, r.fees_due); exit; end if;
      if r.total_due is distinct from r.principal_due + r.interest_due + r.fees_due then v_err := format('cuota %s: el total no suma sus componentes', v_k); exit; end if;

      v_tol_i := 1; v_tol_p := 0;
      if v_mode = 'single_due' then
        v_annual := public.credit_annual_rate(v_rate, v_unit, v_freq);
        if v_single = 'compound' then
          v_accrued := public.credit_jround(v_principal * public.credit_period_rate(v_rate, v_unit, v_freq, p_payment_date - v_start));
          v_future_int := public.credit_jround(v_future * public.credit_period_rate(v_rate, v_unit, v_freq, r.due_date - p_payment_date));
        else
          v_accrued := public.credit_jround(v_principal * v_annual * (p_payment_date - v_start) / 365.0);
          v_future_int := public.credit_jround(v_future * v_annual * (r.due_date - p_payment_date) / 365.0);
        end if;
        v_exp := v_accrued + v_future_int; v_tol_i := 2; v_expected_principal := v_future;
      elsif v_mode = 'fixed_period' then
        v_exp := v_fixed; v_tol_i := 0;
        v_expected_principal := case when v_k = v_m then v_balance else least(v_balance, v_base) end;
      elsif v_mode = 'balance' then
        v_exp := public.credit_jround(v_balance * public.credit_period_rate(v_rate, v_unit, v_freq, r.due_date - v_prev));
        v_expected_principal := case when v_k = v_m then v_balance else least(v_balance, v_base) end;
      else
        if p_reduction_mode = 'installment' then
          v_exp := public.credit_jround(v_balance * v_rates[v_k]);
        else
          v_exp := public.credit_jround(v_balance * public.credit_period_rate(v_rate, v_unit, v_freq, r.due_date - v_prev));
        end if;
        v_tol_p := case when v_k < v_m then 1 else 0 end;
        v_expected_principal := case when v_k = v_m then v_balance else least(v_balance, v_installment - r.interest_due) end;
      end if;
      if abs(r.interest_due - v_exp) > v_tol_i then
        v_err := format('cuota %s: interés esperado $%s, recibido $%s', v_k, v_exp, r.interest_due); exit;
      end if;
      if abs(r.principal_due - v_expected_principal) > v_tol_p then
        v_err := format('cuota %s: capital esperado $%s, recibido $%s', v_k, v_expected_principal, r.principal_due); exit;
      end if;
      v_balance := v_balance - r.principal_due;
      v_prev := r.due_date;
    end loop;
    if v_err is null and v_balance <> 0 then v_err := 'el capital no queda saldado'; end if;
    if v_err is null then return; end if;
  end loop;
  raise exception '% (%).', v_msg, v_err;
end $$;

-- Funciones internas: solo las ejecutan las funciones SECURITY DEFINER del módulo de créditos.
revoke all on function public.credit_jround(float8) from public, anon, authenticated;
revoke all on function public.credit_month_date(int, int, int) from public, anon, authenticated;
revoke all on function public.credit_due_date_at(text, date, int, int) from public, anon, authenticated;
revoke all on function public.credit_annual_rate(float8, text, text) from public, anon, authenticated;
revoke all on function public.credit_period_rate(float8, text, text, int) from public, anon, authenticated;
revoke all on function public.credit_month_fraction(date, date) from public, anon, authenticated;
revoke all on function public.credit_single_interest(jsonb) from public, anon, authenticated;
revoke all on function public.credit_validate_schedule(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.credit_validate_recast(uuid, uuid, date, text, bigint, jsonb) from public, anon, authenticated;

-- Conecta el validador a las funciones existentes. Cada cambio exige que el punto de inserción exista una sola vez;
-- si la función ya fue modificada (ya llama al validador) no hace nada.
do $patch$
declare
  v_def text; v_anchor text; v_call text; v_proc regprocedure; v_label text;
  v_targets text[][] := array[
    ['public.create_credit_contract(jsonb,jsonb,boolean,uuid)',
     'insert into public.credit_contracts (',
     'perform public.credit_validate_schedule(p_credit, p_schedule);' || chr(10) || '  '],
    ['public.update_credit_contract_without_payments(uuid,jsonb,jsonb,uuid)',
     'v_version := v_credit.schedule_version + 1;',
     'perform public.credit_validate_schedule(p_credit, p_schedule);' || chr(10) || '  '],
    ['public.record_credit_payment(uuid,date,bigint,text,jsonb,boolean,bigint,text,jsonb,uuid)',
     '    update public.credit_installments i' || chr(10) || '    set is_current = false' || chr(10) || '    where v_balance_after > 0',
     '    if v_balance_after > 0 then perform public.credit_validate_recast(p_credit_id, v_owner_id, p_payment_date, p_reduction_mode, v_balance_after, p_revised_installments); end if;' || chr(10)]
  ];
begin
  for i in 1 .. array_length(v_targets, 1) loop
    v_proc := v_targets[i][1]::regprocedure; v_anchor := v_targets[i][2]; v_call := v_targets[i][3];
    v_def := pg_get_functiondef(v_proc);
    if position('credit_validate_' in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v_anchor, ''))) <> length(v_anchor) then
      raise exception 'No se pudo conectar el validador a %: el punto de inserción no es único.', v_targets[i][1];
    end if;
    execute replace(v_def, v_anchor, v_call || v_anchor);
  end loop;
end $patch$;
