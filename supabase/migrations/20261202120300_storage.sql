-- Bucket privé des vidéos : 50 Mo, mp4 et quicktime. Chemin d'un objet : <event_id>/<user_id>.mp4
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4', 'video/quicktime'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Vrai si l'objet est la vidéo de l'appelant pour un événement tiré et révélé.
create function public.can_read_video(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    where e.id::text = split_part(p_name, '/', 1)
      and p_name = e.id::text || '/' || (select auth.uid())::text || '.mp4'
      and e.status = 'drawn'
      and (e.reveal_at is null or now() >= e.reveal_at)
  )
$$;

revoke execute on function public.can_read_video(text) from public, anon, authenticated;
grant execute on function public.can_read_video(text) to authenticated;

-- Lecture : l'admin voit tout le bucket (upsert, aperçu) ; chacun sa vidéo une fois révélée.
create policy videos_objects_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'videos'
    and ((select public.is_admin()) or public.can_read_video(name))
  );

-- Dépôt, remplacement et suppression : admin seulement.
create policy videos_objects_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (select public.is_admin()));

create policy videos_objects_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'videos' and (select public.is_admin()))
  with check (bucket_id = 'videos' and (select public.is_admin()));

create policy videos_objects_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'videos' and (select public.is_admin()));
