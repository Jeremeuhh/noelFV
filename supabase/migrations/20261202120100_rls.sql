-- Droits et RLS. Principe : anon n'a accès à rien ; authenticated voit ses propres lignes ;
-- l'admin (profiles.is_admin) gère events, participants, exclusions et videos.
-- assignments n'a AUCUNE policy ni aucun droit pour anon/authenticated, admin compris :
-- lecture par my_assignment(), écriture par admin_save_draw() (migration rpc).

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  )
$$;

-- Vrai si l'événement est tiré et que sa date d'ouverture éventuelle est passée.
create function public.event_revealed(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    where e.id = p_event_id
      and e.status = 'drawn'
      and (e.reveal_at is null or now() >= e.reveal_at)
  )
$$;

-- Droits explicites (on ne compte pas sur les privilèges par défaut du projet).
revoke all on public.profiles, public.events, public.participants,
  public.exclusions, public.assignments, public.videos
  from anon, authenticated;
grant all on public.profiles, public.events, public.participants,
  public.exclusions, public.assignments, public.videos
  to service_role;

grant select on public.profiles to authenticated;
-- Seul le prénom est modifiable : ni is_admin ni email (synchronisé depuis auth.users).
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.events, public.participants,
  public.exclusions, public.videos
  to authenticated;

revoke execute on function public.is_admin(), public.event_revealed(uuid),
  public.invite_code_digest(text), public.handle_new_user(),
  public.handle_user_email_change()
  from public, anon, authenticated;
grant execute on function public.is_admin(), public.event_revealed(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.participants enable row level security;
alter table public.exclusions enable row level security;
alter table public.assignments enable row level security;
alter table public.videos enable row level security;

-- profiles
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

-- events : l'admin gère, un participant (même en attente d'approbation) lit son événement.
create policy events_select on public.events
  for select to authenticated
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.participants p
      where p.event_id = events.id and p.user_id = (select auth.uid())
    )
  );

create policy events_admin_insert on public.events
  for insert to authenticated
  with check ((select public.is_admin()));

create policy events_admin_update on public.events
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy events_admin_delete on public.events
  for delete to authenticated
  using ((select public.is_admin()));

-- participants : chacun lit et modifie sa ligne (ses envies), l'admin tout.
create policy participants_select on public.participants
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy participants_update on public.participants
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy participants_admin_insert on public.participants
  for insert to authenticated
  with check ((select public.is_admin()));

create policy participants_admin_delete on public.participants
  for delete to authenticated
  using ((select public.is_admin()));

-- Un participant ne change ni son foyer ni son approbation (la RLS ne voit pas l'ancienne valeur).
create function public.participants_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if new.approved is distinct from old.approved
      or new.household is distinct from old.household
      or new.event_id is distinct from old.event_id
      or new.user_id is distinct from old.user_id then
      raise exception 'Seul l''admin peut modifier le foyer ou l''approbation.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.participants_guard() from public, anon, authenticated;

create trigger participants_guard
  before update on public.participants
  for each row execute function public.participants_guard();

-- exclusions : admin seulement.
create policy exclusions_admin_all on public.exclusions
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- videos : l'admin gère ; chacun voit la ligne de sa vidéo une fois l'événement tiré et révélé.
create policy videos_select on public.videos
  for select to authenticated
  using (
    (select public.is_admin())
    or (user_id = (select auth.uid()) and public.event_revealed(event_id))
  );

create policy videos_admin_insert on public.videos
  for insert to authenticated
  with check ((select public.is_admin()));

create policy videos_admin_update on public.videos
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy videos_admin_delete on public.videos
  for delete to authenticated
  using ((select public.is_admin()));
