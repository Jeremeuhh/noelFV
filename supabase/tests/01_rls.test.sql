-- Tests RLS et RPC de lecture (SQL pur, sans pgTAP).
-- Lancement : npx supabase db query --remote -f supabase/tests/01_rls.test.sql
-- Tout se passe dans une transaction annulée à la fin : aucune donnée ne reste.
-- Les rôles anon et authenticated sont simulés comme le fait PostgREST
-- (set_config('role', ...) et request.jwt.claims). Résultat : une ligne par test.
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
-- E1 : événement tiré. E2 : événement ouvert, pour join_event.
-- Alice (admin et participante), Bruno, Chloé, David : participants de E1. Fanny : extérieure.
insert into public.events (id, title, budget, invite_code_hash) values
  ('00000000-0000-4000-a000-0000000000e1', 'Noël test', 30, public.invite_code_digest('NOEL-TEST-CODE-2026')),
  ('00000000-0000-4000-a000-0000000000e2', 'Autre Noël', 20, public.invite_code_digest('NOEL-AUTRE-CODE-2026'));

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-00000000000a', 'alice@example.test', '{"display_name":"Alice","invite_code":"NOEL-TEST-CODE-2026"}'),
  ('00000000-0000-4000-a000-00000000000b', 'bruno@example.test', '{"display_name":"Bruno","invite_code":"NOEL-TEST-CODE-2026"}'),
  ('00000000-0000-4000-a000-00000000000c', 'chloe@example.test', '{"display_name":"Chloé","invite_code":" NOEL-TEST-CODE-2026 "}'),
  ('00000000-0000-4000-a000-00000000000d', 'david@example.test', '{"display_name":"David","invite_code":"NOEL-TEST-CODE-2026"}'),
  ('00000000-0000-4000-a000-00000000000f', 'fanny@example.test', '{"display_name":"Fanny","invite_code":"MAUVAIS-CODE-0000"}');

select pg_temp.check(
  (select count(*) from public.profiles where email like '%@example.test') = 5,
  'trigger : un profil créé par inscription');
select pg_temp.check(
  (select display_name from public.profiles where id = '00000000-0000-4000-a000-00000000000c') = 'Chloé',
  'trigger : prénom repris de raw_user_meta_data.display_name');
select pg_temp.check(
  (select count(*) from public.participants
    where event_id = '00000000-0000-4000-a000-0000000000e1' and not approved) = 4,
  'trigger : code d''invitation valide -> inscrit à E1, en attente d''approbation');
select pg_temp.check(
  not exists (select 1 from public.participants where user_id = '00000000-0000-4000-a000-00000000000f'),
  'trigger : code faux -> compte créé sans inscription');

update public.profiles set is_admin = true where id = '00000000-0000-4000-a000-00000000000a';
update public.participants set approved = true where event_id = '00000000-0000-4000-a000-0000000000e1';
update public.participants set wishes = 'Des chaussettes de Noël'
  where user_id = '00000000-0000-4000-a000-00000000000c';
-- Tirage v1 : Alice -> Bruno -> Chloé -> David -> Alice
insert into public.assignments (event_id, version, giver_id, receiver_id) values
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b'),
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000c'),
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000c', '00000000-0000-4000-a000-00000000000d'),
  ('00000000-0000-4000-a000-0000000000e1', 1, '00000000-0000-4000-a000-00000000000d', '00000000-0000-4000-a000-00000000000a');
update public.events set status = 'drawn', draw_version = 1, invites_open = false where id = '00000000-0000-4000-a000-0000000000e1';
insert into public.videos (event_id, user_id, path, size, mime) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b',
   '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000b.mp4', 1000, 'video/mp4'),
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000c',
   '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000c.mp4', 1000, 'video/mp4');
insert into storage.objects (bucket_id, name) values
  ('videos', '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000b.mp4'),
  ('videos', '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000c.mp4');

-- anon : rien -----------------------------------------------------------------------------
select pg_temp.as_anon();
select pg_temp.check(pg_temp.n('select 1 from public.profiles') = -1, 'anon : profiles refusé');
select pg_temp.check(pg_temp.n('select 1 from public.events') = -1, 'anon : events refusé');
select pg_temp.check(pg_temp.n('select 1 from public.participants') = -1, 'anon : participants refusé');
select pg_temp.check(pg_temp.n('select 1 from public.exclusions') = -1, 'anon : exclusions refusé');
select pg_temp.check(pg_temp.n('select 1 from public.assignments') = -1, 'anon : assignments refusé');
select pg_temp.check(pg_temp.n('select 1 from public.videos') = -1, 'anon : videos refusé');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) <= 0,
  'anon : aucun objet du bucket videos visible');
select pg_temp.throws($$select * from public.my_assignment('00000000-0000-4000-a000-0000000000e1')$$,
  '42501', 'anon : my_assignment refusé');
select pg_temp.throws($$select public.join_event('NOEL-TEST-CODE-2026')$$, '42501', 'anon : join_event refusé');
select pg_temp.check((select count(*) from public.invite_preview('NOEL-AUTRE-CODE-2026')) = 1,
  'anon : invite_preview reconnaît un code valide (événement ouvert)');
select pg_temp.check((select count(*) from public.invite_preview('NOEL-TEST-CODE-2026')) = 0,
  'anon : invite_preview muet si les inscriptions sont closes');
select pg_temp.check((select count(*) from public.invite_preview('NOEL-MAUVAIS-CODE')) = 0,
  'anon : invite_preview muet pour un code faux');

-- Bruno, participant ----------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000b');
select pg_temp.check(pg_temp.n('select 1 from public.assignments') = -1,
  'Bruno : lecture directe de assignments refusée');
select pg_temp.throws($$insert into public.assignments (event_id, version, giver_id, receiver_id) values
  ('00000000-0000-4000-a000-0000000000e1', 9, '00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000d')$$,
  '42501', 'Bruno : écriture directe dans assignments refusée');
select pg_temp.check(
  (select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 1,
  'Bruno : my_assignment renvoie une seule ligne');
select pg_temp.check(
  (select receiver_name || ' / ' || receiver_wishes
     from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 'Chloé / Des chaussettes de Noël',
  'Bruno : my_assignment renvoie son destinataire (Chloé) et ses envies');
select pg_temp.check(pg_temp.n('select 1 from public.profiles') = 1, 'Bruno : ne voit que son profil');
select pg_temp.check(pg_temp.n('select 1 from public.participants') = 1, 'Bruno : ne voit que sa ligne participant');
select pg_temp.check(pg_temp.n('select 1 from public.events') = 1, 'Bruno : voit son événement, pas E2');
select pg_temp.check(pg_temp.n('select 1 from public.exclusions') = 0, 'Bruno : aucune exclusion visible');
select pg_temp.check(pg_temp.n('select 1 from public.videos') = 1, 'Bruno : voit la ligne de sa vidéo seulement');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'
  and name = '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000b.mp4'$$) = 1,
  'Storage : Bruno voit sa vidéo');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 1,
  'Storage : Bruno ne voit pas la vidéo de Chloé');
select pg_temp.throws($$insert into storage.objects (bucket_id, name)
  values ('videos', '00000000-0000-4000-a000-0000000000e1/pirate.mp4')$$, '42501', 'Storage : Bruno ne dépose pas de vidéo');
select pg_temp.lives($$update public.participants set wishes = 'Un bon livre'
  where user_id = '00000000-0000-4000-a000-00000000000b'$$, 'Bruno : modifie ses envies');
select pg_temp.throws($$update public.participants set approved = false
  where user_id = '00000000-0000-4000-a000-00000000000b'$$, '42501', 'Bruno : ne change pas son approbation');
select pg_temp.throws($$update public.participants set household = 'Famille B'
  where user_id = '00000000-0000-4000-a000-00000000000b'$$, '42501', 'Bruno : ne change pas son foyer');
select pg_temp.lives($$update public.participants set wishes = 'piraté'
  where user_id = '00000000-0000-4000-a000-00000000000c'$$, 'Bruno : update sur la ligne de Chloé sans effet (vérifié plus bas)');
select pg_temp.lives($$update public.profiles set display_name = 'Bruno M.'
  where id = '00000000-0000-4000-a000-00000000000b'$$, 'Bruno : modifie son prénom');
select pg_temp.throws($$update public.profiles set is_admin = true
  where id = '00000000-0000-4000-a000-00000000000b'$$, '42501', 'Bruno : ne peut pas se nommer admin');
select pg_temp.throws($$insert into public.events (title) values ('Pirate')$$, '42501', 'Bruno : ne crée pas d''événement');
select pg_temp.throws($$insert into public.exclusions (event_id, giver_id, receiver_id) values
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000d')$$,
  '42501', 'Bruno : ne crée pas d''exclusion');
select pg_temp.throws($$select * from public.draw_progress('00000000-0000-4000-a000-0000000000e1')$$,
  '42501', 'Bruno : draw_progress réservé à l''admin');
select pg_temp.check(
  public.mark_opened('00000000-0000-4000-a000-0000000000e1') is not null,
  'Bruno : mark_opened enregistre l''ouverture');
select pg_temp.check(
  (select opened_at from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) is not null,
  'Bruno : my_assignment renvoie opened_at après ouverture');

-- Chloé : son propre destinataire --------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check(
  (select receiver_name from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 'David',
  'Chloé : my_assignment renvoie David, pas le destinataire de Bruno');

-- Fanny : extérieure ----------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000f');
select pg_temp.check(pg_temp.n('select 1 from public.events') = 0, 'Fanny : ne voit aucun événement');
select pg_temp.check(
  (select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 0,
  'Fanny : my_assignment vide');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 0,
  'Storage : Fanny ne voit aucune vidéo');
select pg_temp.throws($$select public.mark_opened('00000000-0000-4000-a000-0000000000e1')$$,
  'P0002', 'Fanny : mark_opened sans cadeau refusé');
select pg_temp.throws($$select public.join_event('NOEL-MAUVAIS-CODE')$$, '22023', 'Fanny : join_event avec un code faux refusé');
select pg_temp.throws($$select public.join_event('NOEL-TEST-CODE-2026')$$, '22023',
  'Fanny : join_event refusé si les inscriptions sont closes');
select pg_temp.check(
  public.join_event('NOEL-AUTRE-CODE-2026') = '00000000-0000-4000-a000-0000000000e2',
  'Fanny : join_event avec le bon code inscrit à E2');
select pg_temp.check(pg_temp.n('select 1 from public.participants where not approved') = 1,
  'Fanny : inscrite à E2 en attente d''approbation');
select pg_temp.throws($$select public.admin_set_invite_code('00000000-0000-4000-a000-0000000000e2', 'NOUVEAU-CODE-2026')$$,
  '42501', 'Fanny : admin_set_invite_code réservé à l''admin');

-- Alice : admin et participante -----------------------------------------------------------
select pg_temp.login('00000000-0000-4000-a000-00000000000a');
select pg_temp.check(pg_temp.n('select 1 from public.assignments') = -1,
  'Alice (admin) : pas de lecture directe de assignments non plus');
-- Comptes limités aux données du test : la base réelle peut déjà avoir des comptes.
select pg_temp.check(pg_temp.n($$select 1 from public.participants where event_id in
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000e2')$$) = 5, 'Alice (admin) : voit tous les participants');
select pg_temp.check(pg_temp.n($$select 1 from public.profiles where email like '%@example.test'$$) = 5, 'Alice (admin) : voit tous les profils');
select pg_temp.check(
  (select receiver_name from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 'Bruno M.',
  'Alice (admin participante) : my_assignment renvoie son destinataire, prénom à jour');
select pg_temp.check(
  (select approved_count = 4 and assigned_count = 4 and opened_count = 1 and videos_count = 2
          and opened_user_ids = array['00000000-0000-4000-a000-00000000000b']::uuid[]
          and cardinality(unassigned_user_ids) = 0
     from public.draw_progress('00000000-0000-4000-a000-0000000000e1')),
  'Alice (admin) : draw_progress donne les compteurs');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 2,
  'Storage : l''admin voit toutes les vidéos');
select pg_temp.lives($$insert into storage.objects (bucket_id, name)
  values ('videos', '00000000-0000-4000-a000-0000000000e1/00000000-0000-4000-a000-00000000000d.mp4')$$,
  'Storage : l''admin dépose une vidéo');
select pg_temp.lives($$select public.admin_set_invite_code('00000000-0000-4000-a000-0000000000e2', 'NOUVEAU-CODE-2026')$$,
  'Alice (admin) : admin_set_invite_code');
select pg_temp.throws($$select public.admin_set_invite_code('00000000-0000-4000-a000-0000000000e2', 'court')$$,
  '22023', 'Alice (admin) : code d''invitation trop court refusé');

-- Date d'ouverture et statut --------------------------------------------------------------
select pg_temp.as_owner();
select pg_temp.check(
  (select wishes from public.participants where user_id = '00000000-0000-4000-a000-00000000000c') = 'Des chaussettes de Noël',
  'Bruno n''a pas pu modifier les envies de Chloé');
update public.events set reveal_at = now() + interval '1 day' where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check(
  (select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 0,
  'reveal_at futur : destinataire masqué');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 0,
  'reveal_at futur : vidéo masquée');
select pg_temp.check(pg_temp.n('select 1 from public.videos') = 0, 'reveal_at futur : ligne vidéo masquée');
select pg_temp.throws($$select public.mark_opened('00000000-0000-4000-a000-0000000000e1')$$,
  'P0002', 'reveal_at futur : mark_opened refusé');

select pg_temp.as_owner();
update public.events set reveal_at = now() - interval '1 minute' where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check(
  (select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 1,
  'reveal_at passé : destinataire visible');
select pg_temp.check(pg_temp.n($$select 1 from storage.objects where bucket_id = 'videos'$$) = 1,
  'reveal_at passé : vidéo visible');

select pg_temp.as_owner();
update public.events set status = 'locked', reveal_at = null where id = '00000000-0000-4000-a000-0000000000e1';
select pg_temp.login('00000000-0000-4000-a000-00000000000c');
select pg_temp.check(
  (select count(*) from public.my_assignment('00000000-0000-4000-a000-0000000000e1')) = 0,
  'statut locked : destinataire masqué');

-- Résultats ---------------------------------------------------------------------------------
select pg_temp.as_owner();
select n, case when ok then 'ok' else 'ECHEC' end as resultat, test
from pg_temp.test_results order by n;
rollback;
