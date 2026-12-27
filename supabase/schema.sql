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

-- Anciennes signatures (pseudo + email)
drop function if exists public.get_participant(text, text);
drop function if exists public.delete_participant(text, text);
-- Le type de retour change d'une version à l'autre : on la recrée
drop function if exists public.list_participants();

-- ---------------------------------------------------------------------
-- Liste publique pour la page récapitulative
-- ---------------------------------------------------------------------
create or replace function public.list_participants()
returns table (
  pseudo text, days text[], nights text[], presence_certainty text,
  outbound jsonb, return_trip jsonb,
  hotel_name text, hotel_address text, hotel_certainty text, room_share boolean,
  notes text, updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.pseudo, p.days, p.nights, p.presence_certainty,
         p.outbound, p.return_trip,
         p.hotel_name, p.hotel_address, p.hotel_certainty, p.room_share,
         p.notes, p.updated_at
  from public.participants p
  order by lower(p.pseudo);
$$;

-- ---------------------------------------------------------------------
-- Récupérer sa propre inscription (pseudo + mot de passe)
-- ---------------------------------------------------------------------
create or replace function public.get_participant(p_pseudo text, p_password text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(p) - 'id' - 'password_hash'
  from public.participants p
  where lower(p.pseudo) = lower(trim(p_pseudo))
    and p.password_hash = extensions.crypt(p_password, p.password_hash);
$$;

-- ---------------------------------------------------------------------
-- Créer / mettre à jour son inscription
-- Un pseudo déjà pris ne peut être modifié qu'avec le bon mot de passe.
-- ---------------------------------------------------------------------
create or replace function public.save_participant(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo   text := trim(p->>'pseudo');
  v_password text := p->>'password';
  v_days     text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'days',   '[]'::jsonb))), '{}');
  v_nights   text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'nights', '[]'::jsonb))), '{}');
  v_presence_c text := case when p->>'presence_certainty' in ('sur', 'probable', 'incertain') then p->>'presence_certainty' end;
  v_hotel_c    text := case when p->>'hotel_certainty'    in ('sur', 'probable', 'incertain') then p->>'hotel_certainty'    end;
  v_existing public.participants;
begin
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
      outbound      = coalesce(p->'outbound',    '{}'::jsonb),
      return_trip   = coalesce(p->'return_trip', '{}'::jsonb),
      hotel_name    = nullif(trim(p->>'hotel_name'), ''),
      hotel_address = nullif(trim(p->>'hotel_address'), ''),
      hotel_certainty = v_hotel_c,
      room_share    = coalesce((p->>'room_share')::boolean, false),
      notes         = nullif(trim(p->>'notes'), ''),
      updated_at    = now()
    where id = v_existing.id;
    return jsonb_build_object('ok', true, 'created', false);
  else
    insert into public.participants
      (pseudo, password_hash, days, nights, presence_certainty, outbound, return_trip,
       hotel_name, hotel_address, hotel_certainty, room_share, notes)
    values
      (v_pseudo, extensions.crypt(v_password, extensions.gen_salt('bf')), v_days, v_nights, v_presence_c,
       coalesce(p->'outbound',    '{}'::jsonb),
       coalesce(p->'return_trip', '{}'::jsonb),
       nullif(trim(p->>'hotel_name'), ''),
       nullif(trim(p->>'hotel_address'), ''),
       v_hotel_c,
       coalesce((p->>'room_share')::boolean, false),
       nullif(trim(p->>'notes'), ''));
    return jsonb_build_object('ok', true, 'created', true);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Supprimer son inscription
-- ---------------------------------------------------------------------
create or replace function public.delete_participant(p_pseudo text, p_password text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.participants p
  where lower(p.pseudo) = lower(trim(p_pseudo))
    and p.password_hash = extensions.crypt(p_password, p.password_hash);
  return found;
end;
$$;

-- Droits d'exécution
revoke all on function public.list_participants()                from public;
revoke all on function public.get_participant(text, text)        from public;
revoke all on function public.save_participant(jsonb)            from public;
revoke all on function public.delete_participant(text, text)     from public;
grant execute on function public.list_participants()             to anon, authenticated;
grant execute on function public.get_participant(text, text)     to anon, authenticated;
grant execute on function public.save_participant(jsonb)         to anon, authenticated;
grant execute on function public.delete_participant(text, text)  to anon, authenticated;
