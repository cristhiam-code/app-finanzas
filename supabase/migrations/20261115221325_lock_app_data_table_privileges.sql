-- Remove table-wide privileges that bypass row-level security.
-- Authenticated users retain only the row operations protected by RLS.
revoke all privileges on table public.app_data from anon;
revoke all privileges on table public.app_data from authenticated;

grant select, insert, update, delete
on table public.app_data
to authenticated;

alter table public.app_data enable row level security;

drop policy if exists "solo_propietario" on public.app_data;
create policy "solo_propietario"
on public.app_data
for all
to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
