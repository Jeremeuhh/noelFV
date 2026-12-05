-- Calendrier de l'Avent : des cases communes à tout le Noël. L'organisateur crée des cases (date et
-- heure de déblocage, titre facultatif) et y dépose un ou plusieurs médias : vidéos, photos, ou les
-- deux. Chaque participant approuvé ouvre une case une fois sa date passée. Le verrou est côté
-- serveur : avant la date, ni les chemins ni les objets Storage ne sont lisibles, même avec le chemin.
-- Migration additive : le site en ligne (vidéo personnelle, table videos) continue de marcher ; la
-- table videos et videos_count disparaissent dans une migration suivante, au passage au calendrier.

-- 1. Même bucket privé, qui accueille aussi les photos et les affiches des vidéos.
-- Objets : <event_id>/advent/<item_id>/<media_id>.<ext>, affiche : <media_id>-poster.<ext>
update storage.buckets
set allowed_mime_types = array['video/mp4', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
where id = 'videos';

-- 2. Cases, médias, ouvertures ------------------------------------------------------------------
create table public.advent_items (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  unlock_at timestamptz not null,
  title text check (title is null or char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (id, event_id) -- cible de la clé composée de advent_media
);
create index advent_items_event_idx on public.advent_items (event_id, unlock_at);

create table public.advent_media (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  event_id uuid not null,
  position integer not null default 0 check (position >= 0),
  kind text not null check (kind in ('video', 'image')),
  path text not null unique,
  poster_path text unique,
  width integer check (width between 1 and 10000),
  height integer check (height between 1 and 10000),
  size bigint not null check (size between 1 and 52428800),
  mime text not null,
  created_at timestamptz not null default now(),
  foreign key (item_id, event_id) references public.advent_items (id, event_id) on delete cascade,
  constraint advent_media_kind check (
    (kind = 'video' and mime in ('video/mp4', 'video/quicktime') and path ~ '\.(mp4|mov)$')
    or (kind = 'image' and mime in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') and path ~ '\.(jpg|png|webp|gif)$')),
  constraint advent_media_path check (
    path ~ ('^' || event_id::text || '/advent/' || item_id::text || '/' || id::text || '\.[a-z0-9]+$')),
  constraint advent_media_poster check (poster_path is null or (kind = 'video'
    and poster_path ~ ('^' || event_id::text || '/advent/' || item_id::text || '/' || id::text || '-poster\.(jpg|png|webp)$')))
);
create index advent_media_item_idx on public.advent_media (item_id, position);
create index advent_media_event_idx on public.advent_media (event_id);

create table public.advent_openings (
  item_id uuid not null references public.advent_items (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  opened_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index advent_openings_user_id_idx on public.advent_openings (user_id);

alter table public.advent_items enable row level security;
alter table public.advent_media enable row level security;
alter table public.advent_openings enable row level security;

revoke all on public.advent_items, public.advent_media, public.advent_openings from anon, authenticated;
grant select, insert, update, delete on public.advent_items, public.advent_media to authenticated;
grant select on public.advent_openings to authenticated;

-- Cases et médias : l'organisateur seulement, en direct. Les participants passent par advent_calendar,
-- qui ne donne le contenu d'une case qu'une fois sa date passée.
create policy advent_items_admin on public.advent_items
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy advent_media_admin on public.advent_media
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Ouvertures : chacun voit les siennes, l'organisateur toutes (compteurs). Écriture : mark_advent_opened.
create policy advent_openings_select on public.advent_openings
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- 3. Helpers des policies (schéma private, hors API) --------------------------------------------
create function private.is_approved(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.participants p
    where p.event_id = p_event_id and p.user_id = (select auth.uid()) and p.approved
  )
$$;

-- Vrai si l'objet est un média (ou son affiche) d'une case ouverte d'un Noël où l'appelant est approuvé.
create function private.can_read_advent(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.advent_media m
    join public.advent_items i on i.id = m.item_id
    join public.participants p
      on p.event_id = i.event_id and p.user_id = (select auth.uid()) and p.approved
    where (m.path = p_name or m.poster_path = p_name)
      and now() >= i.unlock_at
  )
$$;

revoke execute on function private.is_approved(uuid), private.can_read_advent(text) from public, anon, authenticated;
grant execute on function private.is_approved(uuid), private.can_read_advent(text) to authenticated;

-- Lecture du bucket par un participant approuvé : les cases ouvertes (s'ajoute à videos_objects_select,
-- qui donne déjà tout à l'organisateur).
create policy advent_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and private.can_read_advent(name));

-- 4. RPC -----------------------------------------------------------------------------------------
-- Le calendrier d'un Noël pour l'appelant (participant approuvé ou organisateur). Une case fermée ne
-- livre que sa date : ni titre, ni médias. media : [{id, kind, path, poster_path, width, height, size, mime}]
-- dans l'ordre de position.
create function public.advent_calendar(p_event_id uuid)
returns table (
  id uuid,
  unlock_at timestamptz,
  unlocked boolean,
  title text,
  media jsonb,
  opened_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.id,
    i.unlock_at,
    now() >= i.unlock_at,
    case when now() >= i.unlock_at then i.title end,
    case when now() >= i.unlock_at then coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', m.id, 'kind', m.kind, 'path', m.path, 'poster_path', m.poster_path,
          'width', m.width, 'height', m.height, 'size', m.size, 'mime', m.mime)
        order by m.position, m.created_at)
      from public.advent_media m where m.item_id = i.id), '[]'::jsonb) end,
    o.opened_at
  from public.advent_items i
  left join public.advent_openings o on o.item_id = i.id and o.user_id = (select auth.uid())
  where i.event_id = p_event_id
    and (private.is_approved(p_event_id) or public.is_admin())
  order by i.unlock_at, i.created_at
$$;

-- Enregistre l'ouverture d'une case par l'appelant (une fois ; les suivantes ne changent rien).
-- Refusée tant que la case est fermée ou vide.
create function public.mark_advent_opened(p_item_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_at timestamptz;
begin
  select i.event_id into v_event
  from public.advent_items i
  where i.id = p_item_id and now() >= i.unlock_at
    and exists (select 1 from public.advent_media m where m.item_id = i.id);

  if v_event is null or not private.is_approved(v_event) then
    raise exception 'Case introuvable ou encore fermée.' using errcode = 'P0002';
  end if;

  insert into public.advent_openings (item_id, user_id)
  values (p_item_id, (select auth.uid()))
  on conflict (item_id, user_id) do nothing;

  select o.opened_at into v_at
  from public.advent_openings o
  where o.item_id = p_item_id and o.user_id = (select auth.uid());
  return v_at;
end;
$$;

-- Nouvel ordre des médias d'une case (organisateur) : p_ids donne tous les médias, dans l'ordre.
create function public.admin_reorder_media(p_item_id uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé à l''admin.' using errcode = '42501';
  end if;
  if (select count(*) from public.advent_media m where m.item_id = p_item_id) <> coalesce(cardinality(p_ids), 0)
     or exists (select 1 from unnest(p_ids) as x(id)
                where not exists (select 1 from public.advent_media m where m.id = x.id and m.item_id = p_item_id))
     or (select count(distinct x) from unnest(p_ids) as x) <> cardinality(p_ids) then
    raise exception 'La liste ne correspond pas aux médias de la case.' using errcode = '22023';
  end if;
  update public.advent_media m
  set position = x.ord - 1
  from unnest(p_ids) with ordinality as x(id, ord)
  where m.id = x.id;
end;
$$;

-- Suivi pour l'organisateur : + items_count (cases avec au moins un média). videos_count reste
-- jusqu'à la migration suivante.
drop function public.draw_progress(uuid);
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
  items_count integer,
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
    (select count(*)::int from public.advent_items i where i.event_id = e.id
      and exists (select 1 from public.advent_media m where m.item_id = i.id)),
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

revoke execute on function
  public.advent_calendar(uuid),
  public.mark_advent_opened(uuid),
  public.admin_reorder_media(uuid, uuid[]),
  public.draw_progress(uuid)
  from public, anon, authenticated;

grant execute on function
  public.advent_calendar(uuid),
  public.mark_advent_opened(uuid),
  public.admin_reorder_media(uuid, uuid[]),
  public.draw_progress(uuid)
  to authenticated;
