-- Planification du mail « Une nouvelle surprise t'attend » : toutes les 5 minutes, pg_cron appelle
-- l'Edge Function notify-advent par pg_net, avec un secret partagé. L'appel ne part que si une case
-- est peut-être due : le reste du temps, rien ne sort de la base.
--
-- L'URL et le secret sont dans Vault, jamais dans le dépôt (node scripts/notify-advent-setup.mjs les
-- pose, avec le secret de la fonction). Sans eux, l'appel échoue et pg_cron le note dans
-- cron.job_run_details ; aucun mail ne part.
--
-- Suivi : select * from cron.job_run_details order by start_time desc limit 10;
--         select id, status_code, content from net._http_response order by created desc limit 10;
-- Arrêt : select cron.unschedule('notify-advent');
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule('notify-advent', '*/5 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'notify_advent_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notify-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_advent_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000)
  where exists (
    select 1 from public.advent_items i
    where i.notify and i.notified_at is null and i.unlock_at <= now()
      and (i.message is not null or exists (select 1 from public.advent_media m where m.item_id = i.id)))
$job$);
