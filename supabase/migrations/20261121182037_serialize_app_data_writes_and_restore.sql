-- Serialize every app_data write for a user with full-snapshot restores.
-- The transaction-scoped advisory lock is shared by row writes and restore RPCs.

create or replace function public.lock_app_data_user_write()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_owner_id uuid;
begin
  if tg_op = 'DELETE' then
    v_owner_id := old.owner_id;
  else
    v_owner_id := new.owner_id;
  end if;

  if tg_op = 'UPDATE' and old.owner_id is distinct from new.owner_id then
    raise exception 'No se permite cambiar el propietario de un registro financiero.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner_id::text, 78123641)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

revoke all on function public.lock_app_data_user_write() from public;
revoke all on function public.lock_app_data_user_write() from anon;
revoke all on function public.lock_app_data_user_write() from service_role;
grant execute on function public.lock_app_data_user_write() to authenticated;

drop trigger if exists app_data_serialize_user_writes on public.app_data;
create trigger app_data_serialize_user_writes
before insert or update or delete on public.app_data
for each row execute function public.lock_app_data_user_write();

create or replace function public.restore_app_data(p_snapshot jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_collection text;
  v_record record;
  v_allowed text[] := array['debts', 'payments', 'incomes', 'expenses', 'settings'];
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para restaurar un respaldo.';
  end if;

  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'El archivo de respaldo no tiene un formato válido.';
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_snapshot) as keys(key)
    where not (keys.key = any(v_allowed))
  ) then
    raise exception 'El respaldo contiene secciones no reconocidas.';
  end if;

  if exists (
    select 1
    from unnest(v_allowed) as required(collection)
    where not (p_snapshot ? required.collection)
  ) then
    raise exception 'El respaldo está incompleto: debe incluir las cinco colecciones.';
  end if;

  foreach v_collection in array v_allowed loop
    if jsonb_typeof(p_snapshot -> v_collection) is distinct from 'object' then
      raise exception 'La colección % no tiene un formato válido.', v_collection;
    end if;

    for v_record in
      select key, value
      from jsonb_each(coalesce(p_snapshot -> v_collection, '{}'::jsonb))
    loop
      if v_record.key = ''
         or jsonb_typeof(v_record.value) <> 'object' then
        raise exception 'El respaldo contiene un registro inválido en %.', v_collection;
      end if;
    end loop;
  end loop;

  -- Wait for in-flight writes and prevent new writes until this restore commits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 78123641)
  );

  delete from public.app_data
  where owner_id = v_user_id;

  foreach v_collection in array v_allowed loop
    insert into public.app_data (owner_id, collection, id, data)
    select v_user_id, v_collection, item.key, item.value
    from jsonb_each(coalesce(p_snapshot -> v_collection, '{}'::jsonb)) as item;
  end loop;
end;
$function$;

revoke all on function public.restore_app_data(jsonb) from public;
revoke all on function public.restore_app_data(jsonb) from anon;
revoke all on function public.restore_app_data(jsonb) from service_role;
grant execute on function public.restore_app_data(jsonb) to authenticated;
