-- Tests du message des cases et de la file du mail « nouvelle surprise », en SQL pur, sans pgTAP.
-- Lancement : npx supabase db query --remote -f supabase/tests/05_advent_message.test.sql
-- Tout se passe dans une transaction annulée à la fin : aucune donnée ne reste.
-- now() est figé pendant la transaction : les dates sont posées par rapport à lui. La file n'est
-- jamais interrogée sans p_event_id : elle ne touche qu'aux Noëls de test.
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
grant execute on function pg_temp.as_service() to public;

-- Données ------------------------------------------------------------------------------
-- Alice : organisatrice. Bruno et Emma : approuvés sur E1. Chloé : pas encore approuvée. Denis :
-- approuvé sur E1 mais ne veut pas de ces mails. Fanny : approuvée sur E2 seulement.
-- E1 : 1 ouverte (message + photo), 2 fermée (message), 3 ouverte (message seul), 4 ouverte vide,
-- 5 ouverte sans mail, 6 ouverte avec une photo déposée à l'instant, 7 déjà notifiée.
-- E2 : 8 ouverte (message).
insert into public.events (id, title, budget) values
  ('00000000-0000-4000-a000-0000000000e1', 'Noël test', 30),
  ('00000000-0000-4000-a000-0000000000e2', 'Autre Noël', 20);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno"}'),
  ('00000000-0000-4000-a000-00000000000c', 'chloe@example.test', '{"display_name":"Chloé"}'),
  ('00000000-0000-4000-a000-00000000000d', 'denis@example.test', '{"display_name":"Denis"}'),
  ('00000000-0000-4000-a000-00000000000e', 'emma@example.test', '{"display_name":"Emma"}'),
  ('00000000-0000-4000-a000-00000000000f', 'fanny@example.test', '{"display_name":"Fanny"}');
update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
update public.profiles set advent_mail = false where id = '00000000-0000-4000-a000-00000000000d';
insert into public.participants (event_id, user_id, approved, created_at) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b', true, now() - interval '5 minutes'),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000c', false, now() - interval '4 minutes'),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000d', true, now() - interval '3 minutes'),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000e', true, now() - interval '2 minutes'),
  ('00000000-0000-4000-a000-0000000000e2', '00000000-0000-4000-a000-00000000000f', true, now() - interval '1 minute');
insert into public.advent_items (id, event_id, unlock_at, title, message, notify, notified_at) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 day', 'Les lutins', E'Bonjour <b>tout le monde</b>\nÀ demain', true, null),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-0000000000e1', now() + interval '1 day', 'Surprise de Mamie', 'Le secret de Mamie', true, null),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 hour', null, 'Rendez-vous samedi pour le sapin.', true, null),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-0000000000e1', now() - interval '2 hours', null, null, true, null),
  ('00000000-0000-4000-b000-000000000005', '00000000-0000-4000-a000-0000000000e1', now() - interval '3 hours', null, 'Pas de mail', false, null),
  ('00000000-0000-4000-b000-000000000006', '00000000-0000-4000-a000-0000000000e1', now() - interval '4 hours', null, null, true, null),
  ('00000000-0000-4000-b000-000000000007', '00000000-0000-4000-a000-0000000000e1', now() - interval '5 hours', null, 'Déjà annoncée', true, now() - interval '5 hours'),
  ('00000000-0000-4000-b000-000000000008', '00000000-0000-4000-a000-0000000000e2', now() - interval '1 day', null, 'Ailleurs', true, null);
insert into public.advent_media (id, item_id, event_id, position, kind, path, width, height, size, mime, created_at) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 0, 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.jpg', 10, 10, 100, 'image/jpeg', now() - interval '1 hour'),
  ('00000000-0000-4000-c000-000000000006', '00000000-0000-4000-b000-000000000006', '00000000-0000-4000-a000-0000000000e1', 0, 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000006/00000000-0000-4000-c000-000000000006.jpg', 10, 10, 100, 'image/jpeg', now() - interval '2 minutes');

-- Contraintes et valeurs par défaut (propriétaire) ---------------------------------------------
select pg_temp.throws($$update public.advent_items set message = repeat('é', 1001) where id = '00000000-0000-4000-b000-000000000004'$$, '23514', 'message de plus de 1000 caractères refusé');
select pg_temp.throws($$update public.advent_items set message = '' where id = '00000000-0000-4000-b000-000000000004'$$, '23514', 'message vide refusé (null pour « pas de message »)');
select pg_temp.lives($$update public.advent_items set message = repeat('é', 1000) where id = '00000000-0000-4000-b000-000000000004'; update public.advent_items set message = null where id = '00000000-0000-4000-b000-000000000004'$$, 'message de 1000 caractères accepté');
select pg_temp.check((select notify and notified_at is null from public.advent_items where id = '00000000-0000-4000-b000-000000000002'), 'nouvelle case : « Prévenir par mail » activé par défaut');
select pg_temp.check((select advent_mail from public.profiles where id = '00000000-0000-4000-a000-00000000000b'), 'profil : mails des cases acceptés par défaut');

-- anon : rien ------------------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.throws($$select * from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')$$, '42501', 'anon : advent_calendar refusé (aucun message)');
select pg_temp.check(pg_temp.n('select message from public.advent_items') = -1, 'anon : messages illisibles en direct');
select pg_temp.check(pg_temp.n('select 1 from public.advent_notifications') = -1, 'anon : journal des envois refusé');
select pg_temp.throws($$select * from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')$$, '42501', 'anon : advent_notify_claim refusé');
select pg_temp.throws($$select * from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')$$, '42501', 'anon : advent_notify_recipients refusé (adresses)');

-- Bruno : approuvé sur E1 ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(
  (select not unlocked and title is null and message is null and media is null
     from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000002'),
  'Bruno : message d''une case fermée illisible (ni titre ni médias)');
select pg_temp.check(
  (select unlocked and message = E'Bonjour <b>tout le monde</b>\nÀ demain' and jsonb_array_length(media) = 1
     from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000001'),
  'Bruno : message d''une case ouverte livré tel quel, retours à la ligne compris');
select pg_temp.check(
  (select unlocked and message is not null and media = '[]'::jsonb
     from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000003'),
  'Bruno : case à message seul livrée sans média');
select pg_temp.check(pg_temp.n('select 1 from public.advent_items where message is not null') = 0, 'Bruno : aucun message lisible en direct');
select pg_temp.check(public.mark_advent_opened('00000000-0000-4000-b000-000000000003') is not null, 'Bruno : une case à message seul s''ouvre');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000004')$$, 'P0002', 'Bruno : une case sans message ni média ne s''ouvre pas');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000002')$$, 'P0002', 'Bruno : une case fermée ne s''ouvre pas, même avec un message');
select pg_temp.check(pg_temp.n('select 1 from public.advent_notifications') = -1, 'Bruno : journal des envois refusé');
select pg_temp.throws($$select * from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')$$, '42501', 'Bruno : advent_notify_claim refusé');
select pg_temp.throws($$select * from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')$$, '42501', 'Bruno : advent_notify_recipients refusé');
select pg_temp.throws($$select public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sent')$$, '42501', 'Bruno : advent_notify_mark refusé');
select pg_temp.throws($$select public.advent_notify_release('00000000-0000-4000-b000-000000000001')$$, '42501', 'Bruno : advent_notify_release refusé');
select pg_temp.lives($$update public.profiles set advent_mail = false where id = '00000000-0000-4000-a000-00000000000b'$$, 'Bruno : refuse les mails des cases');
select pg_temp.lives($$update public.profiles set advent_mail = false where id = '00000000-0000-4000-a000-00000000000e'$$, 'Bruno : update du profil d''Emma sans effet (vérifié plus bas)');
select pg_temp.throws($$update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000b'$$, '42501', 'Bruno : is_admin toujours non modifiable');

-- Chloé : inscrite, pas encore approuvée -----------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check((select count(*) from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')) = 0, 'Chloé (non approuvée) : aucun message, même d''une case ouverte');
select pg_temp.check(pg_temp.n('select 1 from public.advent_items') = 0, 'Chloé (non approuvée) : rien en direct');

-- Alice : organisatrice -------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check((select message = 'Le secret de Mamie' from public.advent_items where id = '00000000-0000-4000-b000-000000000002'), 'Alice (admin) : lit le message d''une case fermée');
select pg_temp.lives($$update public.advent_items set message = E'Ligne 1\nLigne 2', notify = false where id = '00000000-0000-4000-b000-000000000002'$$, 'Alice (admin) : modifie le message et coupe le mail');
select pg_temp.lives($$insert into public.advent_items (event_id, unlock_at, title, message) values ('00000000-0000-4000-a000-0000000000e1', now() + interval '3 days', 'Nouvelle', 'Un mot')$$, 'Alice (admin) : crée une case avec un message');

-- File d'envoi (service_role, comme l'Edge Function) ---------------------------------------------------
select pg_temp.as_owner();
select pg_temp.check((select not advent_mail from public.profiles where id = '00000000-0000-4000-a000-00000000000b')
  and (select advent_mail from public.profiles where id = '00000000-0000-4000-a000-00000000000e'), 'profil : chacun ne règle que ses propres mails');
update public.profiles set advent_mail = true where id = '00000000-0000-4000-a000-00000000000b';

select pg_temp.as_service();
create temp table claimed as select * from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1');
select pg_temp.check((select array_agg(id order by unlock_at) from pg_temp.claimed)
  = array['00000000-0000-4000-b000-000000000001', '00000000-0000-4000-b000-000000000003']::uuid[],
  'claim : seules les cases dues (ouvertes, avec contenu, mail activé, pas encore notifiées, médias posés depuis 10 min)');
select pg_temp.check((select event_title = 'Noël test' and title = 'Les lutins' and message like 'Bonjour%' from pg_temp.claimed where id = '00000000-0000-4000-b000-000000000001'),
  'claim : titre du Noël, titre et message de la case');
select pg_temp.check((select count(*) from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')) = 0, 'claim : une case prise n''est pas reprise par une autre exécution');
select pg_temp.check((select array_agg(id) from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e2')) = array['00000000-0000-4000-b000-000000000008']::uuid[],
  'claim : limité au Noël demandé');
select pg_temp.check((select array_agg(display_name order by display_name) from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')) = array['Bruno', 'Emma'],
  'destinataires : participants validés qui acceptent les mails (ni non-validé, ni désinscrit, ni autre Noël)');
select pg_temp.check((select email from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001') where display_name = 'Bruno') = 'bruno@example.test',
  'destinataires : adresse du profil');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sending'), 'mark : premier envoi pris');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sending'), 'mark : envoi en cours jamais repris (pas de doublon)');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sent'), 'mark : envoi réussi noté');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000b', 'sending'), 'mark : mail déjà parti jamais renvoyé');
select pg_temp.check((select array_agg(display_name) from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')) = array['Emma'], 'destinataires : Bruno, déjà prévenu, sort de la liste');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sending'), 'mark : Emma, 1er essai');
select public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'failed');
select pg_temp.check((select count(*) from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')) = 1, 'destinataires : un échec SMTP est retenté');
select pg_temp.check(not public.advent_notify_release('00000000-0000-4000-b000-000000000001'), 'release : case rendue à la file tant que quelqu''un reste à prévenir');
select pg_temp.check((select notified_at is null and notify_claimed_at is null from public.advent_items where id = '00000000-0000-4000-b000-000000000001'), 'release : bail levé, case pas encore notifiée');
select pg_temp.check((select array_agg(id) from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')) = array['00000000-0000-4000-b000-000000000001']::uuid[], 'claim : la case revient à l''exécution suivante (reprise)');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sending'), 'mark : Emma, 2e essai');
select public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'failed');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sending'), 'mark : Emma, 3e essai');
select public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'failed');
select pg_temp.check(not public.advent_notify_mark('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-00000000000e', 'sending'), 'mark : pas de 4e essai');
select pg_temp.check((select count(*) from public.advent_notify_recipients('00000000-0000-4000-b000-000000000001')) = 0, 'destinataires : abandon après 3 échecs');
select pg_temp.check(public.advent_notify_release('00000000-0000-4000-b000-000000000001'), 'release : case notifiée quand plus personne n''est à prévenir');
select pg_temp.check((select count(*) from public.advent_notify_claim('00000000-0000-4000-a000-0000000000e1')) = 0, 'claim : une case notifiée ne revient jamais');
select pg_temp.check(public.advent_notify_mark('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-00000000000b', 'skipped')
  and not public.advent_notify_mark('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-00000000000b', 'sending'), 'mark : adresse non joignable écartée pour de bon');
select pg_temp.throws($$select public.advent_notify_mark('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-00000000000b', 'autre')$$, '22023', 'mark : statut inconnu refusé');
select pg_temp.check(pg_temp.n('select 1 from public.advent_notifications') = 3, 'service_role : lit le journal');

-- Nouvelle date dans le futur : la case sera annoncée de nouveau ------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '2 days' where id = '00000000-0000-4000-b000-000000000001'$$, 'Alice (admin) : repousse une case déjà annoncée');
select pg_temp.lives($$update public.advent_items set unlock_at = unlock_at, title = 'Retouche' where id = '00000000-0000-4000-b000-000000000007'$$, 'Alice (admin) : retouche une case annoncée sans changer sa date');
select pg_temp.as_owner();
select pg_temp.check((select notified_at is null from public.advent_items where id = '00000000-0000-4000-b000-000000000001')
  and not exists (select 1 from public.advent_notifications where item_id = '00000000-0000-4000-b000-000000000001'),
  'date repoussée : case de nouveau à annoncer, journal vidé');
select pg_temp.check((select notified_at is not null from public.advent_items where id = '00000000-0000-4000-b000-000000000007'), 'même date : la case reste annoncée');

-- Résultats ---------------------------------------------------------------------------------
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
