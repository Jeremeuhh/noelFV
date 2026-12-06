-- Un petit mot par case du calendrier, et un mail « Une nouvelle surprise t'attend » à chaque
-- déblocage (Edge Function notify-advent, appelée par pg_cron : migration suivante).
--
-- Le message est secret jusqu'au déblocage, comme le titre et les médias : advent_calendar ne le
-- livre qu'une fois la date passée. Une case qui n'a qu'un message s'ouvre (une lettre, sans galerie).
--
-- Mail : une case est due quand elle est débloquée, a un contenu (message ou média), garde
-- « Prévenir par mail » (notify) et n'a pas encore été notifiée. L'envoi se fait destinataire par
-- destinataire (advent_notifications) : une relance ne renvoie jamais un mail déjà parti.

-- 1. Cases : message, interrupteur, suivi de l'envoi -----------------------------------------------
alter table public.advent_items
  add column message text check (message is null or char_length(message) between 1 and 1000),
  add column notify boolean not null default true,
  add column notified_at timestamptz,
  -- bail d'un envoi en cours (une exécution à la fois par case ; repris après 10 minutes)
  add column notify_claimed_at timestamptz;

-- Pas d'envoi rétroactif : les cases déjà débloquées au déploiement comptent comme prévenues.
update public.advent_items set notified_at = now() where unlock_at <= now();

create index advent_items_notify_idx on public.advent_items (unlock_at)
  where notify and notified_at is null;

-- 2. Profil : un participant peut refuser ces mails -------------------------------------------------
alter table public.profiles add column advent_mail boolean not null default true;
grant update (advent_mail) on public.profiles to authenticated;

-- 3. Journal des envois, par case et par destinataire ------------------------------------------------
-- sending : envoi commencé (s'il n'a jamais été confirmé, on ne le refait pas : au plus un mail) ;
-- sent ; failed : erreur SMTP, retentée jusqu'à 3 fois ; skipped : adresse non joignable.
create table public.advent_notifications (
  item_id uuid not null references public.advent_items (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 1 check (attempts between 1 and 3),
  updated_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index advent_notifications_user_idx on public.advent_notifications (user_id);
alter table public.advent_notifications enable row level security;
-- Aucune policy : seule l'Edge Function (service_role) y touche.
revoke all on public.advent_notifications from anon, authenticated;
grant all on public.advent_notifications to service_role;

-- 4. Une case qui change de date pour l'avenir sera annoncée de nouveau à sa nouvelle date. ---------
create function private.advent_items_relock()
returns trigger
language plpgsql
security definer -- l'organisateur n'a aucun droit sur advent_notifications
set search_path = ''
as $$
begin
  if new.unlock_at is distinct from old.unlock_at and new.unlock_at > now() then
    new.notified_at := null;
    new.notify_claimed_at := null;
    delete from public.advent_notifications n where n.item_id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function private.advent_items_relock() from public, anon, authenticated;

create trigger advent_items_relock
  before update of unlock_at on public.advent_items
  for each row execute function private.advent_items_relock();

-- 5. Calendrier : + message, livré seulement une fois la case débloquée --------------------------------
drop function public.advent_calendar(uuid);
create function public.advent_calendar(p_event_id uuid)
returns table (
  id uuid,
  unlock_at timestamptz,
  unlocked boolean,
  title text,
  message text,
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
    case when now() >= i.unlock_at then i.message end,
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

-- Ouverture : une case avec un message mais sans média s'ouvre aussi.
create or replace function public.mark_advent_opened(p_item_id uuid)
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
    and (i.message is not null or exists (select 1 from public.advent_media m where m.item_id = i.id));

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

-- 6. File d'envoi (Edge Function notify-advent, clé service seulement) --------------------------------

-- Prend jusqu'à 5 cases dues et pose leur bail. Une case dont un média vient d'arriver (moins de
-- 10 minutes) attend : l'organisateur est peut-être encore en train de la remplir.
-- p_event_id : limite à un Noël (tests) ; null en production.
create function public.advent_notify_claim(p_event_id uuid default null)
returns table (id uuid, event_id uuid, event_title text, unlock_at timestamptz, title text, message text)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select i.id
    from public.advent_items i
    where i.notify and i.notified_at is null and i.unlock_at <= now()
      and (p_event_id is null or i.event_id = p_event_id)
      and (i.notify_claimed_at is null or i.notify_claimed_at < now() - interval '10 minutes')
      and (i.message is not null or exists (select 1 from public.advent_media m where m.item_id = i.id))
      and not exists (select 1 from public.advent_media m
                      where m.item_id = i.id and m.created_at > now() - interval '10 minutes')
    order by i.unlock_at
    limit 5
    for update of i skip locked
  )
  update public.advent_items i
  set notify_claimed_at = now()
  from due, public.events e
  where i.id = due.id and e.id = i.event_id
  returning i.id, i.event_id, e.title, i.unlock_at, i.title, i.message
$$;

-- Qui reste à prévenir pour une case : participants validés qui acceptent ces mails, sans envoi
-- commencé ni réussi, et moins de 3 échecs.
create function public.advent_notify_recipients(p_item_id uuid)
returns table (user_id uuid, display_name text, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, pr.display_name, pr.email
  from public.advent_items i
  join public.participants p on p.event_id = i.event_id and p.approved
  join public.profiles pr on pr.id = p.user_id
  where i.id = p_item_id
    and pr.advent_mail
    and coalesce(pr.email, '') <> ''
    and not exists (select 1 from public.advent_notifications n
                    where n.item_id = i.id and n.user_id = pr.id
                      and (n.status <> 'failed' or n.attempts >= 3))
  order by p.created_at
$$;

-- Note un envoi. 'sending' renvoie vrai seulement si cet appel prend la main (première tentative,
-- ou nouvel essai après un échec) : à faux, ne pas envoyer.
create function public.advent_notify_mark(p_item_id uuid, p_user_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if p_status = 'sending' then
    insert into public.advent_notifications as n (item_id, user_id, status)
    values (p_item_id, p_user_id, 'sending')
    on conflict (item_id, user_id) do update
      set status = 'sending', attempts = n.attempts + 1, updated_at = now()
      where n.status = 'failed' and n.attempts < 3
    returning true into v_ok;
    return coalesce(v_ok, false);
  elsif p_status in ('sent', 'failed', 'skipped') then
    insert into public.advent_notifications as n (item_id, user_id, status)
    values (p_item_id, p_user_id, p_status)
    on conflict (item_id, user_id) do update set status = p_status, updated_at = now();
    return true;
  end if;
  raise exception 'Statut inconnu : %', p_status using errcode = '22023';
end;
$$;

-- Fin de passage sur une case : notifiée s'il ne reste personne à prévenir, sinon rendue à la file
-- (la prochaine exécution reprend où celle-ci s'est arrêtée). Renvoie vrai si la case est notifiée.
create function public.advent_notify_release(p_item_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  update public.advent_items i
  set notify_claimed_at = null,
      notified_at = case when exists (select 1 from public.advent_notify_recipients(p_item_id)) then null else now() end
  where i.id = p_item_id
  returning i.notified_at is not null
$$;

revoke execute on function
  public.advent_calendar(uuid),
  public.mark_advent_opened(uuid),
  public.advent_notify_claim(uuid),
  public.advent_notify_recipients(uuid),
  public.advent_notify_mark(uuid, uuid, text),
  public.advent_notify_release(uuid)
  from public, anon, authenticated;

grant execute on function public.advent_calendar(uuid), public.mark_advent_opened(uuid) to authenticated;
grant execute on function
  public.advent_notify_claim(uuid),
  public.advent_notify_recipients(uuid),
  public.advent_notify_mark(uuid, uuid, text),
  public.advent_notify_release(uuid)
  to service_role;
