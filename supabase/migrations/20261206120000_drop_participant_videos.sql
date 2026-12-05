-- Fin de la vidéo par participant : les vidéos et photos passent toutes par le calendrier de
-- l'Avent (advent_items, advent_media). À appliquer avec le front du calendrier, pas avant : l'ancien
-- front lit encore la table videos.
--
-- Les fichiers <event>/<user>.mp4 éventuels ne se suppriment pas en SQL (Storage l'interdit) : ils
-- restent lisibles par l'organisateur seul, qui peut les retirer du bucket.

-- 1. Storage : lecture du bucket par l'organisateur (tout) ; les participants passent par
-- advent_objects_select (case débloquée, participant approuvé).
drop policy videos_objects_select on storage.objects;
create policy videos_objects_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and (select public.is_admin()));
drop function private.can_read_video(text);

-- 2. La table et son compteur.
drop table public.videos;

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
  -- cases du calendrier avec au moins un média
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

revoke execute on function public.draw_progress(uuid) from public, anon, authenticated;
grant execute on function public.draw_progress(uuid) to authenticated;
