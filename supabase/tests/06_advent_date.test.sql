-- Changement de date d'une case et mail « nouvelle surprise », en SQL pur, sans pgTAP.
-- Lancement : npx supabase db query --remote -f supabase/tests/06_advent_date.test.sql
-- Tout se passe dans une transaction annulée à la fin : aucune donnée ne reste.
-- now() est figé pendant la transaction : les dates sont posées par rapport à lui. La file n'est
-- jamais interrogée sans p_event_id : elle ne touche qu'au Noël de test.
begin;

-- Helpers (schéma pg_temp, disparaissent avec la transaction) ------------------------
create temp table test_results (n serial primary key, ok boolean not null, test text not null);
grant select, insert on pg_temp.test_results to public;
grant usage on sequence pg_temp.test_results_n_seq to public;

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

-- Rôle de départ (postgres en général), pour revenir aux droits du propriétaire.
select set_config('tests.owner_role', current_user, true);
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', current_setting('tests.owner_role'), true);
end $$;

create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function pg_temp.check(p_ok boolean, p_test text) returns void language sql as $$
  insert into pg_temp.test_results (ok, test) values (coalesce(p_ok, false), p_test)
$$;

-- Nombre de lignes visibles, ou -1 si l'accès est refusé (42501).
create function pg_temp.n(p_sql text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute 'select count(*) from (' || p_sql || ') s' into v;
  return v;
exception when insufficient_privilege then
  return -1;
end $$;

create function pg_temp.throws(p_sql text, p_state text, p_test text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.check(false, p_test || ' [aucune erreur]');
exception when others then
  perform pg_temp.check(sqlstate = p_state,
    p_test || case when sqlstate = p_state then '' else ' [' || sqlstate || ' ' || sqlerrm || ']' end);
end $$;

create function pg_temp.lives(p_sql text, p_test text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.check(true, p_test);
exception when others then
  perform pg_temp.check(false, p_test || ' [' || sqlstate || ' ' || sqlerrm || ']');
end $$;

grant execute on function pg_temp.login(uuid), pg_temp.as_anon(), pg_temp.as_owner(), pg_temp.check(boolean, text),
  pg_temp.n(text), pg_temp.throws(text, text, text), pg_temp.lives(text, text) to public;

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

-- Données ------------------------------------------------------------------------------
-- Alice : organisatrice. Bruno et Emma : approuvés.
-- 1 fermée, avancée ; 2 fermée, reculée ; 3 débloquée et déjà annoncée ; 4 débloquée, envoi en
-- cours quand la date change ; 5 débloquée sans mail.
insert into public.events (id, title, budget) values ('00000000-0000-4000-a000-0000000000e1', 'Noël test', 30);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno"}'),
  ('00000000-0000-4000-a000-00000000000e', 'emma@example.test', '{"display_name":"Emma"}');
update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
insert into public.participants (event_id, user_id, approved, created_at) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b', true, now() - interval '2 minutes'),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000e', true, now() - interval '1 minute');
insert into public.advent_items (id, event_id, unlock_at, message, notify, notified_at) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', now() + interval '1 day', 'Avancée', true, null),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-0000000000e1', now() + interval '1 day', 'Reculée', true, null),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 day', 'Déjà annoncée', true, now() - interval '1 day'),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 hour', 'En cours d''envoi', true, null),
  ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-a000-0000000000e1', now() - interval '2 hours', 'Sans mail', false, null);
insert into public.advent_notifications (item_id, user_id, status) values
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-00000000000b', 'sent'),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-00000000000e', 'sent');

-- Cases dues du Noël de test (prend leur bail, comme l'Edge Function).
create function pg_temp.claim() returns uuid[] language sql as $$
  select coalesce(array_agg(id order by unlock_at), '{}') from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')
$$;
create function pg_temp.item(p_n int) returns public.advent_items language sql as $$
  select * from public.advent_items where id = ('00000000-0000-4000-b000-00000000000' || p_n)::uuid
$$;
grant execute on function pg_temp.claim(), pg_temp.item(int) to public;

-- Case fermée : avancée ou reculée, le mail part à la nouvelle date, une seule fois ------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '2 hours' where id = '00000000-0000-4000-b000-000000000001'$$, 'Alice (admin) : avance une case fermée (toujours à venir)');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '3 days' where id = '00000000-0000-4000-b000-000000000002'$$, 'Alice (admin) : recule une case fermée');
select pg_temp.as_service();
select pg_temp.check(not (pg_temp.claim() && array['00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000002']::uuid[]),
  'avant leur nouvelle date : aucun mail pour les cases avancée et reculée');
select pg_temp.as_owner();
select pg_temp.check((pg_temp.item(2)).notified_at is null and (pg_temp.item(2)).unlock_at = now() + interval '3 days', 'case reculée : à annoncer à sa nouvelle date');
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() - interval '1 minute' where id = '00000000-0000-4000-b000-000000000001'$$, 'Alice (admin) : avance une case fermée à maintenant');
select pg_temp.as_service();
select pg_temp.check(pg_temp.claim() = array['00000000-0000-4000-b000-000000000001']::uuid[], 'nouvelle date passée : la case avancée est due tout de suite');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sending')
  and public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sent')
  and public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sending')
  and public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sent'), 'case avancée : un mail à Bruno, un à Emma');
select pg_temp.check(public.advent_notify_release('00000000-0000-4000-b000-000000000001'), 'case avancée : notifiée');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sending'), 'case avancée : jamais un 2e mail');

-- Case déjà débloquée et annoncée ------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() - interval '2 days' where id = '00000000-0000-4000-b000-000000000003'$$, 'Alice (admin) : déplace une case annoncée à une autre date passée');
select pg_temp.as_owner();
select pg_temp.check((pg_temp.item(3)).notified_at is not null
  and (select count(*) from public.advent_notifications where item_id = '00000000-0000-4000-b000-000000000003') = 2,
  'date passée -> date passée : la case reste annoncée, pas de nouveau mail');
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '2 days' where id = '00000000-0000-4000-b000-000000000003'$$, 'Alice (admin) : repousse une case annoncée dans le futur');
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check((select not unlocked and message is null from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000003'),
  'Bruno : la case repoussée redevient secrète');
select pg_temp.as_owner();
select pg_temp.check((pg_temp.item(3)).notified_at is null
  and not exists (select 1 from public.advent_notifications where item_id = '00000000-0000-4000-b000-000000000003'),
  'case repoussée : mail remis à zéro (journal vidé)');
select pg_temp.as_service();
select pg_temp.check(not (pg_temp.claim() && array['00000000-0000-4000-b000-000000000003']::uuid[]), 'case repoussée : pas de mail avant sa nouvelle date');
select pg_temp.check((select array_agg(display_name order by display_name) from public.advent_notify_recipients('00000000-0000-4000-b000-000000000003')) = array['Bruno', 'Emma'],
  'case repoussée : tout le monde sera prévenu de nouveau');

-- Date changée pendant l'envoi ----------------------------------------------------------------------------
-- La case 4 a été prise par un claim plus haut : Bruno est en cours d'envoi quand Alice la repousse.
select pg_temp.check((pg_temp.item(4)).notify_claimed_at is not null, 'envoi en cours : case 4 prise par la file');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-00000000000b', 'sending'), 'envoi en cours : Bruno pris en main');
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '1 day' where id = '00000000-0000-4000-b000-000000000004'$$, 'Alice (admin) : repousse la case pendant l''envoi');
select pg_temp.as_service();
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-00000000000b', 'sent'), 'envoi en cours : le mail parti ne recrée pas de ligne dans le journal vidé');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-00000000000e', 'sending'), 'envoi en cours : Emma n''est plus prise (case redevenue secrète)');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-00000000000e', 'skipped'), 'envoi en cours : personne n''est écarté non plus');
select pg_temp.check(not public.advent_notify_release('00000000-0000-4000-b000-000000000004'), 'envoi en cours : release ne marque pas notifiée une case fermée');
select pg_temp.as_owner();
select pg_temp.check((pg_temp.item(4)).notified_at is null and (pg_temp.item(4)).notify_claimed_at is null
  and not exists (select 1 from public.advent_notifications where item_id = '00000000-0000-4000-b000-000000000004'),
  'envoi en cours : la case sera annoncée à tous à sa nouvelle date');

-- Mail coupé, droits ----------------------------------------------------------------------------------------
select pg_temp.as_service();
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-a000-00000000000b', 'sending'), 'mail coupé : aucun envoi pris');
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.throws($$select private.advent_notify_due('00000000-0000-4000-b000-000000000005')$$, '42501', 'Alice (admin) : advent_notify_due réservé au serveur');
select pg_temp.throws($$select public.advent_notify_mark('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-00000000000b', 'sent')$$, '42501', 'Alice (admin) : advent_notify_mark réservé au serveur');
select pg_temp.as_owner();

-- Résultats ---------------------------------------------------------------------------------
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
