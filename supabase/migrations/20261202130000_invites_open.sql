-- Inscriptions ouvertes ou closes, indépendamment du tirage : un retardataire peut encore
-- s'inscrire par le lien après le tirage (l'admin l'insère ensuite avec admin_add_latecomer).
-- Le statut 'locked' reste accepté et ferme toujours les inscriptions.
alter table public.events add column invites_open boolean not null default true;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 60);
  v_code text := new.raw_user_meta_data ->> 'invite_code';
begin
  if v_name = '' then
    v_name := left(split_part(coalesce(new.email, 'invité'), '@', 1), 60);
  end if;

  insert into public.profiles (id, display_name, email)
  values (new.id, v_name, new.email);

  if coalesce(trim(v_code), '') <> '' then
    insert into public.participants (event_id, user_id)
    select e.id, new.id
    from public.events e
    where e.invite_code_hash = public.invite_code_digest(v_code)
      and e.invites_open and e.status in ('open', 'drawn')
    on conflict do nothing;
  end if;

  return new;
end;
$$;

create or replace function public.join_event(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event uuid;
begin
  if v_uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;

  select e.id into v_event
  from public.events e
  where e.invite_code_hash = public.invite_code_digest(p_code)
    and e.invites_open and e.status in ('open', 'drawn');

  if v_event is null then
    raise exception 'Code d''invitation invalide ou inscriptions closes.' using errcode = '22023';
  end if;

  insert into public.participants (event_id, user_id)
  values (v_event, v_uid)
  on conflict do nothing;

  return v_event;
end;
$$;

create or replace function public.invite_preview(p_code text)
returns table (event_title text, event_date date, event_place text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.title, e.event_date, e.place
  from public.events e
  where e.invite_code_hash = public.invite_code_digest(p_code)
    and e.invites_open and e.status in ('open', 'drawn')
$$;
