-- Tests du calendrier de l'Avent (cases, médias, ouvertures, verrou Storage), en SQL pur, sans pgTAP.
-- Lancement : npx supabase db query --remote -f supabase/tests/04_advent.test.sql
-- Tout se passe dans une transaction annulée à la fin : aucune donnée ne reste.
-- now() est figé pendant la transaction : les dates sont posées par rapport à lui.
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
-- Données ------------------------------------------------------------------------------
-- Alice : organisatrice (pas participante). Bruno : approuvé sur E1. Chloé : inscrite à E1, pas encore
-- approuvée. Fanny : approuvée sur E2 seulement.
-- E1 : case 1 ouverte (vidéo avec affiche + photo), case 2 fermée (photo + vidéo), case 3 ouverte mais
-- vide. E2 : case 4 ouverte (photo).
insert into public.events (id, title, budget) values
  ('00000000-0000-4000-a000-0000000000e1', 'Noël test', 30),
  ('00000000-0000-4000-a000-0000000000e2', 'Autre Noël', 20);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno"}'),
  ('00000000-0000-4000-a000-00000000000c', 'chloe@example.test', '{"display_name":"Chloé"}'),
  ('00000000-0000-4000-a000-00000000000f', 'fanny@example.test', '{"display_name":"Fanny"}');
update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
insert into public.participants (event_id, user_id, approved) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b', true),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000c', false),
  ('00000000-0000-4000-a000-0000000000e2', '00000000-0000-4000-a000-00000000000f', true);
insert into public.advent_items (id, event_id, unlock_at, title) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 day', 'Les lutins'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-0000000000e1', now() + interval '1 day', 'Surprise de Mamie'),
  ('00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-0000000000e1', now() - interval '1 hour', null),
  ('00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-0000000000e2', now() - interval '1 day', 'Ailleurs');
insert into public.advent_media (id, item_id, event_id, position, kind, path, poster_path, width, height, size, mime) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 0, 'video', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.mp4', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001-poster.jpg', 1280, 720, 1000, 'video/mp4'),
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 1, 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000002.jpg', null, 2560, 1920, 500, 'image/jpeg'),
  ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-0000000000e1', 0, 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000003.webp', null, 800, 600, 400, 'image/webp'),
  ('00000000-0000-4000-c000-000000000004', '00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-0000000000e1', 1, 'video', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000004.mov', null, null, null, 900, 'video/quicktime'),
  ('00000000-0000-4000-c000-000000000005', '00000000-0000-4000-b000-000000000004', '00000000-0000-4000-a000-0000000000e2', 0, 'image', '00000000-0000-4000-a000-0000000000e2/advent/00000000-0000-4000-b000-000000000004/00000000-0000-4000-c000-000000000005.png', null, 10, 10, 100, 'image/png');
insert into storage.objects (bucket_id, name) values
  ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.mp4'), ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001-poster.jpg'), ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000002.jpg'),
  ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000003.webp'), ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000004.mov'), ('videos', '00000000-0000-4000-a000-0000000000e2/advent/00000000-0000-4000-b000-000000000004/00000000-0000-4000-c000-000000000005.png');

-- Contraintes (propriétaire) ------------------------------------------------------------------
select pg_temp.throws($$insert into public.advent_media (item_id, event_id, kind, path, size, mime) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/ailleurs.jpg', 10, 'image/jpeg')$$, '23514', 'chemin hors de la case refusé');
select pg_temp.throws($$insert into public.advent_media (id, item_id, event_id, kind, path, size, mime) values
  ('00000000-0000-4000-c000-000000000009', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e2', 'image', '00000000-0000-4000-a000-0000000000e2/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000009.jpg', 10, 'image/jpeg')$$, '23503', 'média rattaché au mauvais Noël refusé');
select pg_temp.throws($$insert into public.advent_media (id, item_id, event_id, kind, path, size, mime) values
  ('00000000-0000-4000-c000-000000000009', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000009.mp4', 10, 'video/mp4')$$, '23514', 'type et format incohérents refusés');
select pg_temp.throws($$insert into public.advent_media (id, item_id, event_id, kind, path, size, mime) values
  ('00000000-0000-4000-c000-000000000009', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 'video', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000009.mp4', 60000000, 'video/mp4')$$, '23514', 'média de plus de 50 Mo refusé');
select pg_temp.throws($$insert into public.advent_media (id, item_id, event_id, kind, path, poster_path, size, mime) values
  ('00000000-0000-4000-c000-000000000009', '00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-0000000000e1', 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000009.jpg', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000009-poster.jpg', 10, 'image/jpeg')$$,
  '23514', 'affiche réservée aux vidéos');

-- anon : rien -----------------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.check(pg_temp.n('select 1 from public.advent_items') = -1, 'anon : advent_items refusé');
select pg_temp.check(pg_temp.n('select 1 from public.advent_media') = -1, 'anon : advent_media refusé');
select pg_temp.check(pg_temp.n('select 1 from public.advent_openings') = -1, 'anon : advent_openings refusé');
select pg_temp.throws($$select * from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')$$, '42501', 'anon : advent_calendar refusé');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000001')$$, '42501', 'anon : mark_advent_opened refusé');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) <= 0,
  'anon : aucun objet du bucket visible');

-- Bruno : participant approuvé de E1 -------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(pg_temp.n('select 1 from public.advent_items') = 0, 'Bruno : aucune case en lecture directe');
select pg_temp.check(pg_temp.n('select 1 from public.advent_media') = 0, 'Bruno : aucun média en lecture directe');
select pg_temp.check((select count(*) from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')) = 3, 'Bruno : advent_calendar donne les 3 cases de E1');
select pg_temp.check((select count(*) from public.advent_calendar('00000000-0000-4000-a000-0000000000e2')) = 0, 'Bruno : rien du Noël E2');
select pg_temp.check(
  (select not unlocked and title is null and media is null from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000002'),
  'Bruno : case fermée réduite à sa date (ni titre ni médias)');
select pg_temp.check(
  (select unlocked and title = 'Les lutins' and jsonb_array_length(media) = 2
          and media -> 0 ->> 'kind' = 'video' and media -> 0 ->> 'path' = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.mp4'
          and media -> 0 ->> 'poster_path' = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001-poster.jpg'
          and media -> 1 ->> 'kind' = 'image' and (media -> 1 ->> 'width')::int = 2560
     from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000001'),
  'Bruno : case ouverte avec ses médias, dans l''ordre');
select pg_temp.check(
  (select unlocked and media = '[]'::jsonb from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000003'),
  'Bruno : case ouverte vide, liste de médias vide');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.mp4'$$) = 1, 'Storage : Bruno lit la vidéo d''une case ouverte');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001-poster.jpg'$$) = 1, 'Storage : Bruno lit l''affiche d''une case ouverte');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000003.webp'$$) = 0,
  'Storage : case fermée illisible, même avec le chemin exact (photo)');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000004.mov'$$) = 0,
  'Storage : case fermée illisible, même avec le chemin exact (vidéo)');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 3,
  'Storage : Bruno voit exactement les 3 objets de la case ouverte');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000002')$$, 'P0002', 'Bruno : ouvrir une case fermée refusé');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000003')$$, 'P0002', 'Bruno : ouvrir une case vide refusé');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000004')$$, 'P0002', 'Bruno : ouvrir une case d''un autre Noël refusé');
select pg_temp.check(public.mark_advent_opened('00000000-0000-4000-b000-000000000001') is not null, 'Bruno : mark_advent_opened enregistre l''ouverture');
select pg_temp.check(public.mark_advent_opened('00000000-0000-4000-b000-000000000001') = (select opened_at from public.advent_openings where item_id = '00000000-0000-4000-b000-000000000001'),
  'Bruno : rouvrir ne change rien');
select pg_temp.check((select opened_at is not null from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000001'),
  'Bruno : advent_calendar renvoie opened_at');
select pg_temp.check(pg_temp.n('select 1 from public.advent_openings') = 1, 'Bruno : voit sa propre ouverture');
select pg_temp.throws($$insert into public.advent_openings (item_id, user_id) values ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-00000000000b')$$,
  '42501', 'Bruno : pas d''ouverture en direct');
select pg_temp.throws($$insert into public.advent_items (event_id, unlock_at) values ('00000000-0000-4000-a000-0000000000e1', now())$$,
  '42501', 'Bruno : ne crée pas de case');
select pg_temp.lives($$update public.advent_items set unlock_at = now() - interval '1 year' where id = '00000000-0000-4000-b000-000000000002'$$,
  'Bruno : update d''une case sans effet (vérifié plus bas)');
select pg_temp.throws($$insert into storage.objects (bucket_id, name) values ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/pirate.jpg')$$,
  '42501', 'Storage : Bruno ne dépose rien');
select pg_temp.throws($$select public.admin_reorder_media('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-000000000002', '00000000-0000-4000-c000-000000000001']::uuid[])$$,
  '42501', 'Bruno : admin_reorder_media réservé à l''admin');

-- Chloé : inscrite, pas encore approuvée ----------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check((select count(*) from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')) = 0, 'Chloé (non approuvée) : calendrier vide');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000001/00000000-0000-4000-c000-000000000001.mp4'$$) = 0,
  'Storage : Chloé (non approuvée) ne lit pas une case ouverte, même avec le chemin exact');
select pg_temp.throws($$select public.mark_advent_opened('00000000-0000-4000-b000-000000000001')$$, 'P0002', 'Chloé (non approuvée) : ouverture refusée');

-- Fanny : approuvée sur E2 seulement ---------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000f');
select pg_temp.check((select count(*) from public.advent_calendar('00000000-0000-4000-a000-0000000000e1')) = 0, 'Fanny : rien de E1');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 1,
  'Storage : Fanny ne voit que la photo de son Noël');

-- Alice : organisatrice ------------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check(pg_temp.n('select 1 from public.advent_items where event_id in (''00000000-0000-4000-a000-0000000000e1'', ''00000000-0000-4000-a000-0000000000e2'')') = 4, 'Alice (admin) : voit toutes les cases');
select pg_temp.check(pg_temp.n('select 1 from public.advent_media where event_id in (''00000000-0000-4000-a000-0000000000e1'', ''00000000-0000-4000-a000-0000000000e2'')') = 5, 'Alice (admin) : voit tous les médias');
select pg_temp.check(pg_temp.n('select 1 from public.advent_openings o join public.advent_items i on i.id = o.item_id where i.event_id in (''00000000-0000-4000-a000-0000000000e1'', ''00000000-0000-4000-a000-0000000000e2'')') = 1, 'Alice (admin) : voit les ouvertures (compteurs)');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'
  and split_part(name, '/', 1) in ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000e2')$$) = 6,
  'Storage : l''admin voit tous les objets, cases fermées comprises');
select pg_temp.check((select items_count = 2 from public.draw_progress('00000000-0000-4000-a000-0000000000e1')), 'Alice (admin) : draw_progress compte les cases garnies');
select pg_temp.lives($$select public.admin_reorder_media('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-000000000002', '00000000-0000-4000-c000-000000000001']::uuid[])$$,
  'Alice (admin) : réordonne les médias');
select pg_temp.check((select array_agg(id order by position) = array['00000000-0000-4000-c000-000000000002', '00000000-0000-4000-c000-000000000001']::uuid[]
  from public.advent_media where item_id = '00000000-0000-4000-b000-000000000001'), 'admin_reorder_media : nouvel ordre enregistré');
select pg_temp.throws($$select public.admin_reorder_media('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-000000000002']::uuid[])$$,
  '22023', 'admin_reorder_media : liste incomplète refusée');
select pg_temp.throws($$select public.admin_reorder_media('00000000-0000-4000-b000-000000000001', array['00000000-0000-4000-c000-000000000002', '00000000-0000-4000-c000-000000000003']::uuid[])$$,
  '22023', 'admin_reorder_media : média d''une autre case refusé');
select pg_temp.lives($$insert into storage.objects (bucket_id, name) values ('videos', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000003/00000000-0000-4000-c000-000000000008.jpg')$$,
  'Storage : l''admin dépose un média');
select pg_temp.lives($$insert into public.advent_media (id, item_id, event_id, kind, path, width, height, size, mime) values
  ('00000000-0000-4000-c000-000000000008', '00000000-0000-4000-b000-000000000003', '00000000-0000-4000-a000-0000000000e1', 'image', '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000003/00000000-0000-4000-c000-000000000008.jpg', 2560, 1440, 300, 'image/jpeg')$$,
  'Alice (admin) : ajoute une photo à une case');
select pg_temp.lives($$update public.advent_items set unlock_at = now() + interval '2 days' where id = '00000000-0000-4000-b000-000000000003'$$,
  'Alice (admin) : change la date d''une case');

-- Vérifications et bascule de date (propriétaire) ---------------------------------------------------
select pg_temp.as_owner();
select pg_temp.check((select unlock_at > now() from public.advent_items where id = '00000000-0000-4000-b000-000000000002'),
  'Bruno n''a pas pu avancer la date de la case fermée');
update public.advent_items set unlock_at = now() - interval '1 minute' where id = '00000000-0000-4000-b000-000000000002';
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(
  (select unlocked and jsonb_array_length(media) = 2 from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000002'),
  'date passée : la case 2 s''ouvre pour Bruno');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000002/00000000-0000-4000-c000-000000000004.mov'$$) = 1, 'date passée : la vidéo de la case 2 devient lisible');
select pg_temp.check((select not unlocked from public.advent_calendar('00000000-0000-4000-a000-0000000000e1') where id = '00000000-0000-4000-b000-000000000003'),
  'date repoussée par l''admin : la case 3 se referme');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos' and name = '00000000-0000-4000-a000-0000000000e1/advent/00000000-0000-4000-b000-000000000003/00000000-0000-4000-c000-000000000008.jpg'$$) = 0,
  'date repoussée : la photo de la case 3 redevient illisible');

select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.lives($$delete from public.advent_items where id = '00000000-0000-4000-b000-000000000001'$$, 'Alice (admin) : supprime une case');
select pg_temp.as_owner();
select pg_temp.check(not exists (select 1 from public.advent_media where item_id = '00000000-0000-4000-b000-000000000001')
  and not exists (select 1 from public.advent_openings where item_id = '00000000-0000-4000-b000-000000000001'),
  'suppression d''une case : médias et ouvertures supprimés avec elle');

-- Résultats ---------------------------------------------------------------------------------
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
