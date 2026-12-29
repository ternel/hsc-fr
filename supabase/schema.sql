-- =====================================================================
--  HSC 30 – Qui vient ? — schéma Supabase
--  À coller dans Supabase > SQL Editor > New query, puis "Run".
--  Le script peut être relancé sans risque (idempotent), y compris sur
--  une base créée avec l'ancienne version (email au lieu du mot de passe).
-- =====================================================================

-- bcrypt pour stocker les mots de passe chiffrés
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.participants (
  id            uuid primary key default gen_random_uuid(),
  pseudo        text not null,
  password_hash text not null,
  days          text[]  not null default '{}',
  nights        text[]  not null default '{}',
  outbound      jsonb   not null default '{}'::jsonb,
  return_trip   jsonb   not null default '{}'::jsonb,
  hotel_name    text,
  hotel_address text,
  room_share    boolean not null default false,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Migration depuis l'ancienne version (email) : les anciennes inscriptions
-- n'ont pas de mot de passe et sont supprimées.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'participants' and column_name = 'email') then
    delete from public.participants;
    alter table public.participants drop column email;
    alter table public.participants add column if not exists password_hash text not null;
  end if;
end $$;

-- Niveau de certitude : 'sur' | 'probable' | 'incertain' (null = non précisé).
-- Pour les trajets, il est stocké dans le JSON (outbound.certainty, return_trip.certainty).
alter table public.participants add column if not exists presence_certainty text;
alter table public.participants add column if not exists hotel_certainty    text;

create unique index if not exists participants_pseudo_key
  on public.participants (lower(pseudo));

-- La table n'est JAMAIS accessible directement depuis le navigateur :
-- RLS activé et aucune policy => tout passe par les fonctions ci-dessous.
alter table public.participants enable row level security;
revoke all on public.participants from anon, authenticated;

-- ---------------------------------------------------------------------
-- Code d'accès partagé
-- Le code n'est PAS dans ce fichier (le dépôt est public) : il est stocké
-- chiffré dans app_config. Pour le définir ou le changer, exécute dans
-- le SQL Editor :   select public.set_access_code('mon-code');
-- ---------------------------------------------------------------------
create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- Vérifie le code (insensible à la casse et aux espaces autour)
create or replace function public.check_access(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select c.value = extensions.crypt(lower(trim(coalesce(p_code, ''))), c.value)
     from public.app_config c where c.key = 'access_code_hash'),
    false);
$$;

-- Lève une erreur si le code est mauvais (usage interne)
create or replace function public.require_access(p_code text)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.check_access(p_code) then
    raise exception 'Code d''accès incorrect.' using errcode = '28000';
  end if;
end;
$$;

-- Définit / change le code (uniquement depuis le SQL Editor de Supabase)
create or replace function public.set_access_code(p_code text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_code is null or length(trim(p_code)) < 3 then
    raise exception 'Code trop court (3 caractères minimum).';
  end if;
  insert into public.app_config (key, value)
  values ('access_code_hash', extensions.crypt(lower(trim(p_code)), extensions.gen_salt('bf')))
  on conflict (key) do update set value = excluded.value;
  return 'Code d''accès enregistré.';
end;
$$;

-- ---------------------------------------------------------------------
-- Nettoyage des données envoyées par le navigateur
-- On ne garde que les champs connus, avec des valeurs du bon type/format :
-- tout le reste est ignoré (un appel direct à l'API ne peut rien injecter
-- d'inattendu dans la page récapitulative).
-- ---------------------------------------------------------------------
create or replace function public.clean_text(v jsonb, max_len int)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(v) in ('string', 'number')
              then nullif(left(trim(v #>> '{}'), max_len), '') end;
$$;

create or replace function public.clean_dates(v jsonb)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(array(
    select distinct e
    from jsonb_array_elements_text(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) e
    where e ~ '^\d{4}-\d{2}-\d{2}$'
    order by e
    limit 15
  ), '{}');
$$;

create or replace function public.clean_trip(t jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  r jsonb := '{}'::jsonb;
  k text;
  v text;
begin
  if t is null or jsonb_typeof(t) <> 'object' then
    return r;
  end if;
  -- valeurs fermées
  v := public.clean_text(t->'transport', 20);
  if v in ('voiture', 'covoit', 'train', 'avion', 'bus', 'autre') then r := r || jsonb_build_object('transport', v); end if;
  v := public.clean_text(t->'certainty', 20);
  if v in ('sur', 'probable', 'incertain') then r := r || jsonb_build_object('certainty', v); end if;
  v := public.clean_text(t->'date', 10);
  if v ~ '^\d{4}-\d{2}-\d{2}$' then r := r || jsonb_build_object('date', v); end if;
  foreach k in array array['dep_time', 'arr_time'] loop
    v := public.clean_text(t->k, 5);
    if v ~ '^\d{2}:\d{2}$' then r := r || jsonb_build_object(k, v); end if;
  end loop;
  v := public.clean_text(t->'seats', 2);
  if v ~ '^\d{1,2}$' and v::int between 0 and 8 then r := r || jsonb_build_object('seats', v::int); end if;
  -- textes libres (longueur limitée)
  foreach k in array array['from', 'to', 'number', 'driver', 'via', 'transfer', 'notes'] loop
    v := public.clean_text(t->k, 300);
    if v is not null then r := r || jsonb_build_object(k, v); end if;
  end loop;
  return r;
end;
$$;

-- Anciennes signatures (versions précédentes du site)
drop function if exists public.get_participant(text, text);
drop function if exists public.delete_participant(text, text);
drop function if exists public.list_participants();
drop function if exists public.save_participant(jsonb);
-- Le type de retour peut changer d'une version à l'autre : on la recrée
drop function if exists public.list_participants(text);

-- ---------------------------------------------------------------------
-- Liste pour la page récapitulative (sans mot de passe)
-- ---------------------------------------------------------------------
create or replace function public.list_participants(p_code text)
returns table (
  pseudo text, days text[], nights text[], presence_certainty text,
  outbound jsonb, return_trip jsonb,
  hotel_name text, hotel_address text, hotel_certainty text, room_share boolean,
  notes text, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_access(p_code);
  return query
    select p.pseudo, p.days, p.nights, p.presence_certainty,
           p.outbound, p.return_trip,
           p.hotel_name, p.hotel_address, p.hotel_certainty, p.room_share,
           p.notes, p.updated_at
    from public.participants p
    order by lower(p.pseudo);
end;
$$;

-- ---------------------------------------------------------------------
-- Récupérer sa propre inscription (pseudo + mot de passe)
-- ---------------------------------------------------------------------
create or replace function public.get_participant(p_code text, p_pseudo text, p_password text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform public.require_access(p_code);
  select to_jsonb(p) - 'id' - 'password_hash' into v
  from public.participants p
  where lower(p.pseudo) = lower(trim(p_pseudo))
    and p.password_hash = extensions.crypt(p_password, p.password_hash);
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- Créer / mettre à jour son inscription
-- Un pseudo déjà pris ne peut être modifié qu'avec le bon mot de passe.
-- ---------------------------------------------------------------------
create or replace function public.save_participant(p_code text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pseudo   text := trim(p->>'pseudo');
  v_password text := p->>'password';
  v_days     text[];
  v_nights   text[];
  v_presence_c text;
  v_hotel_c    text;
  v_outbound   jsonb;
  v_return     jsonb;
  v_hotel_name text;
  v_hotel_addr text;
  v_notes      text;
  v_existing public.participants;
begin
  perform public.require_access(p_code);
  if jsonb_typeof(p) <> 'object' then
    raise exception 'Données invalides.';
  end if;
  v_days       := public.clean_dates(p->'days');
  v_nights     := public.clean_dates(p->'nights');
  v_presence_c := case when p->>'presence_certainty' in ('sur', 'probable', 'incertain') then p->>'presence_certainty' end;
  v_hotel_c    := case when p->>'hotel_certainty'    in ('sur', 'probable', 'incertain') then p->>'hotel_certainty'    end;
  v_outbound   := public.clean_trip(p->'outbound');
  v_return     := public.clean_trip(p->'return_trip');
  v_hotel_name := public.clean_text(p->'hotel_name', 200);
  v_hotel_addr := public.clean_text(p->'hotel_address', 300);
  v_notes      := public.clean_text(p->'notes', 2000);
  if jsonb_typeof(p->'pseudo') <> 'string' or jsonb_typeof(p->'password') <> 'string' then
    raise exception 'Pseudo ou mot de passe invalide.';
  end if;
  if v_pseudo is null or length(v_pseudo) < 2 or length(v_pseudo) > 64 then
    raise exception 'Pseudo invalide (2 à 64 caractères).';
  end if;
  if v_password is null or length(v_password) < 4 or length(v_password) > 72 then
    raise exception 'Mot de passe invalide (4 à 72 caractères).';
  end if;
  if length(p::text) > 20000 then
    raise exception 'Données trop volumineuses.';
  end if;

  select * into v_existing from public.participants where lower(pseudo) = lower(v_pseudo);

  if found then
    if v_existing.password_hash <> extensions.crypt(v_password, v_existing.password_hash) then
      raise exception 'Ce pseudo est déjà inscrit : mot de passe incorrect.';
    end if;
    update public.participants set
      pseudo        = v_pseudo,
      days          = v_days,
      nights        = v_nights,
      presence_certainty = v_presence_c,
      outbound      = v_outbound,
      return_trip   = v_return,
      hotel_name    = v_hotel_name,
      hotel_address = v_hotel_addr,
      hotel_certainty = v_hotel_c,
      room_share    = coalesce(p->'room_share' = 'true'::jsonb, false),
      notes         = v_notes,
      updated_at    = now()
    where id = v_existing.id;
    return jsonb_build_object('ok', true, 'created', false);
  else
    insert into public.participants
      (pseudo, password_hash, days, nights, presence_certainty, outbound, return_trip,
       hotel_name, hotel_address, hotel_certainty, room_share, notes)
    values
      (v_pseudo, extensions.crypt(v_password, extensions.gen_salt('bf')), v_days, v_nights, v_presence_c,
       v_outbound,
       v_return,
       v_hotel_name,
       v_hotel_addr,
       v_hotel_c,
       coalesce(p->'room_share' = 'true'::jsonb, false),
       v_notes);
    return jsonb_build_object('ok', true, 'created', true);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Supprimer son inscription
-- ---------------------------------------------------------------------
create or replace function public.delete_participant(p_code text, p_pseudo text, p_password text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_access(p_code);
  delete from public.participants p
  where lower(p.pseudo) = lower(trim(p_pseudo))
    and p.password_hash = extensions.crypt(p_password, p.password_hash);
  return found;
end;
$$;

-- ---------------------------------------------------------------------
-- Droits d'exécution
-- (Supabase donne par défaut EXECUTE à anon/authenticated sur les fonctions
--  de public : on retire explicitement, puis on ne redonne que le nécessaire.)
-- ---------------------------------------------------------------------
revoke all on function public.clean_text(jsonb, int)                     from public, anon, authenticated;
revoke all on function public.clean_dates(jsonb)                         from public, anon, authenticated;
revoke all on function public.clean_trip(jsonb)                          from public, anon, authenticated;
revoke all on function public.check_access(text)                         from public, anon, authenticated;
revoke all on function public.require_access(text)                       from public, anon, authenticated;
revoke all on function public.set_access_code(text)                      from public, anon, authenticated;
revoke all on function public.list_participants(text)                    from public, anon, authenticated;
revoke all on function public.get_participant(text, text, text)          from public, anon, authenticated;
revoke all on function public.save_participant(text, jsonb)              from public, anon, authenticated;
revoke all on function public.delete_participant(text, text, text)       from public, anon, authenticated;

grant execute on function public.check_access(text)                      to anon, authenticated;
grant execute on function public.list_participants(text)                 to anon, authenticated;
grant execute on function public.get_participant(text, text, text)       to anon, authenticated;
grant execute on function public.save_participant(text, jsonb)           to anon, authenticated;
grant execute on function public.delete_participant(text, text, text)    to anon, authenticated;

-- ---------------------------------------------------------------------
-- Nettoyage des inscriptions déjà enregistrées (mêmes règles qu'à l'enregistrement)
-- ---------------------------------------------------------------------
update public.participants set
  days          = public.clean_dates(to_jsonb(days)),
  nights        = public.clean_dates(to_jsonb(nights)),
  outbound      = public.clean_trip(outbound),
  return_trip   = public.clean_trip(return_trip),
  hotel_name    = public.clean_text(to_jsonb(hotel_name), 200),
  hotel_address = public.clean_text(to_jsonb(hotel_address), 300),
  notes         = public.clean_text(to_jsonb(notes), 2000),
  presence_certainty = case when presence_certainty in ('sur', 'probable', 'incertain') then presence_certainty end,
  hotel_certainty    = case when hotel_certainty    in ('sur', 'probable', 'incertain') then hotel_certainty    end;
