create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_profiles_names_limit
    check (char_length(first_name) <= 80 and char_length(last_name) <= 80),
  constraint user_profiles_phone_limit
    check (char_length(phone) <= 30)
);

create table if not exists public.consent_acceptances (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null,
  privacy_version text not null,
  terms_accepted boolean not null,
  treatment_authorized boolean not null,
  accepted_at timestamptz not null default now(),
  constraint consent_acceptances_explicit_acceptance
    check (terms_accepted and treatment_authorized)
);

create index if not exists consent_acceptances_owner_accepted
  on public.consent_acceptances(owner_id, accepted_at desc);
create unique index if not exists consent_acceptances_owner_version
  on public.consent_acceptances(owner_id, terms_version, privacy_version);

alter table public.user_profiles enable row level security;
alter table public.consent_acceptances enable row level security;

revoke all privileges on table public.user_profiles from public, anon, authenticated;
revoke all privileges on table public.consent_acceptances from public, anon, authenticated;

grant select, insert, update on table public.user_profiles to authenticated;
grant select on table public.consent_acceptances to authenticated;

drop policy if exists user_profiles_select_owner on public.user_profiles;
create policy user_profiles_select_owner
on public.user_profiles for select to authenticated
using (id = (select auth.uid()));

drop policy if exists user_profiles_insert_owner on public.user_profiles;
create policy user_profiles_insert_owner
on public.user_profiles for insert to authenticated
with check (id = (select auth.uid()));

drop policy if exists user_profiles_update_owner on public.user_profiles;
create policy user_profiles_update_owner
on public.user_profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

drop policy if exists consent_acceptances_select_owner on public.consent_acceptances;
create policy consent_acceptances_select_owner
on public.consent_acceptances for select to authenticated
using (owner_id = (select auth.uid()));

create or replace function public.record_consent_acceptance(
  p_terms_version text,
  p_privacy_version text,
  p_terms_accepted boolean,
  p_treatment_authorized boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_id uuid := auth.uid();
  v_id uuid;
begin
  if v_owner_id is null then
    raise exception 'Debes iniciar sesión para registrar el consentimiento.';
  end if;
  if coalesce(p_terms_accepted, false) is distinct from true
     or coalesce(p_treatment_authorized, false) is distinct from true
     or btrim(coalesce(p_terms_version, '')) <> '2026-11-25'
     or btrim(coalesce(p_privacy_version, '')) <> '2026-11-25' then
    raise exception 'La aceptación debe corresponder a las versiones publicadas y a ambas declaraciones expresas.';
  end if;

  -- Solo se registra si la declaración original existe en los metadatos
  -- recibidos durante el alta. La fecha se genera en el servidor.
  if not exists (
    select 1
    from auth.users u
    where u.id = v_owner_id
      and u.raw_user_meta_data ->> 'terms_accepted' = 'true'
      and u.raw_user_meta_data ->> 'treatment_authorized' = 'true'
      and u.raw_user_meta_data ->> 'terms_version' = '2026-11-25'
      and u.raw_user_meta_data ->> 'privacy_version' = '2026-11-25'
  ) then
    raise exception 'No existe una declaración de aceptación válida para esta cuenta.';
  end if;

  insert into public.consent_acceptances (
    owner_id, terms_version, privacy_version,
    terms_accepted, treatment_authorized, accepted_at
  )
  values (
    v_owner_id, btrim(p_terms_version), btrim(p_privacy_version),
    true, true, now()
  )
  on conflict (owner_id, terms_version, privacy_version) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
    from public.consent_acceptances
    where owner_id = v_owner_id
      and terms_version = btrim(p_terms_version)
      and privacy_version = btrim(p_privacy_version)
      and terms_accepted
      and treatment_authorized
    order by accepted_at desc
    limit 1;
  end if;
  return v_id;
end;
$function$;

revoke all on function public.record_consent_acceptance(text, text, boolean, boolean) from public, anon;
grant execute on function public.record_consent_acceptance(text, text, boolean, boolean) to authenticated;

create or replace function public.handle_auth_user_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from public.app_data where owner_id = old.id;
  delete from public.credit_contracts where owner_id = old.id;
  delete from public.user_profiles where id = old.id;
  delete from public.consent_acceptances where owner_id = old.id;
  return old;
end;
$function$;

drop trigger if exists nucleo_delete_auth_user_data on auth.users;
create trigger nucleo_delete_auth_user_data
before delete on auth.users
for each row execute function public.handle_auth_user_before_delete();

revoke all on function public.handle_auth_user_before_delete() from public, anon, authenticated;


-- Evidencia del consentimiento en el alta: el evento y su fecha se generan
-- dentro de PostgreSQL, no mediante una escritura directa del navegador.
create or replace function public.handle_auth_user_consent_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.raw_user_meta_data ->> 'terms_accepted' = 'true'
     and new.raw_user_meta_data ->> 'treatment_authorized' = 'true'
     and new.raw_user_meta_data ->> 'terms_version' = '2026-11-25'
     and new.raw_user_meta_data ->> 'privacy_version' = '2026-11-25' then
    insert into public.consent_acceptances (
      owner_id, terms_version, privacy_version,
      terms_accepted, treatment_authorized, accepted_at
    )
    values (
      new.id, '2026-11-25', '2026-11-25', true, true, now()
    )
    on conflict (owner_id, terms_version, privacy_version) do nothing;
  end if;
  return new;
end;
$function$;

drop trigger if exists nucleo_record_auth_user_consent on auth.users;
create trigger nucleo_record_auth_user_consent
after insert on auth.users
for each row execute function public.handle_auth_user_consent_after_insert();

revoke all on function public.handle_auth_user_consent_after_insert() from public, anon, authenticated;
