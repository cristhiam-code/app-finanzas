-- Permite que una cuenta antigua registre su aceptación expresa.
-- El usuario sale de auth.uid() y la fecha la pone el servidor.
create or replace function public.record_consent_acceptance(
  p_terms_version text, p_privacy_version text,
  p_terms_accepted boolean, p_treatment_authorized boolean
) returns uuid
language plpgsql security definer set search_path to ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_id uuid;
begin
  if v_owner_id is null then
    raise exception 'Debes iniciar sesión para registrar el consentimiento.';
  end if;
  if p_terms_accepted is distinct from true
     or p_treatment_authorized is distinct from true
     or btrim(coalesce(p_terms_version, '')) <> '2026-11-25'
     or btrim(coalesce(p_privacy_version, '')) <> '2026-11-25' then
    raise exception 'La aceptación debe corresponder a las versiones publicadas y a ambas declaraciones expresas.';
  end if;

  insert into public.consent_acceptances (
    owner_id, terms_version, privacy_version, terms_accepted, treatment_authorized, accepted_at
  ) values (v_owner_id, '2026-11-25', '2026-11-25', true, true, now())
  on conflict (owner_id, terms_version, privacy_version) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.consent_acceptances
    where owner_id = v_owner_id and terms_version = '2026-11-25' and privacy_version = '2026-11-25';
  end if;
  return v_id;
end;
$function$;
