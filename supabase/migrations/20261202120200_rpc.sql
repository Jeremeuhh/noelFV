-- RPC. Toutes en security definer avec search_path vide ; aucune ne renvoie de paire
-- donneur -> destinataire, sauf my_assignment() qui ne renvoie que celle de l'appelant.

-- Rejoindre un événement avec le code du lien public, pour un compte déjà créé
-- (à l'inscription, le trigger handle_new_user le fait déjà si le code est dans les métadonnées).
create function public.join_event(p_code text)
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
    and e.status = 'open';

  if v_event is null then
    raise exception 'Code d''invitation invalide ou inscriptions closes.' using errcode = '22023';
  end if;

  insert into public.participants (event_id, user_id)
  values (v_event, v_uid)
  on conflict do nothing;

  return v_event;
end;
$$;

-- Aperçu d'une invitation avant inscription (anon) : titre, date et lieu si le code est
-- valide et les inscriptions ouvertes, rien sinon. Les codes font 16 caractères aléatoires.
create function public.invite_preview(p_code text)
returns table (event_title text, event_date date, event_place text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.title, e.event_date, e.place
  from public.events e
  where e.invite_code_hash = public.invite_code_digest(p_code)
    and e.status = 'open'
$$;

-- L'admin choisit le code (généré côté navigateur) ; seule son empreinte est stockée.
create function public.admin_set_invite_code(p_event_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''admin.' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_code, ''))) < 12 then
    raise exception 'Code d''invitation trop court (12 caractères minimum).' using errcode = '22023';
  end if;

  update public.events
  set invite_code_hash = public.invite_code_digest(p_code)
  where id = p_event_id;

  if not found then
    raise exception 'Événement introuvable.' using errcode = 'P0002';
  end if;
end;
$$;

-- Destinataire de l'appelant pour la version courante, une fois l'événement tiré et révélé.
create function public.my_assignment(p_event_id uuid)
returns table (receiver_name text, receiver_wishes text, opened_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.display_name, pa.wishes, a.opened_at
  from public.events e
  join public.assignments a on a.event_id = e.id and a.version = e.draw_version
  join public.profiles pr on pr.id = a.receiver_id
  left join public.participants pa on pa.event_id = a.event_id and pa.user_id = a.receiver_id
  where e.id = p_event_id
    and a.giver_id = (select auth.uid())
    and e.status = 'drawn'
    and (e.reveal_at is null or now() >= e.reveal_at)
$$;

-- Note la première ouverture du cadeau ; renvoie sa date (inchangée aux appels suivants).
create function public.mark_opened(p_event_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opened timestamptz;
begin
  update public.assignments a
  set opened_at = coalesce(a.opened_at, now())
  from public.events e
  where e.id = p_event_id
    and a.event_id = e.id
    and a.version = e.draw_version
    and a.giver_id = (select auth.uid())
    and e.status = 'drawn'
    and (e.reveal_at is null or now() >= e.reveal_at)
  returning a.opened_at into v_opened;

  if v_opened is null then
    raise exception 'Aucun cadeau à ouvrir pour cet événement.' using errcode = 'P0002';
  end if;
  return v_opened;
end;
$$;

-- Suivi pour l'admin : compteurs et listes d'identifiants, jamais de paire.
create function public.draw_progress(p_event_id uuid)
returns table (
  event_status text,
  current_version integer,
  participants_count integer,
  approved_count integer,
  households_count integer,
  exclusions_count integer,
  assigned_count integer,
  opened_count integer,
  videos_count integer,
  -- participants approuvés sans destinataire dans la version courante (retardataires)
  unassigned_user_ids uuid[],
  -- participants qui ont déjà ouvert leur cadeau
  opened_user_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''admin.' using errcode = '42501';
  end if;

  return query
  select
    e.status,
    e.draw_version,
    (select count(*)::int from public.participants p where p.event_id = e.id),
    (select count(*)::int from public.participants p where p.event_id = e.id and p.approved),
    (select count(distinct lower(trim(p.household)))::int from public.participants p
      where p.event_id = e.id and p.approved and coalesce(trim(p.household), '') <> ''),
    (select count(*)::int from public.exclusions x where x.event_id = e.id),
    (select count(*)::int from public.assignments a
      where a.event_id = e.id and a.version = e.draw_version),
    (select count(*)::int from public.assignments a
      where a.event_id = e.id and a.version = e.draw_version and a.opened_at is not null),
    (select count(*)::int from public.videos v where v.event_id = e.id),
    coalesce((select array_agg(p.user_id order by p.created_at) from public.participants p
      where p.event_id = e.id and p.approved
        and not exists (select 1 from public.assignments a
          where a.event_id = e.id and a.version = e.draw_version and a.giver_id = p.user_id)),
      '{}'),
    coalesce((select array_agg(a.giver_id order by a.opened_at) from public.assignments a
      where a.event_id = e.id and a.version = e.draw_version and a.opened_at is not null),
      '{}')
  from public.events e
  where e.id = p_event_id;
end;
$$;

-- Vrai si giver peut offrir à receiver : pas lui-même, pas le même foyer, pas d'exclusion.
-- Mêmes règles que l'appli (foyer comparé sans casse ni espaces).
create function public.can_give(p_event_id uuid, p_giver uuid, p_receiver uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_giver <> p_receiver
    and not exists (
      select 1
      from public.participants g
      join public.participants r on r.event_id = g.event_id and r.user_id = p_receiver
      where g.event_id = p_event_id and g.user_id = p_giver
        and coalesce(trim(g.household), '') <> ''
        and lower(trim(g.household)) = lower(trim(r.household))
    )
    and not exists (
      select 1 from public.exclusions x
      where x.event_id = p_event_id and x.giver_id = p_giver and x.receiver_id = p_receiver
    )
$$;

-- Enregistre un tirage calculé dans le navigateur de l'admin (src/draw.js).
-- p_pairs = [{"giver_id": uuid, "receiver_id": uuid}, ...]
-- Vérifie : une paire par participant approuvé (donne une fois, reçoit une fois), au moins 3,
-- personne ne se tire, foyers et exclusions respectés. Crée une nouvelle version
-- (opened_at à null), passe l'événement en 'drawn' et renvoie le numéro de version.
create function public.admin_save_draw(p_event_id uuid, p_pairs jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_givers uuid[];
  v_receivers uuid[];
  v_expected integer;
  v_version integer;
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''admin.' using errcode = '42501';
  end if;

  perform 1 from public.events where id = p_event_id for update;
  if not found then
    raise exception 'Événement introuvable.' using errcode = 'P0002';
  end if;

  if jsonb_typeof(p_pairs) is distinct from 'array' then
    raise exception 'Tirage invalide : un tableau de paires est attendu.' using errcode = '22023';
  end if;

  select
    coalesce(array_agg((x ->> 'giver_id')::uuid order by i), '{}'),
    coalesce(array_agg((x ->> 'receiver_id')::uuid order by i), '{}')
  into v_givers, v_receivers
  from jsonb_array_elements(p_pairs) with ordinality as t (x, i);

  select count(*) into v_expected
  from public.participants
  where event_id = p_event_id and approved;

  if v_expected < 3 then
    raise exception 'Il faut au moins 3 participants approuvés.' using errcode = '22023';
  end if;
  if array_position(v_givers, null) is not null or array_position(v_receivers, null) is not null then
    raise exception 'Tirage invalide : paire incomplète.' using errcode = '22023';
  end if;
  if cardinality(v_givers) <> v_expected then
    raise exception 'Tirage invalide : il faut exactement une paire par participant approuvé.'
      using errcode = '22023';
  end if;
  if (select count(distinct g) from unnest(v_givers) g
      join public.participants p on p.event_id = p_event_id and p.user_id = g and p.approved)
     <> v_expected then
    raise exception 'Tirage invalide : chaque participant approuvé doit offrir une fois.'
      using errcode = '22023';
  end if;
  if (select count(distinct r) from unnest(v_receivers) r
      join public.participants p on p.event_id = p_event_id and p.user_id = r and p.approved)
     <> v_expected then
    raise exception 'Tirage invalide : chaque participant approuvé doit recevoir une fois.'
      using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_givers, v_receivers) t (g, r) where g = r) then
    raise exception 'Tirage invalide : quelqu''un se tire lui-même.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_givers, v_receivers) t (g, r)
             where not public.can_give(p_event_id, g, r)) then
    raise exception 'Tirage invalide : un foyer ou une exclusion n''est pas respecté.'
      using errcode = '22023';
  end if;

  update public.events
  set draw_version = draw_version + 1, status = 'drawn'
  where id = p_event_id
  returning draw_version into v_version;

  insert into public.assignments (event_id, version, giver_id, receiver_id)
  select p_event_id, v_version, g, r
  from unnest(v_givers, v_receivers) as t (g, r);

  return v_version;
end;
$$;

-- Ajoute un retardataire approuvé au tirage courant en ne touchant qu'un seul arc :
-- un arc A -> B devient A -> N et N -> B, choisi au hasard parmi ceux que les foyers et
-- exclusions autorisent, en évitant si possible les donneurs qui ont déjà ouvert leur cadeau
-- (A changera de destinataire). Ne renvoie aucune paire.
create function public.admin_add_latecomer(p_event_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
  v_giver uuid;
  v_receiver uuid;
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''admin.' using errcode = '42501';
  end if;

  select e.draw_version into v_version
  from public.events e
  where e.id = p_event_id and e.status = 'drawn'
  for update;
  if v_version is null then
    raise exception 'Le tirage n''a pas encore été fait.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.participants p
                 where p.event_id = p_event_id and p.user_id = p_user_id and p.approved) then
    raise exception 'Le retardataire doit être un participant approuvé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignments a
             where a.event_id = p_event_id and a.version = v_version
               and (a.giver_id = p_user_id or a.receiver_id = p_user_id)) then
    raise exception 'Ce participant fait déjà partie du tirage.' using errcode = '22023';
  end if;

  select a.giver_id, a.receiver_id into v_giver, v_receiver
  from public.assignments a
  where a.event_id = p_event_id and a.version = v_version
    and public.can_give(p_event_id, a.giver_id, p_user_id)
    and public.can_give(p_event_id, p_user_id, a.receiver_id)
  order by (a.opened_at is not null), random()
  limit 1
  for update;

  if v_giver is null then
    raise exception 'Impossible d''insérer ce participant : foyers ou exclusions trop restrictifs. Relance le tirage.'
      using errcode = '22023';
  end if;

  update public.assignments
  set receiver_id = p_user_id, opened_at = null
  where event_id = p_event_id and version = v_version and giver_id = v_giver;

  insert into public.assignments (event_id, version, giver_id, receiver_id)
  values (p_event_id, v_version, p_user_id, v_receiver);
end;
$$;

revoke execute on function
  public.join_event(text),
  public.invite_preview(text),
  public.admin_set_invite_code(uuid, text),
  public.my_assignment(uuid),
  public.mark_opened(uuid),
  public.draw_progress(uuid),
  public.can_give(uuid, uuid, uuid),
  public.admin_save_draw(uuid, jsonb),
  public.admin_add_latecomer(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.join_event(text),
  public.invite_preview(text),
  public.admin_set_invite_code(uuid, text),
  public.my_assignment(uuid),
  public.mark_opened(uuid),
  public.draw_progress(uuid),
  public.admin_save_draw(uuid, jsonb),
  public.admin_add_latecomer(uuid, uuid)
  to authenticated;

-- Seule RPC ouverte à anon : l'aperçu d'invitation, pour la page d'inscription.
grant execute on function public.invite_preview(text) to anon;
