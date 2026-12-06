-- Changement de date d'une case pendant l'envoi de son mail.
--
-- Le trigger advent_items_relock remet à zéro le mail d'une case repoussée dans le futur (notified_at,
-- bail, journal) : elle sera annoncée à sa nouvelle date. Mais si l'Edge Function était en train
-- d'envoyer, elle continuait : elle prenait les destinataires suivants, recréait leurs lignes 'sent'
-- dans le journal tout juste vidé, puis advent_notify_release marquait la case notifiée. Résultat :
-- un mail pour une case redevenue secrète, et plus rien à la nouvelle date.
--
-- Désormais la file vérifie, au moment de chaque envoi, que la case est toujours due :
--   - 'sending' (et 'skipped') refusés si la case est fermée, sans mail, ou déjà notifiée ; le verrou
--     FOR SHARE ordonne cette prise et la mise à jour de la date (l'une attend l'autre) ;
--   - 'sent' et 'failed' ne font que mettre à jour la ligne 'sending' : si le trigger l'a effacée,
--     rien n'est recréé et le destinataire sera prévenu à la nouvelle date ;
--   - release ne marque jamais notifiée une case qui n'est pas débloquée.

create function private.advent_notify_due(p_item_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.advent_items i
    where i.id = p_item_id and i.notify and i.notified_at is null and i.unlock_at <= now()
    for share)
$$;
revoke execute on function private.advent_notify_due(uuid) from public, anon, authenticated;

create or replace function public.advent_notify_mark(p_item_id uuid, p_user_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if p_status = 'sending' then
    if not private.advent_notify_due(p_item_id) then
      return false;
    end if;
    insert into public.advent_notifications as n (item_id, user_id, status)
    values (p_item_id, p_user_id, 'sending')
    on conflict (item_id, user_id) do update
      set status = 'sending', attempts = n.attempts + 1, updated_at = now()
      where n.status = 'failed' and n.attempts < 3
    returning true into v_ok;
    return coalesce(v_ok, false);
  elsif p_status in ('sent', 'failed') then
    update public.advent_notifications n set status = p_status, updated_at = now()
    where n.item_id = p_item_id and n.user_id = p_user_id;
    return found;
  elsif p_status = 'skipped' then
    if not private.advent_notify_due(p_item_id) then
      return false;
    end if;
    insert into public.advent_notifications as n (item_id, user_id, status)
    values (p_item_id, p_user_id, p_status)
    on conflict (item_id, user_id) do update set status = p_status, updated_at = now();
    return true;
  end if;
  raise exception 'Statut inconnu : %', p_status using errcode = '22023';
end;
$$;

create or replace function public.advent_notify_release(p_item_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  update public.advent_items i
  set notify_claimed_at = null,
      notified_at = case
        when i.notified_at is not null then i.notified_at
        when i.unlock_at > now() then null
        when exists (select 1 from public.advent_notify_recipients(p_item_id)) then null
        else now() end
  where i.id = p_item_id
  returning i.notified_at is not null
$$;

revoke execute on function public.advent_notify_mark(uuid, uuid, text), public.advent_notify_release(uuid)
  from public, anon, authenticated;
grant execute on function public.advent_notify_mark(uuid, uuid, text), public.advent_notify_release(uuid) to service_role;
