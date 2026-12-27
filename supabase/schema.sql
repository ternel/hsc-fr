-- =====================================================================
--  HSC 30 – Qui vient ? — schéma Supabase
--  À coller dans Supabase > SQL Editor > New query, puis "Run".
--  Le script peut être relancé sans risque (idempotent).
-- =====================================================================

create table if not exists public.participants (
  id            uuid primary key default gen_random_uuid(),
  pseudo        text not null,
  email         text not null,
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

create unique index if not exists participants_pseudo_key
  on public.participants (lower(pseudo));

-- La table n'est JAMAIS accessible directement depuis le navigateur :
-- RLS activé et aucune policy => tout passe par les fonctions ci-dessous.
-- Ainsi les emails ne sont jamais exposés publiquement.
alter table public.participants enable row level security;
revoke all on public.participants from anon, authenticated;

-- ---------------------------------------------------------------------
-- Liste publique (sans les emails) pour la page récapitulative
-- ---------------------------------------------------------------------
create or replace function public.list_participants()
returns table (
  pseudo text, days text[], nights text[], outbound jsonb, return_trip jsonb,
  hotel_name text, hotel_address text, room_share boolean, notes text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select p.pseudo, p.days, p.nights, p.outbound, p.return_trip,
         p.hotel_name, p.hotel_address, p.room_share, p.notes, p.updated_at
  from public.participants p
  order by lower(p.pseudo);
$$;

-- ---------------------------------------------------------------------
-- Récupérer sa propre inscription (pseudo + email doivent correspondre)
-- ---------------------------------------------------------------------
create or replace function public.get_participant(p_pseudo text, p_email text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(p) - 'id'
  from public.participants p
  where lower(p.pseudo) = lower(trim(p_pseudo))
    and lower(p.email)  = lower(trim(p_email));
$$;

-- ---------------------------------------------------------------------
-- Créer / mettre à jour son inscription
-- Un pseudo déjà pris ne peut être modifié qu'avec le même email.
-- ---------------------------------------------------------------------
create or replace function public.save_participant(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pseudo text := trim(p->>'pseudo');
  v_email  text := lower(trim(p->>'email'));
  v_days   text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'days',   '[]'::jsonb))), '{}');
  v_nights text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'nights', '[]'::jsonb))), '{}');
  v_existing public.participants;
begin
  if v_pseudo is null or length(v_pseudo) < 2 or length(v_pseudo) > 64 then
    raise exception 'Pseudo invalide (2 à 64 caractères).';
  end if;
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse email invalide.';
  end if;
  if length(p::text) > 20000 then
    raise exception 'Données trop volumineuses.';
  end if;

  select * into v_existing from public.participants where lower(pseudo) = lower(v_pseudo);

  if found then
    if lower(v_existing.email) <> v_email then
      raise exception 'Ce pseudo est déjà inscrit avec un autre email.';
    end if;
    update public.participants set
      pseudo        = v_pseudo,
      days          = v_days,
      nights        = v_nights,
      outbound      = coalesce(p->'outbound',    '{}'::jsonb),
      return_trip   = coalesce(p->'return_trip', '{}'::jsonb),
      hotel_name    = nullif(trim(p->>'hotel_name'), ''),
      hotel_address = nullif(trim(p->>'hotel_address'), ''),
      room_share    = coalesce((p->>'room_share')::boolean, false),
      notes         = nullif(trim(p->>'notes'), ''),
      updated_at    = now()
    where id = v_existing.id;
    return jsonb_build_object('ok', true, 'created', false);
  else
    insert into public.participants
      (pseudo, email, days, nights, outbound, return_trip,
       hotel_name, hotel_address, room_share, notes)
    values
      (v_pseudo, v_email, v_days, v_nights,
       coalesce(p->'outbound',    '{}'::jsonb),
       coalesce(p->'return_trip', '{}'::jsonb),
       nullif(trim(p->>'hotel_name'), ''),
       nullif(trim(p->>'hotel_address'), ''),
       coalesce((p->>'room_share')::boolean, false),
       nullif(trim(p->>'notes'), ''));
    return jsonb_build_object('ok', true, 'created', true);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Supprimer son inscription
-- ---------------------------------------------------------------------
create or replace function public.delete_participant(p_pseudo text, p_email text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.participants
  where lower(pseudo) = lower(trim(p_pseudo))
    and lower(email)  = lower(trim(p_email));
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
