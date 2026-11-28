create table public.credit_agreement_simulations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  status text not null default 'draft' check (status in ('draft','proposed','accepted','rejected')),
  terms jsonb not null check (jsonb_typeof(terms) = 'object'),
  schedule jsonb not null check (jsonb_typeof(schedule) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_array_length(schedule) between 1 and 600)
);
create index credit_agreement_simulations_owner_updated
  on public.credit_agreement_simulations(owner_id, updated_at desc);
alter table public.credit_agreement_simulations enable row level security;
revoke all privileges on table public.credit_agreement_simulations from public, anon, authenticated;
grant select, insert, update, delete on table public.credit_agreement_simulations to authenticated;
create policy credit_agreement_simulations_select_owner
  on public.credit_agreement_simulations for select to authenticated
  using (owner_id = (select auth.uid()));
create policy credit_agreement_simulations_insert_owner
  on public.credit_agreement_simulations for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy credit_agreement_simulations_update_owner
  on public.credit_agreement_simulations for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy credit_agreement_simulations_delete_owner
  on public.credit_agreement_simulations for delete to authenticated
  using (owner_id = (select auth.uid()));