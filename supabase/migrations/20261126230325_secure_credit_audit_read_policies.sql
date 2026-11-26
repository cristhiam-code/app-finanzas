-- Allow each authenticated owner to read their own credit audit history.
-- Writes remain restricted to SECURITY DEFINER RPCs that validate auth.uid()
-- and scope every operation by owner_id.

create policy credit_payment_reversals_select_owner
on public.credit_payment_reversals
for select
to authenticated
using (owner_id = (select auth.uid()));

create policy credit_contract_deletions_select_owner
on public.credit_contract_deletions
for select
to authenticated
using (owner_id = (select auth.uid()));

grant select on table public.credit_payment_reversals to authenticated;
grant select on table public.credit_contract_deletions to authenticated;
