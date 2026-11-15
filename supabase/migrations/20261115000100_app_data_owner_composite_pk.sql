-- Permite que dos usuarios tengan el mismo id lógico en colecciones distintas
-- sin colisionar: la identidad de cada fila incluye a su propietario.
-- Los registros existentes conservan owner_id y data sin modificación.
alter table public.app_data
  alter column owner_id set not null;

alter table public.app_data
  drop constraint if exists app_data_pkey;

alter table public.app_data
  add constraint app_data_pkey primary key (owner_id, collection, id);

-- Refuerza el aislamiento: autenticados solo operan sobre sus propias filas.
drop policy if exists "solo_propietario" on public.app_data;
create policy "solo_propietario"
on public.app_data
for all
to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
