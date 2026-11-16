-- Restore a user's complete snapshot in one transaction.
-- SECURITY INVOKER preserves the caller's RLS and table privileges.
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

  -- La restauración reemplaza el snapshot completo del usuario.
  -- Exigir las cinco colecciones evita borrar datos por un JSON parcial.
  if exists (
    select 1
    from unnest(v_allowed) as required(collection)
    where not (p_snapshot ? required.collection)
  ) then
    raise exception 'El respaldo está incompleto: debe incluir las cinco colecciones.';
  end if;

  foreach v_collection in array v_allowed loop
    if p_snapshot ? v_collection
       and jsonb_typeof(p_snapshot -> v_collection) <> 'object' then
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
grant execute on function public.restore_app_data(jsonb) to authenticated;
