-- Production alignment: additive audit schema required by current credit lifecycle.
alter table public.credit_transactions
  add column if not exists is_voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;
alter table public.credit_contracts
  add column if not exists interest_status text not null default 'estimated',
  add column if not exists interest_evidence text not null default '';
do $$
begin
  if not exists (select 1 from pg_constraint where conname='credit_contracts_interest_status_check' and conrelid='public.credit_contracts'::regclass) then
    alter table public.credit_contracts add constraint credit_contracts_interest_status_check check (interest_status in ('estimated','confirmed'));
  end if;
  if not exists (select 1 from pg_constraint where conname='credit_contracts_interest_evidence_check' and conrelid='public.credit_contracts'::regclass) then
    alter table public.credit_contracts add constraint credit_contracts_interest_evidence_check check (length(interest_evidence) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname='credit_contracts_confirmed_interest_has_evidence' and conrelid='public.credit_contracts'::regclass) then
    alter table public.credit_contracts add constraint credit_contracts_confirmed_interest_has_evidence check (interest_status <> 'confirmed' or length(btrim(interest_evidence)) > 0);
  end if;
end $$;
create table if not exists public.credit_payment_reversals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  credit_id uuid not null, transaction_id uuid not null,
  amount bigint not null check (amount > 0),
  principal_amount bigint not null check (principal_amount >= 0),
  interest_amount bigint not null check (interest_amount >= 0),
  fees_amount bigint not null check (fees_amount >= 0),
  reason text not null check (length(btrim(reason)) between 5 and 500),
  allocations_snapshot jsonb not null default '[]'::jsonb,
  idempotency_key uuid not null, request_hash text not null,
  created_at timestamptz not null default now(),
  unique(owner_id,idempotency_key),
  foreign key (credit_id,owner_id) references public.credit_contracts(id,owner_id),
  foreign key (transaction_id,credit_id,owner_id) references public.credit_transactions(id,credit_id,owner_id)
);
create table if not exists public.credit_contract_deletions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  credit_id uuid not null,
  reason text not null check (length(btrim(reason)) between 5 and 500),
  snapshot jsonb not null, idempotency_key uuid not null,
  request_hash text not null, created_at timestamptz not null default now(),
  unique(owner_id,idempotency_key)
);
alter table public.credit_payment_reversals enable row level security;
alter table public.credit_contract_deletions enable row level security;
drop policy if exists credit_payment_reversals_select_owner on public.credit_payment_reversals;
create policy credit_payment_reversals_select_owner on public.credit_payment_reversals
for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists credit_contract_deletions_select_owner on public.credit_contract_deletions;
create policy credit_contract_deletions_select_owner on public.credit_contract_deletions
for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.credit_payment_reversals, public.credit_contract_deletions from anon, authenticated;
grant select on public.credit_payment_reversals, public.credit_contract_deletions to authenticated;